import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import z from "zod";
import { connectToDatabase } from "@/database/mongoose";
import Book from "@/database/models/book.model";
import BookSegment from "@/database/models/book-segment.model";
import LessonBoard from "@/database/models/lesson-board.model";
import LectureSession from "@/database/models/lecture-session.model";
import { buildCuesFromNarration, compileLectureSection } from "@/lib/lecturer/compiler";
import {
  resolveProfessorVoiceId,
  synthesizeLecturerBeatAudio,
} from "@/lib/lecturer/bilingual-voice";
import { getLecturerAccess } from "@/lib/lecturer/feature-gate";
import { resolveProfessorFeatureFlags } from "@/lib/lecturer/professor/flags";
import { mergeClientScopedPages } from "@/lib/lecturer/live-director";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import type { LectureOutlineItem, LectureSectionSpec } from "@/types/lecturer";

export const maxDuration = 60;

const CompileSectionSchema = z.object({
  sectionIndex: z.number().int().min(0).max(20),
  forceRetryAudio: z.boolean().optional(),
  professorFlags: z
    .object({
      professorStage: z.boolean().optional(),
      professorVoiceV2: z.boolean().optional(),
      professorPreciseTiming: z.boolean().optional(),
      professorRigV2: z.boolean().optional(),
    })
    .optional(),
  clientScopedPages: z
    .array(
      z.object({
        pageNumber: z.number().int().min(1).max(10000),
        content: z.string().max(4000),
      })
    )
    .max(25)
    .optional(),
});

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

    const rl = checkRateLimit(`lecturer:compile-section:${userId}`, 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const { sessionId } = await context.params;
    const rawBody = await req.json().catch(() => null);
    const parsed = CompileSectionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid sectionIndex" }, { status: 400 });
    }

    const {
      sectionIndex,
      forceRetryAudio = false,
      professorFlags: clientFlags,
      clientScopedPages,
    } = parsed.data;
    const profFlags = resolveProfessorFeatureFlags(clientFlags);
    await connectToDatabase();

    const session = await LectureSession.findById(sessionId).lean();
    if (!session) {
      return NextResponse.json({ error: "Lecture session not found" }, { status: 404 });
    }
    if (String(session.clerkId) !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const outlineItem = (session.outline as LectureOutlineItem[])?.[sectionIndex];
    if (!outlineItem) {
      return NextResponse.json({ error: "Section index out of range" }, { status: 400 });
    }

    const board = await LessonBoard.findById(session.lessonBoardId).lean();
    if (!board) {
      return NextResponse.json({ error: "Canonical LessonBoard missing" }, { status: 404 });
    }

    const existingSection =
      ((board.sections?.[sectionIndex] as unknown) as LectureSectionSpec | undefined) || null;
    if (
      existingSection &&
      existingSection.status === "ready" &&
      existingSection.audioUrl &&
      !forceRetryAudio
    ) {
      return NextResponse.json({ section: existingSection, cached: true });
    }

    if (
      existingSection &&
      existingSection.status === "ready" &&
      (!existingSection.audioUrl || forceRetryAudio) &&
      (existingSection.narrationScript?.trim() ||
        (Array.isArray(existingSection.teachingCues) &&
          existingSection.teachingCues.length > 0))
    ) {
      try {
        const teachingCues = existingSection.teachingCues;
        const narrationText =
          existingSection.narrationScript?.trim() ||
          (Array.isArray(teachingCues) ? teachingCues.map((c) => c.spokenText).join(" ").trim() : "");
        const audioResult = await synthesizeLecturerBeatAudio({
          lessonId: String(board._id),
          sectionIndex,
          narration: narrationText,
          language: session.language,
          arabicDialect: session.arabicDialect || "egyptian",
          voiceId: resolveProfessorVoiceId(session.voiceId),
          preferredModel: session.pinnedTtsModel,
          strictPin: Boolean(session.pinnedTtsModel),
          useVoiceV2: profFlags.professorVoiceV2,
          ...(profFlags.professorPreciseTiming &&
          Array.isArray(teachingCues) &&
          teachingCues.length > 0
            ? {
                cueIds: teachingCues.map((c) => c.id),
                cueTexts: teachingCues.map((c) => c.spokenText),
              }
            : {}),
        });
        const usedModel = audioResult.model;

        let healedSection: LectureSectionSpec;
        if (Array.isArray(teachingCues) && teachingCues.length > 0) {
          const anchorEntries =
            audioResult.cueAnchorMap?.cues.length === teachingCues.length
              ? audioResult.cueAnchorMap.cues
              : null;
          const weights = teachingCues.map((c) =>
            Math.max(1, c.spokenText.split(/\s+/).filter(Boolean).length)
          );
          const totalWeight = weights.reduce((a, b) => a + b, 0);
          let cursorMs = 0;
          const updatedTeachingCues = teachingCues.map((cue, idx) => {
            if (anchorEntries) {
              return {
                ...cue,
                startMs: anchorEntries[idx].startMs,
                endMs: anchorEntries[idx].endMs,
                timingConfidence: audioResult.cueAnchorMap!.confidence,
              };
            }
            const isLast = idx === teachingCues.length - 1;
            const sliceMs = isLast
              ? Math.max(500, audioResult.audioDurationMs - cursorMs)
              : Math.max(500, Math.round((weights[idx] / totalWeight) * audioResult.audioDurationMs));
            const startMs = cursorMs;
            const endMs = Math.min(audioResult.audioDurationMs, startMs + sliceMs);
            cursorMs = endMs;
            return { ...cue, startMs, endMs, timingConfidence: "estimated" as const };
          });
          const updatedCues = updatedTeachingCues.map((cue, idx) => ({
            segmentId: `sec-${sectionIndex}-cue-${idx}`,
            nodeId: cue.focusTarget || `board-${sectionIndex}`,
            text: cue.spokenText,
            startMs: cue.startMs,
            endMs: cue.endMs,
          }));
          healedSection = {
            ...existingSection,
            teachingCues: updatedTeachingCues,
            audioUrl: audioResult.audioUrl,
            audioDurationMs: audioResult.audioDurationMs,
            audioStatus: "ready",
            cues: updatedCues,
            ...(audioResult.cueAnchorMap ? { cueAnchorMap: audioResult.cueAnchorMap } : {}),
            timingProvenance: audioResult.timingProvenance ?? "estimated",
            voiceProfileMeta: {
              provider: audioResult.provider || "gemini",
              model: audioResult.model,
              voiceId: audioResult.voiceId,
              language: session.language,
              arabicDialect: session.arabicDialect || "egyptian",
              ...(audioResult.fallbackReason ? { fallbackReason: audioResult.fallbackReason } : {}),
            },
          };
        } else {
          healedSection = {
            ...existingSection,
            audioUrl: audioResult.audioUrl,
            audioDurationMs: audioResult.audioDurationMs,
            audioStatus: "ready",
            cues: buildCuesFromNarration(
              sectionIndex,
              narrationText,
              audioResult.audioDurationMs
            ),
            timingProvenance: audioResult.timingProvenance ?? "estimated",
            voiceProfileMeta: {
              provider: audioResult.provider || "gemini",
              model: audioResult.model,
              voiceId: audioResult.voiceId,
              language: session.language,
              arabicDialect: session.arabicDialect || "egyptian",
              ...(audioResult.fallbackReason ? { fallbackReason: audioResult.fallbackReason } : {}),
            },
          };
        }

        await LessonBoard.updateOne(
          { _id: board._id },
          {
            $set: {
              [`sections.${sectionIndex}`]: healedSection,
              lastAccessedAt: new Date(),
            },
          }
        );
        if (usedModel && usedModel !== session.pinnedTtsModel) {
          await LectureSession.updateOne(
            { _id: session._id },
            { $set: { pinnedTtsModel: usedModel } }
          );
        }
        return NextResponse.json({
          section: healedSection,
          cached: false,
          audioFailed: false,
        });
      } catch (healErr) {
        const errMsg =
          healErr instanceof Error ? healErr.message : "Voice synthesis failed";
        console.warn(
          `[Lecturer] Audio heal failed for section ${sectionIndex}:`,
          errMsg
        );
        const failedSection: LectureSectionSpec = {
          ...existingSection,
          audioStatus: "failed",
        };
        await LessonBoard.updateOne(
          { _id: board._id },
          { $set: { [`sections.${sectionIndex}.audioStatus`]: "failed" } }
        ).catch(() => {});
        return NextResponse.json({
          section: failedSection,
          cached: false,
          audioFailed: true,
          error: errMsg,
        });
      }
    }

    // Acquire short singleflight lease atomically to avoid duplicate concurrent compilation
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + 45_000);
    const leaseField = `compileLeases.${sectionIndex}`;
    const leaseAcquired = await LessonBoard.findOneAndUpdate(
      {
        _id: board._id,
        $or: [
          { [leaseField]: { $exists: false } },
          { [leaseField]: { $lt: now } },
        ],
      },
      { $set: { [leaseField]: leaseUntil } },
      { returnDocument: "after" }
    ).lean();

    if (!leaseAcquired) {
      // Another worker is compiling this exact beat — poll cleanly up to 24s before returning or taking over
      const waitDeadline = Date.now() + 24_000;
      while (Date.now() < waitDeadline) {
        await new Promise((r) => setTimeout(r, 1500));
        const refreshed = await LessonBoard.findById(board._id).lean();
        const refreshedSec =
          ((refreshed?.sections?.[sectionIndex] as unknown) as LectureSectionSpec | undefined) || null;
        if (refreshedSec && refreshedSec.status === "ready") {
          return NextResponse.json({ section: refreshedSec, cached: true });
        }
        const leases = (refreshed?.compileLeases || {}) as Record<string, Date | string | undefined>;
        const activeLeaseRaw = leases[String(sectionIndex)];
        const activeLeaseMs = activeLeaseRaw ? new Date(activeLeaseRaw).getTime() : 0;
        if (!activeLeaseMs || activeLeaseMs < Date.now()) {
          break;
        }
      }

      const finalCheck = await LessonBoard.findById(board._id).lean();
      const finalSec =
        ((finalCheck?.sections?.[sectionIndex] as unknown) as LectureSectionSpec | undefined) || null;
      if (finalSec && finalSec.status === "ready") {
        return NextResponse.json({ section: finalSec, cached: true });
      }
      const leases = (finalCheck?.compileLeases || {}) as Record<string, Date | string | undefined>;
      const activeLeaseRaw = leases[String(sectionIndex)];
      const activeLeaseMs = activeLeaseRaw ? new Date(activeLeaseRaw).getTime() : 0;
      if (activeLeaseMs && activeLeaseMs >= Date.now()) {
        return NextResponse.json(
          { error: "Beat is still preparing — please retry in a moment.", retryable: true },
          { status: 409 }
        );
      }
      // Lease expired without completing; re-claim once before compiling
      const reclaimed = await LessonBoard.findOneAndUpdate(
        {
          _id: board._id,
          $or: [
            { [leaseField]: { $exists: false } },
            { [leaseField]: { $lt: new Date() } },
          ],
        },
        { $set: { [leaseField]: new Date(Date.now() + 45_000) } },
        { returnDocument: "after" }
      ).lean();
      if (!reclaimed) {
        return NextResponse.json(
          { error: "Beat is currently being prepared.", retryable: true },
          { status: 409 }
        );
      }
    }

    try {
      const [book, segmentsRaw] = await Promise.all([
        Book.findById(session.bookId).select("title").lean(),
        BookSegment.find({
          bookId: session.bookId,
          pageNumber: {
            $gte: session.scope.startPage,
            $lte: session.scope.endPage,
          },
        })
          .sort({ pageNumber: 1 })
          .select("pageNumber content headings clinicalEntities goldStandards")
          .lean(),
      ]);
      const segments = clientScopedPages?.length
        ? mergeClientScopedPages(
            segmentsRaw,
            clientScopedPages,
            session.scope.startPage,
            session.scope.endPage,
            true
          )
        : segmentsRaw;

      const fullOutline = (session.outline as LectureOutlineItem[]) || [];
      const priorSections = Array.isArray(board.sections)
        ? (board.sections as unknown as Array<LectureSectionSpec | undefined>)
        : [];
      const previousBeatsLedger = priorSections
        .slice(0, sectionIndex)
        .filter((s): s is LectureSectionSpec => Boolean(s && s.status === "ready"))
        .map((s) => {
          const sentences = (s.narrationScript || "")
            .split(/(?<=[.!?؟])\s+/)
            .filter(Boolean);
          return {
            sectionIndex: s.sectionIndex,
            title: s.title,
            summary: s.explanationCard?.summary || "",
            firstSentence: sentences[0],
            lastSentence: sentences.slice(-1)[0],
            coveredTopics: (s.explanationCard?.bullets || []).slice(0, 4),
          };
        });

      const { section, ttsModel } = await compileLectureSection({
        lessonBoardId: String(board._id),
        sectionIndex,
        outlineItem,
        masterOutline: fullOutline,
        previousBeatsLedger,
        bookTitle: book?.title || board.bookTitle || "Study Source",
        scope: session.scope,
        language: session.language,
        arabicDialect: session.arabicDialect || "egyptian",
        voiceId: resolveProfessorVoiceId(session.voiceId),
        preferredModel: session.pinnedTtsModel,
        segments,
        professorFlags: profFlags,
      });

      await LessonBoard.updateOne(
        { _id: board._id },
        {
          $set: {
            [`sections.${sectionIndex}`]: section,
            lastAccessedAt: new Date(),
          },
          $unset: { [leaseField]: 1, compileLeaseExpiresAt: 1 },
        }
      );

      if (ttsModel && !session.pinnedTtsModel) {
        await LectureSession.updateOne(
          { _id: session._id },
          { $set: { pinnedTtsModel: ttsModel } }
        );
      }

      return NextResponse.json({
        section: section as LectureSectionSpec,
        cached: false,
      });
    } finally {
      await LessonBoard.updateOne(
        { _id: board._id },
        { $unset: { [leaseField]: 1 } }
      ).catch(() => {});
    }
  } catch (err) {
    return buildSafeErrorResponse("POST /api/lecturer/sessions/[sessionId]/compile-section", err, { fallbackMessage: "Failed to compile lecture section" });
  }
}
