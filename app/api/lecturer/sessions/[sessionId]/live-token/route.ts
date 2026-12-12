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
} from "@/lib/lecturer/live-director";
import { DEFAULT_LIVE_VOICE, LIVE_VOICE_MODEL } from "@/lib/voice-config";
import { VOICE_LIVE_TOOL_DECLARATIONS, VOICE_VAD_CONFIG } from "@/lib/voice/mentor-engine";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import type { StudyLanguage } from "@/lib/language";
import type { PrewarmedAssetBank } from "@/types/lecturer";

const LiveTokenRequestSchema = z.object({
  voiceName: z.string().max(80).optional(),
  language: z.enum(["en", "ar", "mixed"]).optional(),
  noisyPlace: z.boolean().optional().default(false),
  resumptionHandle: z.string().max(500).nullable().optional().default(null),
  permissions: z
    .object({
      syncPdfPages: z.boolean(),
      allowAiAnnotations: z.boolean(),
    })
    .optional(),
});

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
          blueprint?: { primaryField?: string };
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
    const resolvedVoice = parsed.data.voiceName || session.voiceId || DEFAULT_LIVE_VOICE;
    const resolvedPermissions = parsed.data.permissions ||
      session.permissions || { syncPdfPages: false, allowAiAnnotations: false };

    const segmentsText = formatScopedSegmentsForDirector(segments);
    const systemInstructionText = buildDrAscleonSystemInstruction({
      bookTitle: book?.title || session.bookSlug || "Medical Study Document",
      bookTopic: book?.domain || book?.blueprint?.primaryField || book?.topic || "",
      scope: session.scope,
      language: resolvedLanguage,
      segmentsText,
      permissions: resolvedPermissions,
      prewarmedBank: (session.prewarmedAssets || null) as PrewarmedAssetBank | null,
    });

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
          startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW,
          endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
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
      contextWindowCompression: {
        slidingWindow: {},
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
      systemInstruction: systemInstructionText,
      toolDeclarations: geminiToolDeclarations,
    });
  } catch (err) {
    return buildSafeErrorResponse("POST /api/lecturer/sessions/[sessionId]/live-token", err, {
      status: 502,
      fallbackMessage: "Could not initialize live lecturer voice token.",
    });
  }
}
