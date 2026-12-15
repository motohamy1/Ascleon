import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import mongoose from "mongoose";
import z from "zod";
import { connectToDatabase } from "@/database/mongoose";
import Book from "@/database/models/book.model";
import BookSegment from "@/database/models/book-segment.model";
import LectureSession from "@/database/models/lecture-session.model";
import { getLecturerAccess } from "@/lib/lecturer/feature-gate";
import {
  formatScopedSegmentsForDirector,
  mergeClientScopedPages,
} from "@/lib/lecturer/live-director";
import { callStructuredJson } from "@/lib/whiteboard/ai-client";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import type { BoardOp } from "@/types/lesson-board";
import type {
  ClinicalPhase,
  LectureOutlineItem,
  LiveCanvasArtifact,
  PrewarmedAssetBank,
} from "@/types/lecturer";

export const maxDuration = 60;

const PrewarmRequestSchema = z.object({
  clientScopedPages: z
    .array(
      z.object({
        pageNumber: z.number().int().min(1).max(10000),
        content: z.string().max(3000),
      })
    )
    .max(12)
    .optional(),
});

const PREWARM_JSON_SCHEMA = {
  type: "object",
  properties: {
    roadmap: {
      type: "array",
      items: {
        type: "object",
        properties: {
          sectionIndex: { type: "integer" },
          title: { type: "string" },
          clinicalPhase: {
            type: "string",
            enum: ["case_hook", "mechanism", "clinical_pearl", "management", "recall_check"],
          },
          pageAnchor: { type: "integer" },
        },
        required: ["sectionIndex", "title", "clinicalPhase", "pageAnchor"],
      },
    },
    whiteboardMechanism: {
      type: "object",
      properties: {
        title: { type: "string" },
        pageAnchor: { type: "integer" },
        steps: { type: "array", items: { type: "string" } },
      },
      required: ["title", "steps"],
    },
    clinicalCard: {
      type: "object",
      properties: {
        title: { type: "string" },
        summary: { type: "string" },
        bullets: { type: "array", items: { type: "string" } },
        pageAnchor: { type: "integer" },
      },
      required: ["title", "summary", "bullets"],
    },
    comparisonChart: {
      type: "object",
      properties: {
        title: { type: "string" },
        yLabel: { type: "string" },
        labels: { type: "array", items: { type: "string" } },
        values: { type: "array", items: { type: "number" } },
        takeaway: { type: "string" },
        pageAnchor: { type: "integer" },
      },
      required: ["title", "labels", "values"],
    },
    analogyComic: {
      type: "object",
      properties: {
        title: { type: "string" },
        caption: { type: "string" },
        sketchPrompt: { type: "string" },
        panels: { type: "array", items: { type: "string" } },
        pageAnchor: { type: "integer" },
      },
      required: ["title", "caption", "sketchPrompt"],
    },
    recallQuiz: {
      type: "object",
      properties: {
        question: { type: "string" },
        options: { type: "array", items: { type: "string" } },
        correctIndex: { type: "integer" },
        rationale: { type: "string" },
        pageAnchor: { type: "integer" },
      },
      required: ["question", "options", "correctIndex", "rationale"],
    },
  },
  required: ["roadmap", "whiteboardMechanism", "clinicalCard", "comparisonChart", "analogyComic", "recallQuiz"],
};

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

    const { sessionId } = await context.params;
    if (!sessionId || !mongoose.Types.ObjectId.isValid(sessionId)) {
      return NextResponse.json({ error: "Invalid lecture session ID" }, { status: 400 });
    }

    const rawBody = await req.json().catch(() => ({}));
    const parsedBody = PrewarmRequestSchema.safeParse(rawBody);
    const clientScopedPages = parsedBody.success ? parsedBody.data.clientScopedPages : undefined;

    await connectToDatabase();
    const session = await LectureSession.findOne({
      _id: sessionId,
      clerkId: userId,
    }).lean();

    if (!session) {
      return NextResponse.json({ error: "Lecture session not found" }, { status: 404 });
    }

    if (session.prewarmedAssets && Array.isArray(session.prewarmedAssets.assets) && session.prewarmedAssets.assets.length > 0) {
      return NextResponse.json({ prewarmedAssets: session.prewarmedAssets });
    }

    const [book, segments] = await Promise.all([
      Book.findById(session.bookId).select("title").lean<{ title?: string }>(),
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

    const mergedSegments = mergeClientScopedPages(
      segments,
      clientScopedPages,
      session.scope.startPage,
      session.scope.endPage
    );
    const contextText = formatScopedSegmentsForDirector(mergedSegments);
    const topicTitle = session.scope?.topicTitle || book?.title || "Study Topic";

    const languageNote =
      session.language === "ar"
        ? "Write user-facing titles/summaries/panels in Egyptian Colloquial Arabic keeping medical terms in English."
        : session.language === "mixed"
          ? "Write user-facing summaries/panels in natural Egyptian Arabic mixed with English medical terms."
          : "Write clearly in crisp academic clinical English.";

    const prompt = [
      `Prepare a compact Prewarmed Lecture Asset Bank for Dr. Ascleon teaching "${topicTitle}" (pages ${session.scope.startPage}..${session.scope.endPage}).`,
      `STRICT SCOPE LOCK: Only use topics, mechanisms, drugs, thresholds, and questions from pages ${session.scope.startPage}..${session.scope.endPage}. Never pull content from pages before ${session.scope.startPage} or after ${session.scope.endPage}. Every pageAnchor must be between ${session.scope.startPage} and ${session.scope.endPage}.`,
      languageNote,
      `Produce: (1) 5-7 clinical roadmap beats, (2) 1 mechanism whiteboard (4-5 causal steps), (3) 1 high-yield clinical summary card, (4) 1 numeric medical comparison chart, (5) 1 visual analogy comic with a clean English visual sketchPrompt (no embedded text), and (6) 1 board-style recall quiz.`,
      `Source Content:\n${contextText || "General clinical framing of " + topicTitle}`,
    ].join("\n\n");

    const { data } = await callStructuredJson<{
      roadmap: LectureOutlineItem[];
      whiteboardMechanism: { title: string; pageAnchor?: number; steps: string[] };
      clinicalCard: { title: string; summary: string; bullets: string[]; pageAnchor?: number };
      comparisonChart: {
        title: string;
        yLabel?: string;
        labels: string[];
        values: number[];
        takeaway?: string;
        pageAnchor?: number;
      };
      analogyComic: {
        title: string;
        caption: string;
        sketchPrompt: string;
        panels?: string[];
        pageAnchor?: number;
      };
      recallQuiz: {
        question: string;
        options: string[];
        correctIndex: number;
        rationale: string;
        pageAnchor?: number;
      };
    }>({
      prompt,
      schema: PREWARM_JSON_SCHEMA,
      timeoutMs: 24_000,
      validate: (raw) => {
        const obj = raw as Record<string, unknown>;
        if (!obj || !Array.isArray(obj.roadmap)) {
          throw new Error("Invalid prewarm payload");
        }
        return obj as {
          roadmap: LectureOutlineItem[];
          whiteboardMechanism: { title: string; pageAnchor?: number; steps: string[] };
          clinicalCard: { title: string; summary: string; bullets: string[]; pageAnchor?: number };
          comparisonChart: {
            title: string;
            yLabel?: string;
            labels: string[];
            values: number[];
            takeaway?: string;
            pageAnchor?: number;
          };
          analogyComic: {
            title: string;
            caption: string;
            sketchPrompt: string;
            panels?: string[];
            pageAnchor?: number;
          };
          recallQuiz: {
            question: string;
            options: string[];
            correctIndex: number;
            rationale: string;
            pageAnchor?: number;
          };
        };
      },
    });

    const clampPage = (p?: number) => {
      const n = Number(p);
      if (!Number.isFinite(n)) return session.scope.startPage;
      return Math.max(session.scope.startPage, Math.min(session.scope.endPage, Math.round(n)));
    };

    const roadmap: LectureOutlineItem[] = (data.roadmap || []).slice(0, 7).map((r, i) => ({
      sectionIndex: i,
      title: String(r.title || `Beat ${i + 1}`).slice(0, 120),
      clinicalPhase: (["case_hook", "mechanism", "clinical_pearl", "management", "recall_check"].includes(
        String(r.clinicalPhase)
      )
        ? r.clinicalPhase
        : "mechanism") as ClinicalPhase,
      pageAnchor: clampPage(r.pageAnchor),
    }));

    const nowIso = new Date().toISOString();
    const wbSteps = (data.whiteboardMechanism?.steps || []).slice(0, 5).filter(Boolean);
    const wbOps: BoardOp[] = [
      { t: "title", text: data.whiteboardMechanism?.title || "Pathophysiology Mechanism" },
      wbSteps.length >= 2
        ? {
            t: "flow",
            steps: wbSteps.map((label, idx) => ({
              label: String(label),
              tone: idx === wbSteps.length - 1 ? "pathology" : "normal",
            })),
          }
        : { t: "bullets", items: wbSteps.length ? wbSteps : [topicTitle] },
    ];

    const comicVectorData = undefined;

    const chartLabels = (data.comparisonChart?.labels || []).slice(0, 6);
    const chartValues = (data.comparisonChart?.values || []).slice(0, 6);

    const assets: LiveCanvasArtifact[] = [
      {
        id: "wb-1",
        kind: "whiteboard",
        title: String(data.whiteboardMechanism?.title || "Core Mechanism"),
        pageAnchor: clampPage(data.whiteboardMechanism?.pageAnchor),
        createdAt: nowIso,
        status: "ready",
        boardOps: wbOps,
      },
      {
        id: "card-1",
        kind: "clinical_card",
        cardVariant: "summary",
        title: String(data.clinicalCard?.title || "High-Yield Clinical Card"),
        summary: String(data.clinicalCard?.summary || topicTitle),
        bullets: (data.clinicalCard?.bullets || []).slice(0, 5).map(String),
        pageAnchor: clampPage(data.clinicalCard?.pageAnchor),
        createdAt: nowIso,
        status: "ready",
      },
      ...(chartLabels.length >= 2
        ? [
            {
              id: "chart-1",
              kind: "infographic_chart" as const,
              title: String(data.comparisonChart?.title || "Clinical Thresholds"),
              pageAnchor: clampPage(data.comparisonChart?.pageAnchor),
              createdAt: nowIso,
              status: "ready" as const,
              chartSpec: {
                chartType: "bar" as const,
                yLabel: data.comparisonChart?.yLabel,
                series: chartLabels.map((label, idx) => ({
                  label: String(label),
                  value: Number(chartValues[idx]) || 0,
                  tone: idx === chartLabels.length - 1 ? ("pathology" as const) : ("normal" as const),
                })),
                takeaway: data.comparisonChart?.takeaway,
              },
            },
          ]
        : []),
      {
        id: "comic-1",
        kind: "visual_sketch",
        visualKind: "analogy_comic",
        title: String(data.analogyComic?.title || "Visual Analogy"),
        caption: String(data.analogyComic?.caption || topicTitle),
        sketchPrompt: String(data.analogyComic?.sketchPrompt || topicTitle),
        comicPanels: (data.analogyComic?.panels || []).slice(0, 3).map((p, idx) => ({
          badge: `Panel ${idx + 1}`,
          caption: String(p),
        })),
        vectorData: comicVectorData,
        pageAnchor: clampPage(data.analogyComic?.pageAnchor),
        createdAt: nowIso,
        status: comicVectorData ? "ready" : "loading",
      },
      {
        id: "quiz-1",
        kind: "quiz",
        title: "Clinical Recall Checkpoint",
        pageAnchor: clampPage(data.recallQuiz?.pageAnchor),
        createdAt: nowIso,
        status: "ready",
        quizSpec: {
          question: String(data.recallQuiz?.question || `Which finding best fits ${topicTitle}?`),
          options: (data.recallQuiz?.options || ["Option A", "Option B"]).slice(0, 5).map(String),
          correctIndex: Math.max(0, Math.round(Number(data.recallQuiz?.correctIndex) || 0)),
          rationale: String(data.recallQuiz?.rationale || "Review the underlying mechanism."),
        },
      },
    ];

    const prewarmedAssets: PrewarmedAssetBank = { roadmap, assets };

    await LectureSession.updateOne(
      { _id: sessionId, clerkId: userId },
      { $set: { prewarmedAssets, outline: roadmap } }
    );

    return NextResponse.json({ prewarmedAssets });
  } catch (err) {
    return buildSafeErrorResponse("POST /api/lecturer/sessions/[sessionId]/prewarm", err, {
      fallbackMessage: "Prewarm background compile failed",
    });
  }
}
