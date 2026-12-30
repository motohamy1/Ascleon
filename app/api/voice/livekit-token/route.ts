import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { AccessToken, RoomAgentDispatch, RoomConfiguration } from "livekit-server-sdk";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { StudyLanguage } from "@/lib/language";
import { DEFAULT_LIVE_VOICE } from "@/lib/voice-config";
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
} from "@/lib/voice/mentor-engine";
import { signVoiceAgentToken } from "@/lib/voice/agent-auth.server";
import { saveVoiceSessionContext } from "@/lib/voice/session-store.server";

const LIVEKIT_AGENT_NAME = "ascleon-studio-mentor";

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

const LiveKitTokenRequestSchema = z.object({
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
  responseMode: z.enum(["spoken", "silent"]).optional().default("spoken"),
  studyScope: StudyScopeSchema,
  topicMap: z.array(TopicMapEntrySchema).max(60).optional().default([]),
  voiceName: z.string().max(80).optional().default(DEFAULT_LIVE_VOICE),
  noisyPlace: z.boolean().optional().default(false),
});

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

    const livekitUrl = (process.env.LIVEKIT_URL || "").trim();
    const apiKey = (process.env.LIVEKIT_API_KEY || "").trim();
    const apiSecret = (process.env.LIVEKIT_API_SECRET || "").trim();

    if (!livekitUrl || !apiKey || !apiSecret) {
      return NextResponse.json(
        { available: false, reason: "livekit_not_configured" },
        { status: 200 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const parsedBody = LiveKitTokenRequestSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: "Invalid LiveKit voice session request parameters." },
        { status: 400 }
      );
    }

    const {
      pageNumber,
      authoritativeReferences,
      language,
      teachingMode,
      answerDepth,
      responseMode,
      studyScope,
      voiceName,
      noisyPlace,
    } = parsedBody.data;
    const bookId = (parsedBody.data.bookId || "").trim();
    let bookTitle = sanitizePlainText(parsedBody.data.bookTitle, 240) || "Medical Study Document";
    let bookTopic = sanitizePlainText(parsedBody.data.bookTopic, 160) || "";
    const pageText = sanitizeRichText(parsedBody.data.pageText, 25000);
    const selectedText = sanitizeRichText(parsedBody.data.selectedText, 12000);
    let resolvedTopicMap: CompactTopicEntry[] = parsedBody.data.topicMap;
    let resolvedAuthoritativeRefs: unknown[] = authoritativeReferences;

    const activeText = (selectedText || pageText || "").slice(0, 5000);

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
      if (
        bookDoc.title &&
        (!parsedBody.data.bookTitle || parsedBody.data.bookTitle === "Medical Study Document")
      ) {
        bookTitle = sanitizePlainText(bookDoc.title, 240) || bookTitle;
      }
      if (!bookTopic) {
        bookTopic = bookDoc.domain || bookDoc.blueprint?.primaryField || bookDoc.topic || "";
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

    const agentToolsToken = signVoiceAgentToken({
      userId,
      bookId: bookId || undefined,
      ttlSeconds: 1800,
    });

    const requestOrigin = req.nextUrl?.origin || new URL(req.url).origin;
    const toolsBaseUrl = (process.env.ASCLEON_INTERNAL_API_URL || requestOrigin).replace(
      /\/+$/,
      ""
    );

    const userSuffix = userId.slice(-8);
    const bookSuffix = bookId ? bookId.slice(-6) : "doc";
    const roomName = `ascleon-studio-${userSuffix}-${bookSuffix}-${Date.now().toString(36)}`;

    const voiceSessionId = saveVoiceSessionContext({
      userId,
      bookId: bookId || undefined,
      systemInstruction: systemInstructionText.slice(0, 24000),
      activePageText: activeText,
    });

    const dispatchMeta = {
      bookId,
      bookTitle,
      bookTopic,
      pageNumber,
      studyScope,
      language,
      teachingMode,
      answerDepth,
      voiceName,
      noisyPlace: Boolean(noisyPlace),
      responseMode,
      voiceSessionId,
      agentToolsToken,
      toolsBaseUrl,
    };

    const at = new AccessToken(apiKey, apiSecret, {
      identity: `student-${userId}`,
      name: "Student",
      ttl: "30m",
    });

    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    at.roomConfig = new RoomConfiguration({
      agents: [
        new RoomAgentDispatch({
          agentName: LIVEKIT_AGENT_NAME,
          metadata: JSON.stringify(dispatchMeta),
        }),
      ],
    });

    const token = await at.toJwt();

    return NextResponse.json({
      available: true,
      token,
      serverUrl: livekitUrl,
      roomName,
      agentName: LIVEKIT_AGENT_NAME,
      transportMode: "livekit",
      voiceName,
      language,
      teachingMode,
      answerDepth,
      noisyPlace: Boolean(noisyPlace),
    });
  } catch (error: unknown) {
    logServerError("POST /api/voice/livekit-token", error);
    return buildSafeErrorResponse("POST /api/voice/livekit-token", error, {
      fallbackMessage: "Failed to initialize LiveKit voice session.",
    });
  }
}
