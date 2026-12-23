import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import z from "zod";
import { connectToDatabase } from "@/database/mongoose";
import Book from "@/database/models/book.model";
import BookSegment from "@/database/models/book-segment.model";
import LessonBoard from "@/database/models/lesson-board.model";
import LectureSession from "@/database/models/lecture-session.model";
import { computeScopeHash } from "@/lib/lecturer/hash";
import { getLecturerAccess } from "@/lib/lecturer/feature-gate";
import {
  buildCuesFromNarration,
  buildInitialBeatOutlineFromSegments,
  compileLectureOutline,
  compileLectureSection,
  LECTURER_PIPELINE_VERSION,
  resolveLectureScope,
} from "@/lib/lecturer/compiler";
import { checkAndClaimLecturerAccess, refundCredits } from "@/lib/usage.server";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import {
  resolveProfessorVoiceId,
  synthesizeLecturerBeatAudio,
} from "@/lib/lecturer/bilingual-voice";
import {
  LECTURER_LIVE_PIPELINE_VERSION,
  LectureScopeSchema,
  LecturerPermissionsSchema,
  type LectureOutlineItem,
  type LectureSectionSpec,
} from "@/types/lecturer";

export const maxDuration = 60;

const CreateLecturerSessionSchema = z.object({
  bookId: z.string().min(1),
  scope: LectureScopeSchema.optional(),
  currentPage: z.number().int().min(1).default(1),
  totalPages: z.number().int().min(1).max(10000).optional(),
  language: z.enum(["en", "ar", "mixed"]).default("en"),
  voiceId: z.string().optional(),
  mode: z.enum(["live", "legacy"]).optional().default("live"),
  permissions: LecturerPermissionsSchema.optional(),
});

function isCatalogOrOwnedBook(book: { clerkId?: unknown } | null | undefined, userId: string): boolean {
  if (!book) return false;
  if (!book.clerkId) return true;
  if (String(book.clerkId) === userId) return true;
  if (String(book.clerkId) === "sample" || String(book.clerkId) === "system") return true;
  return false;
}

export async function GET(req: NextRequest) {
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

    const { searchParams } = new URL(req.url);
    const bookId = searchParams.get("bookId") || "";
    const scopeHash = searchParams.get("scopeHash") || "";
    const language = searchParams.get("language") || "en";

    if (!bookId || !scopeHash) {
      return NextResponse.json({ error: "bookId and scopeHash are required" }, { status: 400 });
    }

    await connectToDatabase();

    const session = await LectureSession.findOne({
      clerkId: userId,
      bookId,
      scopeHash,
      language,
    }).lean();

    if (!session) {
      return NextResponse.json({ error: "Lecture session not found" }, { status: 404 });
    }

    const board = await LessonBoard.findById(session.lessonBoardId).lean();
    const sections = Array.isArray(board?.sections) ? (board.sections as unknown as LectureSectionSpec[]) : [];

    return NextResponse.json({
      session: {
        ...session,
        _id: String(session._id),
        bookId: String(session.bookId),
        lessonBoardId: String(session.lessonBoardId),
        sections,
      },
    });
  } catch (err) {
    return buildSafeErrorResponse("GET /api/lecturer/sessions", err, { fallbackMessage: "Failed to load lecture session" });
  }
}

export async function POST(req: NextRequest) {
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

    const rl = checkRateLimit(`lecturer:sessions:${userId}`, 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many lecture session requests. Please wait a moment." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = CreateLecturerSessionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid lecture session request" }, { status: 400 });
    }

    const { bookId, currentPage, language, mode } = parsed.data;
    const voiceId = resolveProfessorVoiceId(parsed.data.voiceId);

    await connectToDatabase();

    const book = await Book.findById(bookId).lean();
    if (!book) {
      return NextResponse.json({ error: "Book not found" }, { status: 404 });
    }
    if (!isCatalogOrOwnedBook(book, userId)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const totalPages = Math.max(
      1,
      Number(book.totalPages) || 1,
      parsed.data.totalPages || 1,
      parsed.data.scope?.endPage || 1
    );
    if (
      parsed.data.totalPages &&
      parsed.data.totalPages > (Number(book.totalPages) || 0)
    ) {
      await Book.updateOne(
        { _id: book._id },
        { $set: { totalPages: parsed.data.totalPages } }
      ).catch(() => {});
    }
    const scope = resolveLectureScope({
      book,
      currentPage,
      totalPages,
      requestedScope: parsed.data.scope,
    });
    const scopeHash = computeScopeHash(String(book._id), scope);
    const pageSpan = Math.max(1, scope.endPage - scope.startPage + 1);
    const isPrivateBook =
      Boolean(book.clerkId) &&
      String(book.clerkId) !== "sample" &&
      String(book.clerkId) !== "system";
    const ownerClerkId = isPrivateBook ? userId : "";

    const existingSession = await LectureSession.findOne({
      clerkId: userId,
      bookId: book._id,
      scopeHash,
      language,
    }).lean();

    const existingBoard =
      mode === "legacy"
        ? await LessonBoard.findOne({
            bookId: String(book._id),
            ownerClerkId,
            scopeHash,
            language,
            pacing: "auto",
            mode: "lecturer",
            pipelineVersion: LECTURER_PIPELINE_VERSION,
          }).lean()
        : null;

    const isCached =
      mode === "live"
        ? Boolean(
            existingSession &&
              Number(existingSession.pipelineVersion) === LECTURER_LIVE_PIPELINE_VERSION
          )
        : Boolean(
            existingBoard &&
              Array.isArray(existingBoard.sections) &&
              existingBoard.sections.length > 0 &&
              (existingBoard.sections[0] as unknown as { status?: string; audioUrl?: string } | undefined)?.status === "ready" &&
              Boolean((existingBoard.sections[0] as unknown as { audioUrl?: string } | undefined)?.audioUrl)
          );

    const access = await checkAndClaimLecturerAccess({
      clerkId: userId,
      bookId: String(book._id),
      scopeHash,
      language,
      pageSpan,
      isCached,
    });

    if (!access.allowed) {
      return NextResponse.json(
        {
          error: access.error,
          errorCode: access.errorCode,
          plan: access.plan,
          isBillingError: true,
        },
        { status: access.statusCode || 402 }
      );
    }

    if (mode === "live") {
      if (
        existingSession &&
        Number(existingSession.pipelineVersion) === LECTURER_LIVE_PIPELINE_VERSION
      ) {
        let resolvedOutline = Array.isArray(existingSession.outline)
          ? existingSession.outline
          : [];
        if (resolvedOutline.length === 0) {
          const segs = await BookSegment.find({
            bookId: book._id,
            pageNumber: { $gte: scope.startPage, $lte: scope.endPage },
          })
            .sort({ pageNumber: 1 })
            .select("pageNumber headings clinicalEntities goldStandards")
            .lean();
          resolvedOutline = buildInitialBeatOutlineFromSegments(segs, scope);
        }

        const patch: Record<string, unknown> = { voiceId };
        if (parsed.data.permissions) {
          patch.permissions = parsed.data.permissions;
        }
        if (
          resolvedOutline.length > 0 &&
          (!Array.isArray(existingSession.outline) || existingSession.outline.length === 0)
        ) {
          patch.outline = resolvedOutline;
        }

        await LectureSession.updateOne(
          { _id: existingSession._id },
          { $set: patch }
        ).catch(() => {});

        return NextResponse.json({
          session: {
            ...existingSession,
            outline: resolvedOutline,
            permissions: parsed.data.permissions || existingSession.permissions,
            voiceId,
            _id: String(existingSession._id),
            bookId: String(existingSession.bookId),
            lessonBoardId: existingSession.lessonBoardId
              ? String(existingSession.lessonBoardId)
              : undefined,
            sections: [],
          },
        });
      }

      if (existingSession) {
        await LectureSession.deleteOne({ _id: existingSession._id }).catch(() => {});
      }

      const initialSegments = await BookSegment.find({
        bookId: book._id,
        pageNumber: { $gte: scope.startPage, $lte: scope.endPage },
      })
        .sort({ pageNumber: 1 })
        .select("pageNumber headings clinicalEntities goldStandards")
        .lean();
      const initialOutline = buildInitialBeatOutlineFromSegments(initialSegments, scope);

      let liveDoc: InstanceType<typeof LectureSession>;
      try {
        liveDoc = await LectureSession.create({
          clerkId: userId,
          bookId: book._id,
          bookSlug: book.slug,
          pipelineVersion: LECTURER_LIVE_PIPELINE_VERSION,
          scopeHash,
          scope,
          language,
          voiceId,
          stageMode: "doctor_focus",
          canvasItems: [],
          prewarmedAssets: null,
          permissions: parsed.data.permissions || {
            syncPdfPages: true,
            allowAiAnnotations: true,
          },
          outline: initialOutline,
          isFreeTrial: access.isFreeTrial && !access.isReplay,
          status: "active",
        });
      } catch (createErr: unknown) {
        const mongoCode =
          createErr && typeof createErr === "object" && "code" in createErr
            ? (createErr as { code?: unknown }).code
            : undefined;
        if (mongoCode === 11000 && access.isFreeTrial) {
          return NextResponse.json(
            {
              error:
                "Your Free plan includes 1 full AI Lecturer topic trial. Upgrade to unlock unlimited topics.",
              errorCode: "FREE_TRIAL_EXHAUSTED",
              isBillingError: true,
            },
            { status: 403 }
          );
        }
        throw createErr;
      }

      const obj = liveDoc.toObject();
      return NextResponse.json({
        session: {
          ...obj,
          _id: String(liveDoc._id),
          bookId: String(liveDoc.bookId),
          sections: [],
        },
      });
    }

    // Fast path: resume existing session immediately (healing silent Section 0 if needed)
    if (existingSession && existingBoard) {
      const encoder = new TextEncoder();
      const existingSections = Array.isArray(existingBoard.sections)
        ? [...(existingBoard.sections as unknown as LectureSectionSpec[])]
        : [];
      let resolvedPinnedModel = existingSession.pinnedTtsModel;
      const firstSec = existingSections[0];
      if (
        firstSec &&
        firstSec.status === "ready" &&
        !firstSec.audioUrl &&
        firstSec.narrationScript?.trim()
      ) {
        try {
          const audioResult = await synthesizeLecturerBeatAudio({
            lessonId: String(existingBoard._id),
            sectionIndex: 0,
            narration: firstSec.narrationScript,
            language: existingSession.language,
            voiceId: resolveProfessorVoiceId(existingSession.voiceId),
            preferredModel: existingSession.pinnedTtsModel,
            strictPin: false,
          });
          const healedFirst: LectureSectionSpec = {
            ...firstSec,
            audioUrl: audioResult.audioUrl,
            audioDurationMs: audioResult.audioDurationMs,
            cues: buildCuesFromNarration(
              0,
              firstSec.narrationScript,
              audioResult.audioDurationMs
            ),
          };
          existingSections[0] = healedFirst;
          await LessonBoard.updateOne(
            { _id: existingBoard._id },
            {
              $set: {
                "sections.0": healedFirst,
                lastAccessedAt: new Date(),
              },
            }
          );
          if (audioResult.model && !resolvedPinnedModel) {
            resolvedPinnedModel = audioResult.model;
            await LectureSession.updateOne(
              { _id: existingSession._id },
              { $set: { pinnedTtsModel: audioResult.model } }
            );
          }
        } catch (healErr) {
          console.warn(
            "[Lecturer] Audio heal failed for cached section 0:",
            healErr instanceof Error ? healErr.message : healErr
          );
        }
      }

      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              JSON.stringify({
                type: "outline_ready",
                sessionId: String(existingSession._id),
                lessonBoardId: String(existingBoard._id),
                scope: existingSession.scope,
                scopeHash,
                outline: existingSession.outline || [],
                permissions: existingSession.permissions,
                viewport: existingSession.viewport,
                detourNodes: existingSession.detourNodes || [],
                currentSectionIndex: existingSession.currentSectionIndex || 0,
                currentOffsetMs: existingSession.currentOffsetMs || 0,
                isFreeTrial: Boolean(existingSession.isFreeTrial),
              }) + "\n"
            )
          );
          for (const sec of existingSections) {
            if (sec && sec.status === "ready") {
              controller.enqueue(
                encoder.encode(
                  JSON.stringify({
                    type: "section_ready",
                    sectionIndex: sec.sectionIndex,
                    section: sec,
                    pinnedTtsModel: resolvedPinnedModel,
                  }) + "\n"
                )
              );
            }
          }
          controller.close();
        },
      });
      return new NextResponse(stream, {
        status: 200,
        headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
      });
    }

    const segments = await BookSegment.find({
      bookId: book._id,
      pageNumber: { $gte: scope.startPage, $lte: scope.endPage },
    })
      .sort({ pageNumber: 1 })
      .select("pageNumber content headings clinicalEntities goldStandards")
      .lean();

    const rawTopics = (book.blueprint as { topicMap?: { topics?: unknown[] } } | undefined)?.topicMap?.topics;
    const bookHeadings: string[] = Array.isArray(rawTopics)
      ? rawTopics
          .map((t) =>
            t && typeof t === "object" ? String((t as Record<string, unknown>).title || "") : ""
          )
          .filter(Boolean)
      : [];

    let board = existingBoard;
    if (!board) {
      const outlineResult = await compileLectureOutline({
        bookId: String(book._id),
        bookTitle: book.title,
        scope,
        language,
        segments,
        bookHeadings,
      });

      board = await LessonBoard.findOneAndUpdate(
        {
          bookId: String(book._id),
          ownerClerkId,
          scopeHash,
          language,
          pacing: "auto",
          mode: "lecturer",
          pipelineVersion: LECTURER_PIPELINE_VERSION,
        },
        {
          $setOnInsert: {
            clerkId: ownerClerkId || undefined,
            ownerClerkId,
            bookId: String(book._id),
            bookTitle: book.title,
            scopeHash,
            pipelineVersion: LECTURER_PIPELINE_VERSION,
            mode: "lecturer",
            scope,
            language,
            pacing: "auto",
            title: outlineResult.title,
            objective: outlineResult.objective,
            sections: outlineResult.outline.map((o) => ({ ...o, status: "planned" })),
            activeVoiceId: voiceId,
            status: "rendering",
          },
          $set: { lastAccessedAt: new Date() },
        },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
      ).lean();
    }

    const outline: LectureOutlineItem[] = Array.isArray(board?.sections)
      ? (board!.sections as unknown as Array<Record<string, unknown>>).map((s, idx) => ({
          sectionIndex: Number.isFinite(Number(s.sectionIndex)) ? Number(s.sectionIndex) : idx,
          title: String(s.title || `Beat ${idx + 1}`),
          clinicalPhase:
            (s.clinicalPhase as LectureOutlineItem["clinicalPhase"]) || "mechanism",
          pageAnchor: Number(s.pageAnchor) || scope.startPage,
          ...(Array.isArray(s.mustTeach) ? { mustTeach: s.mustTeach as string[] } : {}),
          ...(Array.isArray(s.forbiddenDuplicates)
            ? { forbiddenDuplicates: s.forbiddenDuplicates as string[] }
            : {}),
          ...(typeof s.openingBridge === "string" ? { openingBridge: s.openingBridge } : {}),
          ...(typeof s.closingHandoff === "string" ? { closingHandoff: s.closingHandoff } : {}),
        }))
      : [];

    let sessionDoc: InstanceType<typeof LectureSession>;
    try {
      if (existingSession && !existingBoard) {
        await LectureSession.deleteOne({ _id: existingSession._id }).catch(() => {});
      }
      sessionDoc = await LectureSession.create({
        clerkId: userId,
        bookId: book._id,
        bookSlug: book.slug,
        lessonBoardId: board!._id,
        scopeHash,
        scope,
        language,
        voiceId,
        outline,
        isFreeTrial: access.isFreeTrial && !access.isReplay,
        status: "bootstrapping",
      });
    } catch (createErr: unknown) {
      const mongoCode =
        createErr && typeof createErr === "object" && "code" in createErr
          ? (createErr as { code?: unknown }).code
          : undefined;
      if (mongoCode === 11000 && access.isFreeTrial) {
        return NextResponse.json(
          {
            error: "Your Free plan includes 1 full AI Lecturer topic trial. Upgrade to unlock unlimited topics.",
            errorCode: "FREE_TRIAL_EXHAUSTED",
            isBillingError: true,
          },
          { status: 403 }
        );
      }
      throw createErr;
    }

    const encoder = new TextEncoder();
    const createdIsFreeTrial = Boolean(sessionDoc.isFreeTrial);
    const stream = new ReadableStream({
      async start(controller) {
        try {
          controller.enqueue(
            encoder.encode(
              JSON.stringify({
                type: "outline_ready",
                sessionId: String(sessionDoc._id),
                lessonBoardId: String(board!._id),
                scope,
                scopeHash,
                outline,
                permissions: sessionDoc.permissions,
                viewport: sessionDoc.viewport,
                detourNodes: [],
                currentSectionIndex: 0,
                currentOffsetMs: 0,
                isFreeTrial: createdIsFreeTrial,
              }) + "\n"
            )
          );

          const existingSection0 =
            (board?.sections?.[0] as unknown as LectureSectionSpec | undefined) || null;
          let section0: LectureSectionSpec;
          let ttsModel: string | undefined;

          if (existingSection0 && existingSection0.status === "ready" && existingSection0.audioUrl) {
            section0 = existingSection0 as LectureSectionSpec;
          } else {
            const compiled = await compileLectureSection({
              lessonBoardId: String(board!._id),
              sectionIndex: 0,
              outlineItem: outline[0],
              masterOutline: outline,
              previousBeatsLedger: [],
              bookTitle: book.title,
              scope,
              language,
              voiceId,
              segments,
            });
            section0 = compiled.section;
            ttsModel = compiled.ttsModel;

            await LessonBoard.updateOne(
              { _id: board!._id },
              {
                $set: {
                  "sections.0": section0,
                  lastAccessedAt: new Date(),
                },
              }
            );
          }

          await LectureSession.updateOne(
            { _id: sessionDoc._id },
            {
              $set: {
                ...(ttsModel ? { pinnedTtsModel: ttsModel } : {}),
                status: "active",
              },
            }
          );

          controller.enqueue(
            encoder.encode(
              JSON.stringify({
                type: "section_ready",
                sectionIndex: 0,
                section: section0,
                pinnedTtsModel: ttsModel,
              }) + "\n"
            )
          );
          controller.close();
        } catch (streamErr) {
          // Roll back trial claim and credits on unrecoverable Section 0 failure
          if (createdIsFreeTrial) {
            await LectureSession.deleteOne({ _id: sessionDoc._id }).catch(() => {});
          } else {
            await LectureSession.updateOne(
              { _id: sessionDoc._id },
              { $set: { status: "failed" } }
            ).catch(() => {});
          }
          if (access.creditsCharged > 0) {
            await refundCredits(userId, access.creditsCharged).catch(() => {});
          }
          controller.enqueue(
            encoder.encode(
              JSON.stringify({
                type: "error",
                error:
                  streamErr instanceof Error
                    ? streamErr.message
                    : "Failed to prepare lecture section",
              }) + "\n"
            )
          );
          controller.close();
        }
      },
    });

    return new NextResponse(stream, {
      status: 200,
      headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
    });
  } catch (err) {
    return buildSafeErrorResponse("POST /api/lecturer/sessions", err, { fallbackMessage: "Failed to start lecture session" });
  }
}
