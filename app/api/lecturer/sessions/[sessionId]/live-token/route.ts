import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import mongoose from "mongoose";
import {
  Behavior,
  EndSensitivity,
  FunctionDeclaration,
  GoogleGenAI,
  LiveConnectConfig,
  Modality,
  Schema,
  StartSensitivity,
  ThinkingLevel,
  Type,
} from "@google/genai";
import z from "zod";
import { connectToDatabase } from "@/database/mongoose";
import Book from "@/database/models/book.model";
import BookSegment from "@/database/models/book-segment.model";
import LectureSession from "@/database/models/lecture-session.model";
import { getLecturerAccess } from "@/lib/lecturer/feature-gate";
import {
  buildDrAscleonSystemInstruction,
  formatScopedSegmentsForDirector,
  LECTURER_DIRECTOR_TOOL_DECLARATIONS,
  mergeClientScopedPages,
} from "@/lib/lecturer/live-director";
import { resolveProfessorVoiceId } from "@/lib/lecturer/bilingual-voice";
import { DEFAULT_LECTURER_VOICE, LIVE_VOICE_MODEL } from "@/lib/voice-config";
import {
  extractMedicalDomainHints,
  VOICE_LIVE_TOOL_DECLARATIONS,
  VOICE_VAD_CONFIG,
} from "@/lib/voice/mentor-engine";
import { VOICE_COMPRESSION_CONFIG } from "@/lib/voice/mentor-ui";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import type { ArabicDialect, StudyLanguage } from "@/lib/language";
import type { LectureOutlineItem, PrewarmedAssetBank } from "@/types/lecturer";

const LiveTokenRequestSchema = z.object({
  voiceName: z.string().max(80).optional(),
  language: z.enum(["en", "ar", "mixed"]).optional(),
  arabicDialect: z.enum(["egyptian", "msa"]).optional(),
  noisyPlace: z.boolean().optional().default(false),
  isMicMuted: z.boolean().optional().default(true),
  resumptionHandle: z.string().max(500).nullable().optional().default(null),
  clientScopedPages: z
    .array(
      z.object({
        pageNumber: z.number().int().min(1).max(10000),
        content: z.string().max(3000),
      })
    )
    .max(12)
    .optional(),
  permissions: z
    .object({
      syncPdfPages: z.boolean(),
      allowAiAnnotations: z.boolean(),
    })
    .optional(),
});

function formatAuthoritativeRefSummary(rawRefs: unknown): string {
  if (!Array.isArray(rawRefs) || rawRefs.length === 0) return "";
  return rawRefs
    .slice(0, 5)
    .map((r) => {
      if (typeof r === "string") return `- ${r.trim()}`;
      if (r && typeof r === "object") {
        const obj = r as Record<string, unknown>;
        const source = String(obj.source || obj.title || "").trim();
        const excerpt = String(obj.excerpt || "").trim().slice(0, 260);
        const pearls = Array.isArray(obj.clinicalPearls)
          ? obj.clinicalPearls.slice(0, 2).map((p) => String(p).trim()).filter(Boolean)
          : [];
        if (!source) return "";
        return `- ${source}${excerpt ? `: ${excerpt}` : ""}${pearls.length ? ` (Pearls: ${pearls.join("; ")})` : ""}`;
      }
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function toGeminiSchema(raw: Record<string, unknown>): Schema {
  const mapped: Record<string, unknown> = { ...raw };
  if (typeof raw.type === "string") {
    mapped.type = raw.type.toUpperCase() as Type;
  }
  if (raw.items && typeof raw.items === "object") {
    mapped.items = toGeminiSchema(raw.items as Record<string, unknown>);
  }
  if (raw.properties && typeof raw.properties === "object") {
    const props: Record<string, Schema> = {};
    for (const [k, v] of Object.entries(raw.properties as Record<string, Record<string, unknown>>)) {
      props[k] = toGeminiSchema(v);
    }
    mapped.properties = props;
  }
  return mapped as Schema;
}

function toGeminiFunctionDeclarations(
  declarations: ReadonlyArray<Record<string, unknown>>
): FunctionDeclaration[] {
  return declarations.map((decl) => {
    const fn: FunctionDeclaration = {
      name: String(decl.name),
      description: String(decl.description || ""),
      parameters: toGeminiSchema(
        (decl.parameters || { type: "OBJECT", properties: {} }) as Record<string, unknown>
      ),
    };
    if ("behavior" in decl && decl.behavior === "NON_BLOCKING") {
      fn.behavior = Behavior.NON_BLOCKING;
    }
    return fn;
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const gate = await getLecturerAccess();
    if (!gate.allowed) {
      return NextResponse.json(
        { error: "AI Lecturer is coming soon.", errorCode: "LECTURER_LOCKED" },
        { status: 403 }
      );
    }

    const rl = checkRateLimit(`lecturer:live-token:${userId}`, 20, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many live token requests. Please wait a moment." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const { sessionId } = await context.params;
    if (!sessionId || !mongoose.Types.ObjectId.isValid(sessionId)) {
      return NextResponse.json({ error: "Invalid lecture session ID" }, { status: 400 });
    }

    const rawBody = await req.json().catch(() => ({}));
    const parsed = LiveTokenRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid live token parameters" }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "your_gemini_api_key_here") {
      return buildSafeErrorResponse(
        "POST /api/lecturer/sessions/[sessionId]/live-token",
        new Error("Missing GEMINI_API_KEY on server")
      );
    }

    await connectToDatabase();

    const session = await LectureSession.findOne({
      _id: sessionId,
      clerkId: userId,
    }).lean();

    if (!session) {
      return NextResponse.json({ error: "Lecture session not found" }, { status: 404 });
    }

    const [book, segments] = await Promise.all([
      Book.findById(session.bookId)
        .select("title domain subspecialty topic blueprint")
        .lean<{
          title?: string;
          domain?: string;
          subspecialty?: string;
          topic?: string;
          blueprint?: {
            primaryField?: string;
            authoritativeReferences?: unknown[];
          };
        }>(),
      BookSegment.find({
        bookId: session.bookId,
        pageNumber: { $gte: session.scope.startPage, $lte: session.scope.endPage },
      })
        .select("pageNumber content headings clinicalEntities goldStandards")
        .sort({ pageNumber: 1 })
        .lean<
          Array<{
            pageNumber: number;
            content?: string;
            headings?: string[];
            clinicalEntities?: string[];
            goldStandards?: string[];
          }>
        >(),
    ]);

    const resolvedLanguage = (parsed.data.language || session.language || "en") as StudyLanguage;
    const resolvedDialect = (
      parsed.data.arabicDialect ||
      session.arabicDialect ||
      "egyptian"
    ) as ArabicDialect;
    const resolvedVoice = resolveProfessorVoiceId(
      parsed.data.voiceName || session.voiceId || DEFAULT_LECTURER_VOICE
    );
    const resolvedPermissions = parsed.data.permissions ||
      session.permissions || { syncPdfPages: false, allowAiAnnotations: false };

    const mergedSegments = mergeClientScopedPages(
      segments,
      parsed.data.clientScopedPages,
      session.scope.startPage,
      session.scope.endPage
    );
    const segmentsText = formatScopedSegmentsForDirector(mergedSegments);
    const higherAuthorityContext = formatAuthoritativeRefSummary(
      book?.blueprint?.authoritativeReferences
    );
    const domainHints = extractMedicalDomainHints({
      activeText: segmentsText.slice(0, 5000),
      bookTitle: book?.title || session.bookSlug || "",
      bookTopic: book?.domain || book?.blueprint?.primaryField || book?.topic || "",
      maxTerms: 40,
    });
    const baseSystemInstructionText = buildDrAscleonSystemInstruction({
      bookTitle: book?.title || session.bookSlug || "Medical Study Document",
      bookTopic: book?.domain || book?.blueprint?.primaryField || book?.topic || "",
      scope: session.scope,
      language: resolvedLanguage,
      arabicDialect: resolvedDialect,
      segmentsText,
      permissions: resolvedPermissions,
      prewarmedBank: (session.prewarmedAssets || null) as PrewarmedAssetBank | null,
      outline: Array.isArray(session.outline)
        ? (session.outline as LectureOutlineItem[])
        : undefined,
      higherAuthorityContext,
      isMicMuted: Boolean(parsed.data.isMicMuted),
    });
    const systemInstructionText =
      domainHints.length > 0
        ? `${baseSystemInstructionText}\n\nMEDICAL VOCABULARY & ASR HINTS (prefer these exact spellings/terms when interpreting mixed Arabic/English speech):\n${domainHints.join(", ")}`
        : baseSystemInstructionText;

    const allToolDeclarations = [
      ...(VOICE_LIVE_TOOL_DECLARATIONS as ReadonlyArray<Record<string, unknown>>).filter(
        (decl) => decl.name !== "navigate_and_teach_visual"
      ),
      ...(LECTURER_DIRECTOR_TOOL_DECLARATIONS as ReadonlyArray<Record<string, unknown>>),
    ];
    const geminiToolDeclarations = toGeminiFunctionDeclarations(allToolDeclarations);

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: "v1alpha" },
    });

    const expireTime = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const newSessionExpireTime = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const noisyPlace = Boolean(parsed.data.noisyPlace);

    const automaticActivityDetection = noisyPlace
      ? { disabled: true }
      : {
          disabled: false,
          startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
          endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
          prefixPaddingMs: VOICE_VAD_CONFIG.prefixPaddingMs,
          silenceDurationMs: VOICE_VAD_CONFIG.silenceDurationMs,
        };

    const liveConfig: LiveConnectConfig = {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: resolvedVoice,
          },
        },
      },
      systemInstruction: {
        parts: [{ text: systemInstructionText }],
      },
      realtimeInputConfig: {
        automaticActivityDetection,
      },
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.MINIMAL,
      },
      contextWindowCompression: {
        triggerTokens: VOICE_COMPRESSION_CONFIG.triggerTokens,
        slidingWindow: {
          targetTokens: VOICE_COMPRESSION_CONFIG.slidingWindow.targetTokens,
        },
      },
      sessionResumption: parsed.data.resumptionHandle
        ? { handle: parsed.data.resumptionHandle }
        : {},
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      tools: [
        {
          functionDeclarations: geminiToolDeclarations,
        },
      ],
    };

    const token = await ai.authTokens.create({
      config: {
        uses: 6,
        expireTime,
        newSessionExpireTime,
        liveConnectConstraints: {
          model: LIVE_VOICE_MODEL,
          config: liveConfig,
        },
      },
    });

    return NextResponse.json({
      token: token.name,
      model: `models/${LIVE_VOICE_MODEL}`,
      expiresAt: expireTime,
      voiceName: resolvedVoice,
      language: resolvedLanguage,
      noisyPlace,
      transportMode: "constrained-ephemeral",
    });
  } catch (err) {
    return buildSafeErrorResponse("POST /api/lecturer/sessions/[sessionId]/live-token", err, {
      status: 502,
      fallbackMessage: "Could not initialize live lecturer voice token.",
    });
  }
}
