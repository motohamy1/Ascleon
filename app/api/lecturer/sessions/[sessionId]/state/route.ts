import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import z from "zod";
import { connectToDatabase } from "@/database/mongoose";
import LectureSession from "@/database/models/lecture-session.model";
import {
  LecturerPermissionsSchema,
  LecturerStageModeSchema,
  LecturerViewportSchema,
} from "@/types/lecturer";
import { getLecturerAccess } from "@/lib/lecturer/feature-gate";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";

const PatchStateSchema = z.object({
  currentSectionIndex: z.number().int().min(0).optional(),
  currentOffsetMs: z.number().min(0).optional(),
  viewport: LecturerViewportSchema.optional(),
  permissions: LecturerPermissionsSchema.optional(),
  stageMode: LecturerStageModeSchema.optional(),
  canvasItems: z.array(z.record(z.string(), z.unknown())).max(80).optional(),
  status: z.enum(["bootstrapping", "active", "completed", "failed"]).optional(),
});

export async function GET(
  _req: NextRequest,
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
    await connectToDatabase();

    const doc = await LectureSession.findOne({
      _id: sessionId,
      clerkId: userId,
    }).lean();

    if (!doc) {
      return NextResponse.json({ error: "Lecture session not found" }, { status: 404 });
    }

    return NextResponse.json({
      session: {
        ...doc,
        _id: String(doc._id),
        bookId: String(doc.bookId),
        lessonBoardId: doc.lessonBoardId ? String(doc.lessonBoardId) : undefined,
      },
    });
  } catch (err) {
    return buildSafeErrorResponse("GET /api/lecturer/sessions/[sessionId]/state", err, {
      fallbackMessage: "Failed to load lecture session state",
    });
  }
}

export async function PATCH(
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

    const rl = checkRateLimit(`lecturer:state:${userId}`, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const { sessionId } = await context.params;
    const rawBody = await req.json().catch(() => null);
    const parsed = PatchStateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid state update payload" }, { status: 400 });
    }

    await connectToDatabase();

    const update: Record<string, unknown> = {};
    if (parsed.data.currentSectionIndex !== undefined) {
      update.currentSectionIndex = parsed.data.currentSectionIndex;
    }
    if (parsed.data.currentOffsetMs !== undefined) {
      update.currentOffsetMs = parsed.data.currentOffsetMs;
    }
    if (parsed.data.viewport !== undefined) {
      update.viewport = parsed.data.viewport;
    }
    if (parsed.data.permissions !== undefined) {
      update.permissions = parsed.data.permissions;
    }
    if (parsed.data.stageMode !== undefined) {
      update.stageMode = parsed.data.stageMode;
    }
    if (parsed.data.canvasItems !== undefined) {
      update.canvasItems = parsed.data.canvasItems;
    }
    if (parsed.data.status !== undefined) {
      update.status = parsed.data.status;
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ ok: true });
    }

    const res = await LectureSession.findOneAndUpdate(
      { _id: sessionId, clerkId: userId },
      { $set: update },
      { returnDocument: "after" }
    ).lean();

    if (!res) {
      return NextResponse.json({ error: "Lecture session not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return buildSafeErrorResponse("PATCH /api/lecturer/sessions/[sessionId]/state", err, { fallbackMessage: "Failed to update lecture session state" });
  }
}
