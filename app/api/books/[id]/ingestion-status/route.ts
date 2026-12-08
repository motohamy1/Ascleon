import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { auth } from "@clerk/nextjs/server";
import { connectToDatabase } from "@/database/mongoose";
import Book from "@/database/models/book.model";
import BookSegment from "@/database/models/book-segment.model";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import { computeEffectiveIngestionState } from "@/lib/ai/rag/ingestion-status";
import { isSyntheticFallbackTopicTitle } from "@/lib/ai/rag/topic-resolution";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: "Missing book ID" }, { status: 400 });
    }

    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Book not found" }, { status: 404 });
    }

    await connectToDatabase();
    const bookObjectId = new mongoose.Types.ObjectId(id);
    const [book, segCount, withHeadings, withEmbeddings] = await Promise.all([
      Book.findById(bookObjectId)
        .select(
          "clerkId ingestionStatus ingestionProgress ingestionStage digestedPages totalPages domain subspecialty blueprint updatedAt"
        )
        .lean<any>(),
      BookSegment.countDocuments({ bookId: bookObjectId }),
      BookSegment.countDocuments({
        bookId: bookObjectId,
        headings: { $exists: true, $ne: [] },
      }),
      BookSegment.countDocuments({
        bookId: bookObjectId,
        "chunks.0.embedding.0": { $exists: true },
      }),
    ]);

    if (!book) {
      return NextResponse.json({ error: "Book not found" }, { status: 404 });
    }

    if (book.clerkId && book.clerkId !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const rawTopics = Array.isArray(book.blueprint?.topicMap?.topics)
      ? book.blueprint.topicMap.topics
      : [];
    const hasSyntheticTopics = rawTopics.some((t: any) =>
      isSyntheticFallbackTopicTitle(t?.title)
    );

    const effective = computeEffectiveIngestionState({
      status: book.ingestionStatus,
      progress: book.ingestionProgress,
      stage: book.ingestionStage,
      digestedPages: book.digestedPages,
      segCount,
      withHeadings,
      withEmbeddings,
      topicCount: rawTopics.length,
      hasSyntheticTopics,
      updatedAt: book.updatedAt,
    });

    return NextResponse.json({
      success: true,
      status: effective.status,
      needsReindex: effective.needsReindex,
      segCount,
      withHeadings,
      progress: effective.progress,
      stage: effective.stage,
      digestedPages: book.digestedPages || 0,
      totalPages: book.totalPages || 0,
      domain: book.domain || book.blueprint?.domain || "General Academic",
      subspecialty: book.subspecialty || book.blueprint?.subspecialty,
      blueprint: book.blueprint || {},
    });
  } catch (error) {
    return buildSafeErrorResponse("GET /api/books/[id]/ingestion-status", error, {
      fallbackMessage: "Failed to check book indexing status.",
    });
  }
}
