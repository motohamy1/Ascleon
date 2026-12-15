import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { connectToDatabase } from "@/database/mongoose";
import Book from "@/database/models/book.model";
import BookSegment from "@/database/models/book-segment.model";
import { retrieveFromBookRAG } from "@/lib/ai/rag/book-rag-retriever";
import { sanitizeTopicCandidates } from "@/lib/ai/rag/topic-resolution";
import { isPlaceholderPageText } from "@/lib/ai/rag/chunker";
import { retrieveEnrichedContext } from "@/lib/ai/knowledge/knowledge-retriever";
import { runStudyAgent } from "@/lib/ai/agent-harness";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import { sanitizePlainText, sanitizeRichText } from "@/lib/security/sanitize";
import type { EnrichedStudyContext } from "@/types/knowledge";

export const maxDuration = 30;

const VoiceToolsRequestSchema = z.object({
  tool: z.enum([
    "search_book_rag",
    "read_full_topic",
    "fetch_higher_authority_layer",
    "consult_deep_mentor",
  ]),
  bookId: z.string().max(120).optional(),
  bookTitle: z.string().max(240).optional().default("Study Material"),
  bookTopic: z.string().max(160).optional().default(""),
  activePage: z.number().int().min(1).max(10000).optional().default(1),
  studyScope: z
    .object({
      type: z.enum(["page", "range", "topic"]).optional(),
      startPage: z.number().int().min(1).max(10000),
      endPage: z.number().int().min(1).max(10000),
      topicTitle: z.string().max(240).optional(),
    })
    .optional(),
  livePageText: z.string().max(30000).optional().default(""),
  language: z.enum(["en", "ar", "mixed"]).optional().default("en"),
  args: z.record(z.string(), z.unknown()).optional().default({}),
});

interface BookLeanRecord {
  clerkId?: string;
  title?: string;
  topic?: string;
  domain?: string;
  subspecialty?: string;
  totalPages?: number;
  blueprint?: {
    primaryField?: string;
    subField?: string;
    authoritativeReferences?: unknown[];
    topicMap?: { topics?: unknown[] };
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

function extractBookRefNames(book: BookLeanRecord | null): string[] {
  const rawRefs = book?.blueprint?.authoritativeReferences;
  if (!Array.isArray(rawRefs)) return [];
  return rawRefs
    .map((r) => {
      if (typeof r === "string") return r.trim();
      if (r && typeof r === "object") {
        const obj = r as Record<string, unknown>;
        return String(obj.source || obj.title || obj.name || "").trim();
      }
      return "";
    })
    .filter(Boolean);
}

function buildEmptyEnriched(focalTopic: string): EnrichedStudyContext {
  return {
    focalTopic,
    authoritativeReferences: [],
    qbankVignettes: [],
    mnemonics: [],
    groundingSnippet: "",
  };
}

export async function POST(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = VoiceToolsRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid voice tool request payload." },
        { status: 400 }
      );
    }

    const { tool, activePage, studyScope, language, args } = parsed.data;
    const normalizedScope = studyScope
      ? {
          type: studyScope.type ?? ("range" as const),
          startPage: Math.max(1, Math.min(studyScope.startPage, studyScope.endPage)),
          endPage: Math.max(1, Math.max(studyScope.startPage, studyScope.endPage)),
          topicTitle: studyScope.topicTitle,
        }
      : null;
    const bookId = (parsed.data.bookId || "").trim();
    let resolvedBookTitle = sanitizePlainText(parsed.data.bookTitle, 240) || "Study Material";
    let resolvedBookTopic = sanitizePlainText(parsed.data.bookTopic, 160) || "";
    const livePageText = sanitizeRichText(parsed.data.livePageText, 25000);

    let book: BookLeanRecord | null = null;
    if (bookId && mongoose.Types.ObjectId.isValid(bookId)) {
      await connectToDatabase();
      book = await Book.findById(bookId)
        .select("clerkId title topic domain subspecialty blueprint totalPages")
        .lean<BookLeanRecord>();

      if (!book) {
        return NextResponse.json({ error: "Book not found" }, { status: 404 });
      }
      if (book.clerkId && book.clerkId !== userId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (book.title) resolvedBookTitle = book.title;
      if (!resolvedBookTopic) {
        resolvedBookTopic =
          book.domain || book.blueprint?.primaryField || book.topic || "";
      }
    }

    const bookRefs = extractBookRefNames(book);

    switch (tool) {
      case "search_book_rag": {
        const query = sanitizePlainText(String(args.query || ""), 400);
        if (!query) {
          return NextResponse.json(
            { error: "Missing search query for search_book_rag." },
            { status: 400 }
          );
        }
        const rawTopK = Number(args.topK);
        const topK = Number.isFinite(rawTopK)
          ? Math.max(1, Math.min(6, Math.round(rawTopK)))
          : 4;

        const ragResult = await retrieveFromBookRAG({
          bookId,
          query,
          scope: normalizedScope
            ? {
                type: normalizedScope.type,
                startPage: normalizedScope.startPage,
                endPage: normalizedScope.endPage,
                topicTitle: normalizedScope.topicTitle,
              }
            : {
                type: "range",
                startPage: 1,
                endPage: Math.max(1, book?.totalPages || 500),
              },
          activePage: normalizedScope
            ? Math.max(normalizedScope.startPage, Math.min(normalizedScope.endPage, activePage))
            : activePage,
          livePageText,
          topK,
        });

        return NextResponse.json({
          success: true,
          citedPages: ragResult.citedPages,
          retrievalMode: ragResult.retrievalMode,
          goldStandards: ragResult.goldStandardsFound,
          context: ragResult.combinedContext.slice(0, 5000),
        });
      }

      case "read_full_topic": {
        const requestedTitle = sanitizePlainText(String(args.topicTitle || ""), 200);
        const rawStart = Number(args.startPage);
        const rawEnd = Number(args.endPage);

        const candidates = sanitizeTopicCandidates(book?.blueprint?.topicMap?.topics).filter(
          (t) =>
            !normalizedScope ||
            (t.endPage >= normalizedScope.startPage && t.startPage <= normalizedScope.endPage)
        );
        let matchedTopicTitle =
          requestedTitle || normalizedScope?.topicTitle || `Active Topic (Page ${activePage})`;
        let startPage = Number.isFinite(rawStart) && rawStart >= 1 ? Math.round(rawStart) : 0;
        let endPage = Number.isFinite(rawEnd) && rawEnd >= 1 ? Math.round(rawEnd) : 0;

        if ((!startPage || !endPage) && candidates.length > 0) {
          const reqLower = requestedTitle.toLowerCase();
          const matched = reqLower
            ? candidates.find((t) => {
                const tLower = t.title.toLowerCase();
                return tLower === reqLower || tLower.includes(reqLower) || reqLower.includes(tLower);
              })
            : candidates.find((t) => activePage >= t.startPage && activePage <= t.endPage);

          if (matched) {
            matchedTopicTitle = matched.title;
            startPage = matched.startPage;
            endPage = matched.endPage;
          }
        }

        if (!startPage) startPage = normalizedScope ? normalizedScope.startPage : activePage;
        if (!endPage) {
          endPage = normalizedScope
            ? normalizedScope.endPage
            : Math.min(startPage + 3, book?.totalPages || startPage + 3);
        }
        if (endPage < startPage) {
          [startPage, endPage] = [endPage, startPage];
        }
        startPage = Math.max(1, startPage);
        endPage = Math.min(startPage + 9, endPage);
        if (normalizedScope) {
          startPage = Math.max(normalizedScope.startPage, Math.min(normalizedScope.endPage, startPage));
          endPage = Math.max(startPage, Math.min(normalizedScope.endPage, endPage));
        }

        const segmentsPromise =
          bookId && mongoose.Types.ObjectId.isValid(bookId)
            ? (async () => {
                await connectToDatabase();
                let segs = (await BookSegment.find({
                  bookId: new mongoose.Types.ObjectId(bookId),
                  pageNumber: { $gte: startPage, $lte: endPage },
                })
                  .sort({ pageNumber: 1, segmentIndex: 1 })
                  .lean()) as Array<{
                  pageNumber?: number;
                  segmentIndex?: number;
                  content?: string;
                  goldStandards?: string[];
                }>;

                if (segs.length === 0) {
                  segs = (await BookSegment.find({
                    bookId: new mongoose.Types.ObjectId(bookId),
                    segmentIndex: {
                      $gte: Math.max(0, startPage - 1),
                      $lte: Math.max(0, endPage - 1),
                    },
                  })
                    .sort({ segmentIndex: 1 })
                    .lean()) as typeof segs;
                }
                return segs;
              })()
            : Promise.resolve([]);

        const enrichedPromise = withTimeout(
          retrieveEnrichedContext({
            text: livePageText,
            query: matchedTopicTitle,
            bookTitle: resolvedBookTitle,
            bookTopic: resolvedBookTopic,
            bookReferences: bookRefs,
          }).catch(() => buildEmptyEnriched(matchedTopicTitle)),
          1200,
          buildEmptyEnriched(matchedTopicTitle)
        );

        const [segments, enriched] = await Promise.all([segmentsPromise, enrichedPromise]);

        const pageBlocks: string[] = [];
        const goldStandardsSet = new Set<string>();

        for (const seg of segments) {
          const pNum = seg.pageNumber || Number(seg.segmentIndex ?? 0) + 1;
          const content = String(seg.content || "").trim();
          if (content && !isPlaceholderPageText(content)) {
            pageBlocks.push(`--- [Page ${pNum}] ---\n${content}`);
          }
          if (Array.isArray(seg.goldStandards)) {
            seg.goldStandards.forEach((gs) => {
              if (gs) goldStandardsSet.add(String(gs));
            });
          }
        }

        if (pageBlocks.length === 0 && livePageText && !isPlaceholderPageText(livePageText)) {
          pageBlocks.push(`--- [Page ${activePage}] ---\n${livePageText}`);
        }

        const pagesContent = pageBlocks.join("\n\n").slice(0, 6200);
        const higherAuthorityPearls = [
          ...enriched.authoritativeReferences.flatMap((r) => [
            `${r.source}: ${r.excerpt}`,
            ...(r.clinicalPearls || []),
          ]),
          ...enriched.mnemonics.map((m) => `Mnemonic ${m.mnemonic}: ${m.rule}`),
        ]
          .filter(Boolean)
          .join(" | ")
          .slice(0, 1200);

        return NextResponse.json({
          success: true,
          topicTitle: matchedTopicTitle,
          startPage,
          endPage,
          pagesContent,
          goldStandards: Array.from(goldStandardsSet).slice(0, 8),
          higherAuthorityPearls,
        });
      }

      case "fetch_higher_authority_layer": {
        const topic = sanitizePlainText(String(args.topic || ""), 300) || resolvedBookTopic || resolvedBookTitle;
        const enriched = await withTimeout(
          retrieveEnrichedContext({
            text: livePageText,
            query: topic,
            bookTitle: resolvedBookTitle,
            bookTopic: resolvedBookTopic,
            bookReferences: bookRefs,
          }).catch(() => buildEmptyEnriched(topic)),
          2500,
          buildEmptyEnriched(topic)
        );

        return NextResponse.json({
          success: true,
          focalTopic: enriched.focalTopic,
          references: enriched.authoritativeReferences.slice(0, 3).map((r) => ({
            source: r.source,
            title: r.title,
            excerpt: r.excerpt,
            clinicalPearls: r.clinicalPearls,
          })),
          mnemonics: enriched.mnemonics.slice(0, 3),
          qbankVignettes: enriched.qbankVignettes.slice(0, 1).map((q) => ({
            topic: q.topic,
            vignette: q.vignette,
            highYieldTakeaway: q.highYieldTakeaway,
          })),
          groundingSnippet: enriched.groundingSnippet.slice(0, 3000),
        });
      }

      case "consult_deep_mentor": {
        const question = sanitizeRichText(String(args.question || ""), 2000);
        const topicTitle = sanitizePlainText(String(args.topicTitle || ""), 200);
        if (!question) {
          return NextResponse.json(
            { error: "Missing question for consult_deep_mentor." },
            { status: 400 }
          );
        }

        const [ragRes, enriched] = await Promise.all([
          bookId
            ? withTimeout(
                retrieveFromBookRAG({
                  bookId,
                  query: question,
                  scope: topicTitle
                    ? { type: "topic", topicTitle, startPage: activePage, endPage: activePage }
                    : { type: "page", startPage: activePage, endPage: activePage },
                  activePage,
                  livePageText,
                  topK: 4,
                }).catch(() => null),
                4000,
                null
              )
            : Promise.resolve(null),
          withTimeout(
            retrieveEnrichedContext({
              text: livePageText,
              query: topicTitle || question,
              bookTitle: resolvedBookTitle,
              bookTopic: resolvedBookTopic,
              bookReferences: bookRefs,
            }).catch(() => buildEmptyEnriched(topicTitle || resolvedBookTitle)),
            1200,
            buildEmptyEnriched(topicTitle || resolvedBookTitle)
          ),
        ]);

        const combinedContent = ragRes?.combinedContext || livePageText;
        const agentResult = await withTimeout(
          runStudyAgent(
            question,
            {
              bookId,
              bookTitle: resolvedBookTitle,
              bookTopic: resolvedBookTopic,
              bookReferences: bookRefs,
              currentSegmentIndex: Math.max(0, activePage - 1),
              currentPageNumber: activePage,
              currentSegmentContent: combinedContent,
              language,
              socraticMode: false,
            },
            { precomputedEnriched: enriched }
          ),
          14000,
          null
        );

        if (!agentResult) {
          return NextResponse.json({
            success: true,
            synthesis:
              "Deep consultation timed out; rely on the retrieved book context and higher-authority principles.",
            citations: ragRes?.citedPages?.map((p) => `Page ${p}`) || [`Page ${activePage}`],
            toolsUsed: [],
          });
        }

        const cleanSynthesis = agentResult.text
          .replace(/[*#_~`>]/g, "")
          .replace(/\n{3,}/g, "\n\n")
          .trim()
          .slice(0, 4500);

        return NextResponse.json({
          success: true,
          synthesis: cleanSynthesis,
          citations: agentResult.citations,
          toolsUsed: agentResult.toolsUsed,
        });
      }
    }
  } catch (error: unknown) {
    return buildSafeErrorResponse("POST /api/voice/tools", error, {
      fallbackMessage: "Failed to execute voice mentor tool.",
    });
  }
}
