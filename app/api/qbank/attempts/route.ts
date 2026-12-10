import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import z from "zod";
import { connectToDatabase } from "@/database/mongoose";
import QuizAttempt from "@/database/models/quiz-attempt.model";
import { computeQuestionHash } from "@/lib/lecturer/hash";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import { sanitizePlainText } from "@/lib/security/sanitize";

const CreateAttemptSchema = z.object({
  bookId: z.string().min(1),
  bookSlug: z.string().min(1),
  topicTitle: z.string().trim().max(240).default(""),
  question: z.string().trim().min(1).max(2000),
  selectedIndex: z.number().int().min(0).max(10),
  isCorrect: z.boolean(),
  source: z.enum(["studio", "lecturer"]),
  lectureSessionId: z.string().min(1).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const bookId = searchParams.get("bookId") || "";
    if (!bookId) {
      return NextResponse.json({ error: "bookId is required" }, { status: 400 });
    }

    await connectToDatabase();

    const attempts = await QuizAttempt.find({ clerkId: userId, bookId })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const weakTopicCounts = new Map<string, number>();
    for (const item of attempts) {
      if (!item.isCorrect && item.topicTitle) {
        weakTopicCounts.set(
          item.topicTitle,
          (weakTopicCounts.get(item.topicTitle) || 0) + 1
        );
      }
    }

    const weakTopics = Array.from(weakTopicCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([topicTitle, incorrectCount]) => ({ topicTitle, incorrectCount }));

    return NextResponse.json({
      attempts: attempts.map((a) => ({
        ...a,
        _id: String(a._id),
        bookId: String(a.bookId),
        lectureSessionId: a.lectureSessionId ? String(a.lectureSessionId) : undefined,
      })),
      weakTopics,
    });
  } catch (err) {
    return buildSafeErrorResponse("GET /api/qbank/attempts", err, { fallbackMessage: "Failed to load quiz attempts" });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const rl = checkRateLimit(`qbank:attempts:${userId}`, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = CreateAttemptSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid quiz attempt payload" }, { status: 400 });
    }

    await connectToDatabase();

    const data = parsed.data;
    const created = await QuizAttempt.create({
      clerkId: userId,
      bookId: data.bookId,
      bookSlug: data.bookSlug,
      topicTitle: sanitizePlainText(data.topicTitle, 240),
      questionHash: computeQuestionHash(data.question),
      selectedIndex: data.selectedIndex,
      isCorrect: data.isCorrect,
      source: data.source,
      lectureSessionId: data.lectureSessionId,
    });

    return NextResponse.json(
      {
        attempt: {
          ...created.toObject(),
          _id: String(created._id),
          bookId: String(created.bookId),
          lectureSessionId: created.lectureSessionId
            ? String(created.lectureSessionId)
            : undefined,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return buildSafeErrorResponse("POST /api/qbank/attempts", err, { fallbackMessage: "Failed to record quiz attempt" });
  }
}
