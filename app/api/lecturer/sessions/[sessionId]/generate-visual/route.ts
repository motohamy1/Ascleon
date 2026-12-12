import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import mongoose from "mongoose";
import z from "zod";
import { connectToDatabase } from "@/database/mongoose";
import LectureSession from "@/database/models/lecture-session.model";
import { getLecturerAccess } from "@/lib/lecturer/feature-gate";
import { generateAndVectorizeBeatSketch } from "@/lib/whiteboard/sketch";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";

export const maxDuration = 30;

const GenerateVisualSchema = z.object({
  artifactId: z.string().min(1).max(120),
  sketchPrompt: z.string().min(3).max(1200),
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

    const rl = checkRateLimit(`lecturer:visual:${userId}`, 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many visual sketch requests" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const { sessionId } = await context.params;
    if (!sessionId || !mongoose.Types.ObjectId.isValid(sessionId)) {
      return NextResponse.json({ error: "Invalid lecture session ID" }, { status: 400 });
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = GenerateVisualSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid visual generation payload" }, { status: 400 });
    }

    await connectToDatabase();
    const session = await LectureSession.findOne({
      _id: sessionId,
      clerkId: userId,
    }).lean();

    if (!session) {
      return NextResponse.json({ error: "Lecture session not found" }, { status: 404 });
    }

    const generated = await generateAndVectorizeBeatSketch({
      videoId: sessionId,
      beatIndex: 0,
      sketchPrompt: parsed.data.sketchPrompt,
      accentOrder: "black-blue-red",
    });

    await LectureSession.updateOne(
      { _id: sessionId, clerkId: userId, "canvasItems.id": parsed.data.artifactId },
      {
        $set: {
          "canvasItems.$.vectorData": generated.vectorData,
          "canvasItems.$.status": "ready",
        },
      }
    ).catch(() => {});

    return NextResponse.json({
      artifactId: parsed.data.artifactId,
      vectorData: generated.vectorData,
    });
  } catch (err) {
    return buildSafeErrorResponse("POST /api/lecturer/sessions/[sessionId]/generate-visual", err, {
      fallbackMessage: "Could not synthesize visual illustration",
    });
  }
}
