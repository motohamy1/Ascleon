import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import z from "zod";
import { connectToDatabase } from "@/database/mongoose";
import StudyAnnotation from "@/database/models/study-annotation.model";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import { sanitizePlainText } from "@/lib/security/sanitize";

const CreateAnnotationSchema = z.object({
  bookId: z.string().min(1),
  bookSlug: z.string().min(1),
  anchorType: z.enum(["pdf_page", "canvas_node"]),
  pageNumber: z.number().int().min(1).optional(),
  canvasNodeId: z.string().trim().min(1).max(160).optional(),
  quote: z.string().trim().max(1000).optional(),
  content: z.string().trim().min(1).max(4000),
  extractedPearls: z.array(z.string().trim().min(1)).max(10).optional(),
  imageUrl: z.string().trim().max(2000).optional(),
  author: z.enum(["user", "ai"]).default("user"),
  lectureSessionId: z.string().min(1).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const bookSlug = searchParams.get("bookSlug") || "";
    const includeDismissed = searchParams.get("includeDismissed") === "true";

    if (!bookSlug) {
      return NextResponse.json({ error: "bookSlug is required" }, { status: 400 });
    }

    await connectToDatabase();

    const query: Record<string, unknown> = {
      clerkId: userId,
      bookSlug,
    };
    if (!includeDismissed) {
      query.dismissed = { $ne: true };
    }

    const annotations = await StudyAnnotation.find(query)
      .sort({ pageNumber: 1, createdAt: -1 })
      .lean();

    return NextResponse.json({
      annotations: annotations.map((a) => ({
        ...a,
        _id: String(a._id),
        bookId: String(a.bookId),
        lectureSessionId: a.lectureSessionId ? String(a.lectureSessionId) : undefined,
      })),
    });
  } catch (err) {
    return buildSafeErrorResponse("GET /api/annotations", err, { fallbackMessage: "Failed to load annotations" });
  }
}

export async function POST(req: NextRequest) {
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

    const rawBody = await req.json().catch(() => null);
    const parsed = CreateAnnotationSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid annotation payload" }, { status: 400 });
    }

    await connectToDatabase();

    const data = parsed.data;
    const created = await StudyAnnotation.create({
      clerkId: userId,
      bookId: data.bookId,
      bookSlug: data.bookSlug,
      anchorType: data.anchorType,
      pageNumber: data.pageNumber,
      canvasNodeId: data.canvasNodeId,
      quote: data.quote ? sanitizePlainText(data.quote, 1000) : undefined,
      content: sanitizePlainText(data.content, 4000),
      extractedPearls: data.extractedPearls,
      imageUrl: data.imageUrl,
      author: data.author,
      lectureSessionId: data.lectureSessionId,
      dismissed: false,
    });

    return NextResponse.json(
      {
        annotation: {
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
    return buildSafeErrorResponse("POST /api/annotations", err, { fallbackMessage: "Failed to create annotation" });
  }
}
