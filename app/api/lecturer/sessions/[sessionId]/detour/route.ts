import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import z from "zod";
import { connectToDatabase } from "@/database/mongoose";
import BookSegment from "@/database/models/book-segment.model";
import LectureSession from "@/database/models/lecture-session.model";
import { compileTextDetour, MAX_DETOURS_PER_SESSION } from "@/lib/lecturer/compiler";
import { getLecturerAccess } from "@/lib/lecturer/feature-gate";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import type { DetourNodeRecord, LectureOutlineItem } from "@/types/lecturer";

const DetourRequestSchema = z.object({
  parentSectionIndex: z.number().int().min(0),
  question: z.string().trim().min(1).max(1000),
  artifact: z
    .object({
      title: z.string().trim().min(1).max(160),
      summary: z.string().trim().min(1).max(2000),
      boardOps: z.array(z.any()).optional(),
    })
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

    const rl = checkRateLimit(`lecturer:detour:${userId}`, 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const { sessionId } = await context.params;
    const rawBody = await req.json().catch(() => null);
    const parsed = DetourRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid detour request" }, { status: 400 });
    }

    await connectToDatabase();

    const session = await LectureSession.findById(sessionId).lean();
    if (!session) {
      return NextResponse.json({ error: "Lecture session not found" }, { status: 404 });
    }
    if (String(session.clerkId) !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const currentDetours = Array.isArray(session.detourNodes) ? session.detourNodes : [];
    if (currentDetours.length >= MAX_DETOURS_PER_SESSION) {
      return NextResponse.json(
        { error: `Maximum ${MAX_DETOURS_PER_SESSION} detours reached for this session.` },
        { status: 429 }
      );
    }

    const { parentSectionIndex, question, artifact } = parsed.data;
    let detour: DetourNodeRecord;

    if (artifact) {
      detour = {
        id: `detour-${parentSectionIndex}-${Date.now()}`,
        parentSectionIndex,
        question,
        title: artifact.title,
        summary: artifact.summary,
        boardOps: artifact.boardOps,
        createdAt: new Date().toISOString(),
      };
    } else {
      const outlineItem = (session.outline as LectureOutlineItem[])?.[parentSectionIndex];
      const pageAnchor = outlineItem?.pageAnchor || session.scope?.startPage || 1;
      const seg = await BookSegment.findOne({
        bookId: session.bookId,
        pageNumber: pageAnchor,
      })
        .select("content")
        .lean();

      detour = await compileTextDetour({
        question,
        beatTitle: outlineItem?.title || "Current Beat",
        beatSummary: outlineItem?.clinicalPhase || "clinical_pearl",
        pageText: seg?.content || "",
        language: session.language,
        arabicDialect: session.arabicDialect || "egyptian",
        parentSectionIndex,
      });
    }

    await LectureSession.updateOne(
      { _id: session._id, clerkId: userId },
      { $push: { detourNodes: detour } }
    );

    return NextResponse.json({ detour }, { status: 201 });
  } catch (err) {
    return buildSafeErrorResponse("POST /api/lecturer/sessions/[sessionId]/detour", err, { fallbackMessage: "Failed to create detour node" });
  }
}
