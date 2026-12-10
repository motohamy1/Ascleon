import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import z from "zod";
import { connectToDatabase } from "@/database/mongoose";
import StudyAnnotation from "@/database/models/study-annotation.model";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import { sanitizePlainText } from "@/lib/security/sanitize";

const PatchAnnotationSchema = z.object({
  content: z.string().trim().min(1).max(4000).optional(),
  dismissed: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ annotationId: string }> }
) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const rl = checkRateLimit(`annotations:write:${userId}`, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const { annotationId } = await context.params;
    const rawBody = await req.json().catch(() => null);
    const parsed = PatchAnnotationSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid annotation update" }, { status: 400 });
    }

    await connectToDatabase();

    const update: Record<string, unknown> = {};
    if (parsed.data.content !== undefined) {
      update.content = sanitizePlainText(parsed.data.content, 4000);
    }
    if (parsed.data.dismissed !== undefined) {
      update.dismissed = parsed.data.dismissed;
    }

    const updated = await StudyAnnotation.findOneAndUpdate(
      { _id: annotationId, clerkId: userId },
      { $set: update },
      { returnDocument: "after" }
    ).lean();

    if (!updated) {
      return NextResponse.json({ error: "Annotation not found" }, { status: 404 });
    }

    return NextResponse.json({
      annotation: {
        ...updated,
        _id: String(updated._id),
        bookId: String(updated.bookId),
        lectureSessionId: updated.lectureSessionId
          ? String(updated.lectureSessionId)
          : undefined,
      },
    });
  } catch (err) {
    return buildSafeErrorResponse("PATCH /api/annotations/[annotationId]", err, { fallbackMessage: "Failed to update annotation" });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ annotationId: string }> }
) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const { annotationId } = await context.params;
    await connectToDatabase();

    const deleted = await StudyAnnotation.findOneAndDelete({
      _id: annotationId,
      clerkId: userId,
    }).lean();

    if (!deleted) {
      return NextResponse.json({ error: "Annotation not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return buildSafeErrorResponse("DELETE /api/annotations/[annotationId]", err, { fallbackMessage: "Failed to delete annotation" });
  }
}
