import { NextRequest, NextResponse } from "next/server";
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
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { StudyLanguage } from "@/lib/language";
import { DEFAULT_LIVE_VOICE, LIVE_VOICE_MODEL } from "@/lib/voice-config";
import { checkVoiceBudget } from "@/lib/usage.server";
import { buildSafeErrorResponse, logServerError } from "@/lib/security/error-handler";
import { sanitizePlainText, sanitizeRichText } from "@/lib/security/sanitize";
import { connectToDatabase } from "@/database/mongoose";
import Book from "@/database/models/book.model";
import { retrieveEnrichedContext } from "@/lib/ai/knowledge/knowledge-retriever";
import { sanitizeTopicCandidates } from "@/lib/ai/rag/topic-resolution";
import {
  buildVoiceMentorSystemInstruction,
  CompactTopicEntry,
  VOICE_LIVE_TOOL_DECLARATIONS,
  VOICE_VAD_CONFIG,
} from "@/lib/voice/mentor-engine";
import { VOICE_COMPRESSION_CONFIG } from "@/lib/voice/mentor-ui";

const StudyScopeSchema = z
  .object({
    type: z.enum(["page", "range", "topic"]).optional(),
    startPage: z.number().int().min(1).max(10000).optional(),
    endPage: z.number().int().min(1).max(10000).optional(),
    topicTitle: z.string().max(200).optional(),
    topicId: z.string().max(120).optional(),
  })
  .optional();

const TopicMapEntrySchema = z.object({
  title: z.string().max(200),
  startPage: z.number().int().min(1).max(10000),
  endPage: z.number().int().min(1).max(10000),
});

const VoiceTokenRequestSchema = z.object({
  bookId: z.string().max(120).optional(),
  bookTitle: z.string().max(240).optional().default("Medical Study Document"),
  bookTopic: z.string().max(160).optional().default(""),
  pageNumber: z.number().int().min(1).max(10000).optional().default(1),
  pageText: z.string().max(30000).optional().default(""),
  selectedText: z.string().max(15000).optional().default(""),
  authoritativeReferences: z.array(z.unknown()).max(20).optional().default([]),
  language: z.enum(["en", "ar", "mixed"]).optional().default("en"),
  teachingMode: z.enum(["tutor", "lecture", "viva"]).optional().default("tutor"),
  answerDepth: z.enum(["quick", "normal", "deep"]).optional().default("normal"),
  studyScope: StudyScopeSchema,
  topicMap: z.array(TopicMapEntrySchema).max(60).optional().default([]),
  voiceName: z.string().max(80).optional().default(DEFAULT_LIVE_VOICE),
  noisyPlace: z.boolean().optional().default(false),
  resumptionHandle: z.string().max(500).nullable().optional().default(null),
});

function toGeminiSchema(raw: Record<string, unknown>): Schema {
  const mapped: Record<string, unknown> = { ...raw };
  if (typeof raw.type === "string") {
    mapped.type = raw.type.toUpperCase() as Type;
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

function toGeminiFunctionDeclarations(): FunctionDeclaration[] {
  return VOICE_LIVE_TOOL_DECLARATIONS.map((decl) => {
    const fn: FunctionDeclaration = {
      name: decl.name,
      description: decl.description,
      parameters: toGeminiSchema(decl.parameters as unknown as Record<string, unknown>),
    };
    if ("behavior" in decl && decl.behavior === "NON_BLOCKING") {
      fn.behavior = Behavior.NON_BLOCKING;
    }
    return fn;
  });
}

function extractRefNames(refs: unknown[]): string[] {
  if (!Array.isArray(refs)) return [];
  return refs
    .map((r) => {
      if (typeof r === "string") return r.trim();
      if (r && typeof r === "object") {
        const obj = r as Record<string, unknown>;
        return String(obj.source || obj.title || obj.name || "").trim();
      }
      return "";
    })
    .filter(Boolean);
}

export async function POST(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { error: "Authentication required. Please sign in to start a voice session." },
        { status: 401 }
      );
    }

    const voiceBudget = await checkVoiceBudget(userId);
    if (!voiceBudget.allowed) {
      return NextResponse.json(
        {
          error: voiceBudget.error,
          isBillingError: true,
          plan: voiceBudget.plan,
          voiceMinutesUsed: voiceBudget.voiceMinutesUsed,
          voiceMinutesLimit: voiceBudget.voiceMinutesLimit,
        },
        { status: 402 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const parsedBody = VoiceTokenRequestSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: "Invalid voice session request parameters." },
        { status: 400 }
      );
    }

    const {
      pageNumber,
      authoritativeReferences,
      language,
      teachingMode,
      answerDepth,
      studyScope,
      voiceName,
      noisyPlace,
      resumptionHandle,
    } = parsedBody.data;
    const bookId = (parsedBody.data.bookId || "").trim();
    let bookTitle = sanitizePlainText(parsedBody.data.bookTitle, 240) || "Medical Study Document";
    let bookTopic = sanitizePlainText(parsedBody.data.bookTopic, 160) || "";
    const pageText = sanitizeRichText(parsedBody.data.pageText, 25000);
    const selectedText = sanitizeRichText(parsedBody.data.selectedText, 12000);
    let resolvedTopicMap: CompactTopicEntry[] = parsedBody.data.topicMap;
    let resolvedAuthoritativeRefs: unknown[] = authoritativeReferences;

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return buildSafeErrorResponse(
        "POST /api/voice/token",
        new Error("Missing GEMINI_API_KEY on server environment")
      );
    }

    const activeText = (selectedText || pageText || "").slice(0, 5000);

    // Parallel pre-flight: fetch Book blueprint if missing & enrich higher-authority snippet (1s timeout cap)
    const bookLookupPromise =
      bookId && mongoose.Types.ObjectId.isValid(bookId)
        ? Promise.race([
            (async () => {
              await connectToDatabase();
              return Book.findById(bookId)
                .select("clerkId title domain subspecialty topic blueprint")
                .lean<{
                  clerkId?: string;
                  title?: string;
                  domain?: string;
                  subspecialty?: string;
                  topic?: string;
                  blueprint?: {
                    primaryField?: string;
                    authoritativeReferences?: unknown[];
                    topicMap?: { topics?: unknown[] };
                  };
                }>();
            })().catch(() => null),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000)),
          ])
        : Promise.resolve(null);

    const enrichedPromise = Promise.race([
      retrieveEnrichedContext({
        text: activeText,
        query: studyScope?.topicTitle || "",
        bookTitle,
        bookTopic,
        bookReferences: extractRefNames(authoritativeReferences),
      }).catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000)),
    ]);

    const [bookDoc, enrichedContext] = await Promise.all([bookLookupPromise, enrichedPromise]);

    if (bookDoc) {
      if (bookDoc.clerkId && bookDoc.clerkId !== userId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (bookDoc.title && (!parsedBody.data.bookTitle || parsedBody.data.bookTitle === "Medical Study Document")) {
        bookTitle = sanitizePlainText(bookDoc.title, 240) || bookTitle;
      }
      if (!bookTopic) {
        bookTopic =
          bookDoc.domain || bookDoc.blueprint?.primaryField || bookDoc.topic || "";
      }
      if (resolvedTopicMap.length === 0 && bookDoc.blueprint?.topicMap?.topics) {
        resolvedTopicMap = sanitizeTopicCandidates(bookDoc.blueprint.topicMap.topics).map((t) => ({
          title: t.title,
          startPage: t.startPage,
          endPage: t.endPage,
        }));
      }
      if (
        resolvedAuthoritativeRefs.length === 0 &&
        Array.isArray(bookDoc.blueprint?.authoritativeReferences)
      ) {
        resolvedAuthoritativeRefs = bookDoc.blueprint.authoritativeReferences;
      }
    }

    const systemInstructionText = buildVoiceMentorSystemInstruction({
      bookTitle,
      bookTopic,
      pageNumber,
      activeText,
      studyScope,
      topicMap: resolvedTopicMap,
      authoritativeReferences: resolvedAuthoritativeRefs,
      enrichedSnippet: enrichedContext?.groundingSnippet || "",
      language: language as StudyLanguage,
      teachingMode,
      answerDepth,
    });

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: "v1alpha" },
    });
    const expireTime = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const newSessionExpireTime = new Date(Date.now() + 15 * 60 * 1000).toISOString();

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
            voiceName: voiceName || DEFAULT_LIVE_VOICE,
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
      sessionResumption: resumptionHandle ? { handle: resumptionHandle } : {},
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      tools: [
        {
          functionDeclarations: toGeminiFunctionDeclarations(),
        },
      ],
    };

    const liveModelName = LIVE_VOICE_MODEL;

    const createConstrainedToken = (config: LiveConnectConfig) =>
      ai.authTokens.create({
        config: {
          uses: 6,
          expireTime,
          newSessionExpireTime,
          liveConnectConstraints: {
            model: liveModelName,
            config,
          },
        },
      });

    try {
      const token = await createConstrainedToken(liveConfig);

      return NextResponse.json({
        token: token.name,
        model: `models/${liveModelName}`,
        expiresAt: expireTime,
        voiceName,
        language,
        teachingMode,
        answerDepth,
        noisyPlace: Boolean(noisyPlace),
        transportMode: "constrained-ephemeral",
      });
    } catch (tokenErr: unknown) {
      return buildSafeErrorResponse("POST /api/voice/token:authTokens.create", tokenErr, {
        status: 502,
        fallbackMessage:
          "Could not initialize secure live voice session token. Please try again.",
      });
    }
  } catch (error: unknown) {
    logServerError("POST /api/voice/token", error);
    return buildSafeErrorResponse("POST /api/voice/token", error, {
      fallbackMessage: "Failed to initialize live voice session.",
    });
  }
}
