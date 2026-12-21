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
  synthesizeLecturerCueAudioSequence,
} from "@/lib/lecturer/bilingual-voice";
import { getLecturerAccess } from "@/lib/lecturer/feature-gate";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import type { LectureOutlineItem, LectureSectionSpec } from "@/types/lecturer";

export const maxDuration = 60;

const CompileSectionSchema = z.object({
  sectionIndex: z.number().int().min(0).max(20),
  forceRetryAudio: z.boolean().optional(),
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

    const { sectionIndex, forceRetryAudio = false } = parsed.data;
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
        let healedSection: LectureSectionSpec;
        let usedModel: string | undefined;

        if (Array.isArray(teachingCues) && teachingCues.length > 0) {
          const seqResult = await synthesizeLecturerCueAudioSequence({
            lessonId: String(board._id),
            sectionIndex,
            cueTexts: teachingCues.map((c) => c.spokenText),
            language: session.language,
            voiceId: resolveProfessorVoiceId(session.voiceId),
            preferredModel: session.pinnedTtsModel,
          });
          usedModel = seqResult.model;
          const updatedTeachingCues = teachingCues.map((cue, idx) => ({
            ...cue,
            startMs: seqResult.cueTimings[idx]?.startMs ?? cue.startMs,
            endMs: seqResult.cueTimings[idx]?.endMs ?? cue.endMs,
          }));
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
            audioUrl: seqResult.audioUrl,
            audioDurationMs: seqResult.audioDurationMs,
            audioStatus: "ready",
            cues: updatedCues,
          };
        } else {
          const audioResult = await synthesizeLecturerBeatAudio({
            lessonId: String(board._id),
            sectionIndex,
            narration: existingSection.narrationScript,
            language: session.language,
            voiceId: resolveProfessorVoiceId(session.voiceId),
            preferredModel: session.pinnedTtsModel,
            strictPin: false,
          });
          usedModel = audioResult.model;
          healedSection = {
            ...existingSection,
            audioUrl: audioResult.audioUrl,
            audioDurationMs: audioResult.audioDurationMs,
            audioStatus: "ready",
            cues: buildCuesFromNarration(
              sectionIndex,
              existingSection.narrationScript,
              audioResult.audioDurationMs
            ),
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

    // Acquire short singleflight lease to deduplicate concurrent compilation
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + 25_000);
    await LessonBoard.updateOne(
      {
        _id: board._id,
        $or: [
          { compileLeaseExpiresAt: { $exists: false } },
          { compileLeaseExpiresAt: { $lt: now } },
        ],
      },
      { $set: { compileLeaseExpiresAt: leaseUntil } }
    );

    const [book, segments] = await Promise.all([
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

    const { section, ttsModel } = await compileLectureSection({
      lessonBoardId: String(board._id),
      sectionIndex,
      outlineItem,
      bookTitle: book?.title || board.bookTitle || "Study Source",
      scope: session.scope,
      language: session.language,
      voiceId: resolveProfessorVoiceId(session.voiceId),
      preferredModel: session.pinnedTtsModel,
      segments,
    });

    await LessonBoard.updateOne(
      { _id: board._id },
      {
        $set: {
          [`sections.${sectionIndex}`]: section,
          lastAccessedAt: new Date(),
        },
        $unset: { compileLeaseExpiresAt: 1 },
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
  } catch (err) {
    return buildSafeErrorResponse("POST /api/lecturer/sessions/[sessionId]/compile-section", err, { fallbackMessage: "Failed to compile lecture section" });
  }
}
