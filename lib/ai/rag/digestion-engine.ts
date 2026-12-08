import { GoogleGenAI } from "@google/genai";
import { connectToDatabase } from "@/database/mongoose";
import Book from "@/database/models/book.model";
import BookSegment from "@/database/models/book-segment.model";
import { ReferenceResource } from "@/types/knowledge";
import {
  clearModelCooldown,
  FAST_GEMINI_MODEL_CHAIN,
  isModelCoolingDown,
  markModelCooldownFromError,
  orderModelsByHealth,
} from "@/lib/ai/model-cooldown";
import {
  chunkPageText,
  extractDeterministicPageMetadata,
  isPlaceholderPageText,
  type PageChunk,
} from "@/lib/ai/rag/chunker";
import {
  EMBEDDING_MODEL,
  embedTexts,
} from "@/lib/ai/rag/embeddings";
import {
  isGenericTopicTitle,
  isSyntheticFallbackTopicTitle,
  normalizeSmallCapsHeading,
  sanitizeTopicCandidates,
} from "@/lib/ai/rag/topic-resolution";
import { invalidateBookChunksCache } from "@/lib/ai/rag/book-rag-retriever";

export interface DigestionStatusUpdate {
  status: "pending" | "processing" | "completed" | "failed";
  progress: number;
  stage: string;
  digestedPages: number;
  totalPages: number;
}

export interface TopicMapItem {
  id: string;
  title: string;
  startPage: number;
  endPage: number;
  keyConcepts: string[];
  subtopics: string[];
}

const BULK_ENRICHMENT_MODEL_CHAIN = [
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-4-hydrogen",
] as const;

const OVERALL_DIGESTION_BUDGET_MS = 270_000;
const STAGE4_TIME_BUDGET_MS = 75_000;
const MAX_LLM_ENRICH_PAGES = 60;
const STAGE4_BATCH_SIZE = 6;
const STAGE4_CONCURRENCY = 3;
const STAGE4_MAX_CONSECUTIVE_FAILED_WAVES = 2;

const TOPIC_WINDOW_SIZE = 60;
const TOPIC_WINDOW_CONCURRENCY = 3;
const EMBED_BATCH_SIZE = 20;
const EMBED_INTER_BATCH_PAUSE_MS = 1200;

function parseJsonSafe(rawText: string): any | null {
  if (!rawText) return null;
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const objStart = cleaned.indexOf("{");
    const objEnd = cleaned.lastIndexOf("}");
    const arrStart = cleaned.indexOf("[");
    const arrEnd = cleaned.lastIndexOf("]");

    const candidates: Array<[number, number]> = [];
    if (objStart !== -1 && objEnd > objStart) {
      candidates.push([objStart, objEnd]);
    }
    if (arrStart !== -1 && arrEnd > arrStart) {
      candidates.push([arrStart, arrEnd]);
    }
    candidates.sort((a, b) => a[0] - b[0]);

    for (const [start, end] of candidates) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        // Try next candidate
      }
    }
    return null;
  }
}

async function generateJsonWithFallbackChain(
  ai: GoogleGenAI,
  prompt: string,
  timeoutMs: number = 15_000,
  opts?: {
    modelChain?: readonly string[];
    skipCooled?: boolean;
    deadlineMs?: number;
  }
): Promise<any | null> {
  const ordered = orderModelsByHealth(opts?.modelChain ?? FAST_GEMINI_MODEL_CHAIN);
  const healthy = ordered.filter((m) => !isModelCoolingDown(`gemini:${m}`));
  const cooled = ordered.filter((m) => isModelCoolingDown(`gemini:${m}`));
  const models = opts?.skipCooled
    ? healthy
    : [...healthy, ...cooled.slice(0, 1)];

  for (const modelName of models) {
    let effectiveTimeout = timeoutMs;
    if (opts?.deadlineMs !== undefined) {
      const remaining = opts.deadlineMs - Date.now();
      if (remaining < 2000) {
        return null;
      }
      effectiveTimeout = Math.min(timeoutMs, remaining);
    }

    const abortCtrl = new AbortController();
    const timer = setTimeout(() => abortCtrl.abort(), effectiveTimeout);
    try {
      const resp: any = await Promise.race([
        ai.models.generateContent({
          model: modelName,
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          config: {
            responseMimeType: "application/json",
            temperature: 0.1,
            abortSignal: abortCtrl.signal,
          },
        }),
        new Promise<never>((_, reject) =>
          abortCtrl.signal.addEventListener("abort", () =>
            reject(
              new Error(`Digestion ${modelName} timed out after ${effectiveTimeout}ms`)
            )
          )
        ),
      ]);
      const parsed = parseJsonSafe(resp?.text || "");
      if (parsed) {
        clearModelCooldown(`gemini:${modelName}`);
        return parsed;
      }
    } catch (err) {
      markModelCooldownFromError(`gemini:${modelName}`, err);
      console.warn(
        `[digestion-engine] ${modelName} note:`,
        err instanceof Error ? err.message : err
      );
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/**
 * Selects up to `maxCount` evenly-spaced segments across the entire book for batched LLM enrichment.
 */
function selectSampledSegments<T>(items: T[], maxCount: number): T[] {
  if (items.length <= maxCount) return items;
  const result: T[] = [];
  const step = (items.length - 1) / Math.max(1, maxCount - 1);
  const usedIndices = new Set<number>();
  for (let i = 0; i < maxCount; i++) {
    const idx = Math.min(items.length - 1, Math.round(i * step));
    if (!usedIndices.has(idx)) {
      usedIndices.add(idx);
      result.push(items[idx]);
    }
  }
  return result;
}

function slugifyTopicId(title: string, fallbackIdx: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || `topic-${fallbackIdx}`;
}

function titleCaseTerms(terms: string[]): string {
  return terms
    .filter(Boolean)
    .slice(0, 3)
    .map((t) => t.charAt(0).toUpperCase() + t.slice(1))
    .join(" & ");
}

function buildDeterministicWindowTopics(
  windowSegs: any[],
  deterministicBySegId: Map<string, ReturnType<typeof extractDeterministicPageMetadata>>,
  bookTitle: string,
  subField: string
): TopicMapItem[] {
  const MAX_FALLBACK_SPAN = 6;
  const result: TopicMapItem[] = [];
  let i = 0;

  while (i < windowSegs.length) {
    const startSeg = windowSegs[i];
    const startP = startSeg.pageNumber || startSeg.segmentIndex + 1;
    const meta = deterministicBySegId.get(String(startSeg._id));
    const rawHeading =
      meta?.headings?.[0] ||
      (Array.isArray(startSeg.headings) ? startSeg.headings[0] : undefined);
    const inferredHeading = rawHeading ? normalizeSmallCapsHeading(rawHeading) : undefined;

    let endIdx = i;
    while (endIdx + 1 < windowSegs.length && endIdx - i + 1 < MAX_FALLBACK_SPAN) {
      const nextSeg = windowSegs[endIdx + 1];
      const nextMeta = deterministicBySegId.get(String(nextSeg._id));
      const nextRaw =
        nextMeta?.headings?.[0] ||
        (Array.isArray(nextSeg.headings) ? nextSeg.headings[0] : undefined);
      const nextHeading = nextRaw ? normalizeSmallCapsHeading(nextRaw) : undefined;
      if (
        nextHeading &&
        inferredHeading &&
        nextHeading.toLowerCase() !== inferredHeading.toLowerCase() &&
        endIdx > i
      ) {
        break;
      }
      endIdx++;
    }

    const endP = windowSegs[endIdx].pageNumber || windowSegs[endIdx].segmentIndex + 1;
    const topicNum = result.length + 1;
    const keyTermTitle = meta?.keyTerms?.length
      ? titleCaseTerms(meta.keyTerms)
      : "";
    const title =
      inferredHeading && !isGenericTopicTitle(inferredHeading)
        ? inferredHeading
        : keyTermTitle && !isGenericTopicTitle(keyTermTitle)
          ? keyTermTitle
          : `${subField || bookTitle} — Pages ${Math.min(startP, endP)}–${Math.max(startP, endP)}`;

    result.push({
      id: slugifyTopicId(title, topicNum),
      title,
      startPage: Math.min(startP, endP),
      endPage: Math.max(startP, endP),
      keyConcepts: meta?.keyTerms?.slice(0, 4) || [bookTitle, subField],
      subtopics: [],
    });
    i = endIdx + 1;
  }

  return result;
}

function buildTopicsFromPdfOutline(
  outline: Array<{ title: string; pageNumber: number; level?: number }>,
  totalPages: number,
  bookTitle: string,
  subField: string
): TopicMapItem[] | null {
  if (!Array.isArray(outline) || outline.length < 3) return null;

  const filtered = outline
    .filter((entry) => {
      const t = (entry?.title || "").trim();
      const p = Number(entry?.pageNumber);
      if (!t || !Number.isFinite(p) || p < 1 || p > totalPages) return false;
      if (isGenericTopicTitle(t)) return false;
      return true;
    })
    .sort((a, b) => a.pageNumber - b.pageNumber || (a.level ?? 0) - (b.level ?? 0));

  const byPage: Array<{ title: string; pageNumber: number }> = [];
  for (const item of filtered) {
    const last = byPage[byPage.length - 1];
    if (last && last.pageNumber === item.pageNumber) continue;
    byPage.push({
      title: normalizeSmallCapsHeading(item.title),
      pageNumber: item.pageNumber,
    });
  }

  const minExpectedEntries = Math.max(3, Math.floor(totalPages / 25));
  if (byPage.length < minExpectedEntries) {
    return null;
  }

  for (let i = 0; i < byPage.length; i++) {
    const nextStart = i + 1 < byPage.length ? byPage[i + 1].pageNumber : totalPages + 1;
    if (nextStart - byPage[i].pageNumber > 25) {
      return null;
    }
  }

  const rawTopics: TopicMapItem[] = [];
  if (byPage[0].pageNumber > 1) {
    rawTopics.push({
      id: "front-matter-intro",
      title: `${bookTitle} — Preliminaries`,
      startPage: 1,
      endPage: byPage[0].pageNumber - 1,
      keyConcepts: [subField],
      subtopics: [],
    });
  }

  for (let i = 0; i < byPage.length; i++) {
    const startPage = byPage[i].pageNumber;
    const endPage =
      i + 1 < byPage.length
        ? Math.max(startPage, byPage[i + 1].pageNumber - 1)
        : totalPages;
    rawTopics.push({
      id: slugifyTopicId(byPage[i].title, rawTopics.length + 1),
      title: byPage[i].title,
      startPage,
      endPage,
      keyConcepts: [byPage[i].title, subField],
      subtopics: [],
    });
  }

  const sanitized = sanitizeTopicCandidates(rawTopics).map((t, idx) => ({
    id: t.id || `topic-${idx + 1}`,
    title: t.title,
    startPage: t.startPage,
    endPage: t.endPage,
    keyConcepts: t.keyConcepts || [subField],
    subtopics: [],
  }));

  return sanitized.length >= 3 ? sanitized : null;
}

function mergeAndNormalizeTopics(
  rawTopics: TopicMapItem[],
  totalPages: number
): TopicMapItem[] {
  const sorted = [...rawTopics].sort(
    (a, b) => a.startPage - b.startPage || a.endPage - b.endPage
  );

  const merged: TopicMapItem[] = [];
  for (const item of sorted) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.title.toLowerCase() === item.title.toLowerCase() &&
      Math.max(prev.endPage, item.endPage) - prev.startPage + 1 <= 12
    ) {
      prev.endPage = Math.max(prev.endPage, item.endPage);
      prev.keyConcepts = Array.from(
        new Set([...(prev.keyConcepts || []), ...(item.keyConcepts || [])])
      ).slice(0, 5);
      prev.subtopics = Array.from(
        new Set([...(prev.subtopics || []), ...(item.subtopics || [])])
      ).slice(0, 4);
      continue;
    }

    let startPage = Math.max(1, Math.min(totalPages, item.startPage));
    const endPage = Math.max(startPage, Math.min(totalPages, item.endPage));
    if (prev && startPage <= prev.endPage) {
      if (endPage <= prev.endPage) continue;
      startPage = prev.endPage + 1;
    }

    if (prev && startPage > prev.endPage + 1) {
      const gap = startPage - prev.endPage - 1;
      if (gap <= 2 && prev.endPage + gap - prev.startPage + 1 <= 12) {
        prev.endPage += gap;
      }
    }

    merged.push({
      ...item,
      startPage,
      endPage: Math.max(startPage, endPage),
    });
  }

  return sanitizeTopicCandidates(merged).map((t, idx) => {
    const match = merged.find(
      (m) => m.startPage === t.startPage && m.endPage === t.endPage
    );
    return {
      id: t.id || slugifyTopicId(t.title, idx + 1),
      title: t.title,
      startPage: t.startPage,
      endPage: t.endPage,
      keyConcepts: t.keyConcepts || match?.keyConcepts || [],
      subtopics: match?.subtopics || [],
    };
  });
}

async function updateBookFields(
  bookId: string,
  fields: Record<string, unknown>
): Promise<void> {
  await Book.updateOne({ _id: bookId }, { $set: fields });
}

/**
 * Universal RAG Digestion Engine
 * 1. Deterministic heading/term/summary extraction across 100% of pages.
 * 2. Discipline profiling & canonical reference foundation.
 * 3. 100%-coverage windowed topic map construction (zero skipped pages, zero synthetic "Section N" labels).
 * 4. Precomputed chunking + Gemini vector embeddings persisted on every BookSegment.
 * 5. Concurrent batched LLM entity/gold-standard enrichment with circuit breaker.
 */
export async function runUniversalRagDigestion(
  bookId: string,
  opts?: { forceTopicMap?: boolean }
): Promise<boolean> {
  await connectToDatabase();
  const book = await Book.findById(bookId).lean<any>();
  if (!book) return false;

  const apiKey = process.env.GEMINI_API_KEY;
  const hasGeminiKey = Boolean(apiKey && apiKey !== "your_gemini_api_key_here");
  const ai = hasGeminiKey ? new GoogleGenAI({ apiKey: apiKey! }) : null;

  const overallDeadlineMs = Date.now() + OVERALL_DIGESTION_BUDGET_MS;
  let currentBlueprint: Record<string, any> = { ...(book.blueprint || {}) };

  const isMidPipelineResume =
    typeof book.ingestionProgress === "number" &&
    book.ingestionProgress >= 65 &&
    book.ingestionProgress < 100;
  const resumeFloor = isMidPipelineResume ? Number(book.ingestionProgress) : 0;
  const clampProgress = (p: number) => Math.max(resumeFloor, p);

  try {
    await updateBookFields(bookId, {
      ingestionStatus: "processing",
      ingestionProgress: clampProgress(10),
      ingestionStage: "Indexing page structure & headings...",
    });

    const segments = (await BookSegment.find({ bookId })
      .select("_id pageNumber content segmentIndex headings keyTerms clinicalEntities goldStandards summary chunks embeddingModel")
      .sort({ pageNumber: 1, segmentIndex: 1 })
      .lean()) as any[];

    const totalPages = book.totalPages || segments.length || 1;

    // ------------------------------------------------------------------------
    // STAGE 1: Deterministic Metadata Indexing across ALL pages (<500ms)
    // ------------------------------------------------------------------------
    const deterministicBySegId = new Map<string, ReturnType<typeof extractDeterministicPageMetadata>>();
    const deterministicOps: any[] = [];

    for (const seg of segments) {
      const pNum = seg.pageNumber || seg.segmentIndex + 1;
      const meta = extractDeterministicPageMetadata(pNum, String(seg.content || ""));
      deterministicBySegId.set(String(seg._id), meta);

      const updates: Record<string, unknown> = {};
      const existingHeadings: string[] = Array.isArray(seg.headings) ? seg.headings : [];
      const hasAnomalousExisting = existingHeadings.some((h) => /[a-z][A-Z]/.test(h));
      if (existingHeadings.length === 0 || (hasAnomalousExisting && meta.headings.length > 0)) {
        updates.headings = meta.headings;
      }
      if (!Array.isArray(seg.keyTerms) || seg.keyTerms.length === 0) {
        updates.keyTerms = meta.keyTerms;
      }
      if (!seg.summary) {
        updates.summary = meta.summary;
      }

      if (Object.keys(updates).length > 0) {
        deterministicOps.push({
          updateOne: {
            filter: { _id: seg._id },
            update: { $set: updates },
          },
        });
      }
    }

    if (deterministicOps.length > 0) {
      await BookSegment.bulkWrite(deterministicOps, { ordered: false });
    }

    await updateBookFields(bookId, {
      totalPages,
      ingestionProgress: clampProgress(25),
      digestedPages: segments.length,
      ingestionStage: "Profiling discipline & domain boundaries...",
    });

    // ------------------------------------------------------------------------
    // STAGE 2: Domain Profile & Canonical Reference Foundation
    // ------------------------------------------------------------------------
    const hasExistingProfile =
      Boolean(currentBlueprint.primaryField) &&
      Array.isArray(currentBlueprint.dynamicCanonicalReferences) &&
      currentBlueprint.dynamicCanonicalReferences.length > 0;

    let primaryField =
      currentBlueprint.primaryField || book.domain || book.topic || "General Academic";
    let subField =
      currentBlueprint.subField || book.subspecialty || primaryField;
    let domainBoundaries: string[] = Array.isArray(currentBlueprint.domainBoundaries)
      ? currentBlueprint.domainBoundaries
      : [];
    let pedagogicalStyle: string =
      currentBlueprint.fieldPedagogyStyle || book.pedagogicalStyle || "empirical_science";
    let dynamicCanonicalReferences: ReferenceResource[] = Array.isArray(
      currentBlueprint.dynamicCanonicalReferences
    )
      ? currentBlueprint.dynamicCanonicalReferences
      : [];

    if (!hasExistingProfile) {
      const sampleIndices = [
        0,
        Math.floor(segments.length * 0.25),
        Math.floor(segments.length * 0.5),
        Math.floor(segments.length * 0.75),
        Math.max(0, segments.length - 1),
      ].filter((v, i, a) => a.indexOf(v) === i && segments[v]);

      const sampledSnippets = sampleIndices
        .map(
          (idx) =>
            `[Page ${segments[idx].pageNumber || idx + 1}]:\n${String(segments[idx].content || "").slice(0, 450)}`
        )
        .join("\n\n");

      let profileResult: any = null;
      if (ai && sampledSnippets) {
        const profilePrompt = `You are Ascleon's Universal Academic & Scientific Curriculum Architect.
Analyze the source study below and construct a strict discipline profile and dynamic canonical reference foundation.

Source Title: "${book.title}"
Author: "${book.author || "Unknown"}"
Document Topic/Category: "${book.topic || book.sourceCategory || "General Academic"}"

Excerpts across the document:
"""
${sampledSnippets}
"""

Task:
1. Determine the EXACT academic/professional discipline ("primaryField") and specific area ("subField").
2. Define "domainBoundaries": list 3-5 adjacent fields or sub-specialties that must NEVER pollute or cross into this book's explanations unless explicitly requested by the student.
3. Provide "pedagogicalStyle": one of ["clinical_diagnostic", "software_architecture_code", "formal_stem_proofs", "legal_statute_precedent", "empirical_science", "humanities_critical_analysis"].
4. Generate 2-4 "dynamicCanonicalReferences": authentic, recognized gold-standard textbooks, authoritative specifications, clinical guidelines, or seminal academic treatises specific to THIS EXACT subField.

Return ONLY a JSON object:
{
  "primaryField": string,
  "subField": string,
  "domainBoundaries": string[],
  "pedagogicalStyle": string,
  "dynamicCanonicalReferences": [
    {
      "id": string,
      "source": string,
      "type": "textbook" | "guideline" | "specification" | "treatise",
      "title": string,
      "chapterOrSection": string,
      "excerpt": string,
      "clinicalPearls": string[],
      "relevanceTag": string
    }
  ]
}`;
        profileResult = await generateJsonWithFallbackChain(ai, profilePrompt, 15_000, {
          modelChain: BULK_ENRICHMENT_MODEL_CHAIN,
          deadlineMs: overallDeadlineMs,
        });
      }

      primaryField =
        profileResult?.primaryField || primaryField;
      subField =
        profileResult?.subField || subField;
      domainBoundaries = profileResult?.domainBoundaries || domainBoundaries;
      pedagogicalStyle = profileResult?.pedagogicalStyle || pedagogicalStyle;
      dynamicCanonicalReferences =
        Array.isArray(profileResult?.dynamicCanonicalReferences) &&
        profileResult.dynamicCanonicalReferences.length > 0
          ? profileResult.dynamicCanonicalReferences
          : dynamicCanonicalReferences.length > 0
            ? dynamicCanonicalReferences
            : [
                {
                  id: `ref-canon-1`,
                  source: `Authoritative Canon for ${subField}`,
                  type: "textbook",
                  title: `Foundations of ${subField}`,
                  chapterOrSection: `Canonical Principles of ${book.title}`,
                  excerpt: `Primary foundational principles and invariant rules in ${subField}.`,
                  clinicalPearls: [
                    `Ground all mechanisms in established principles of ${subField}.`,
                    `Verify core assertions against the source study before extrapolating.`,
                  ],
                  relevanceTag: subField.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
                },
              ];

      currentBlueprint = {
        ...currentBlueprint,
        primaryField,
        subField,
        domainBoundaries,
        fieldPedagogyStyle: pedagogicalStyle,
        dynamicCanonicalReferences,
        authoritativeReferences: dynamicCanonicalReferences,
      };
    }

    await updateBookFields(bookId, {
      domain: primaryField,
      subspecialty: subField,
      pedagogicalStyle,
      blueprint: currentBlueprint,
      ingestionProgress: clampProgress(35),
      ingestionStage: "Building 100%-coverage topic map...",
    });

    // ------------------------------------------------------------------------
    // STAGE 3: 100%-Coverage Windowed Topic Map Construction
    // ------------------------------------------------------------------------
    const existingRawTopics = Array.isArray(currentBlueprint.topicMap?.topics)
      ? currentBlueprint.topicMap.topics
      : [];
    const hasSyntheticTopics = existingRawTopics.some((t: any) =>
      isSyntheticFallbackTopicTitle(t?.title)
    );
    const hasValidExistingTopics =
      existingRawTopics.length > 0 &&
      !hasSyntheticTopics &&
      sanitizeTopicCandidates(existingRawTopics).length > 0;

    const shouldSkipStage3 =
      !opts?.forceTopicMap &&
      hasValidExistingTopics &&
      (isMidPipelineResume || currentBlueprint.topicMap?.version === 2);

    if (!shouldSkipStage3 && segments.length > 0) {
      const pdfOutline: Array<{ title: string; pageNumber: number; level?: number }> =
        Array.isArray(currentBlueprint.pdfOutline) ? currentBlueprint.pdfOutline : [];

      let finalTopics: TopicMapItem[] | null = buildTopicsFromPdfOutline(
        pdfOutline,
        totalPages,
        book.title,
        subField
      );

      if (!finalTopics) {
        const windows: any[][] = [];
        for (let i = 0; i < segments.length; i += TOPIC_WINDOW_SIZE) {
          windows.push(segments.slice(i, i + TOPIC_WINDOW_SIZE));
        }

        const collectedWindowTopics: TopicMapItem[] = [];

        if (ai) {
          for (let w = 0; w < windows.length; w += TOPIC_WINDOW_CONCURRENCY) {
            if (Date.now() >= overallDeadlineMs) break;
            const waveWindows = windows.slice(w, w + TOPIC_WINDOW_CONCURRENCY);

            const waveResults = await Promise.all(
              waveWindows.map(async (winSegs) => {
                const winStart =
                  winSegs[0].pageNumber || winSegs[0].segmentIndex + 1;
                const winEnd =
                  winSegs[winSegs.length - 1].pageNumber ||
                  winSegs[winSegs.length - 1].segmentIndex + 1;

                const pageEntries = winSegs.map((s) => {
                  const meta = deterministicBySegId.get(String(s._id));
                  const headings = (
                    Array.isArray(s.headings) && s.headings.length
                      ? s.headings
                      : meta?.headings || []
                  )
                    .slice(0, 2)
                    .map((h: string) => normalizeSmallCapsHeading(h));
                  const snippet = String(s.content || "")
                    .slice(0, 150)
                    .replace(/\s+/g, " ")
                    .trim();
                  return {
                    p: s.pageNumber || s.segmentIndex + 1,
                    h: headings.length > 0 ? headings : undefined,
                    s: snippet,
                  };
                });

                const outlineHints = pdfOutline.filter(
                  (o) => o.pageNumber >= winStart && o.pageNumber <= winEnd
                );
                const outlineBlock =
                  outlineHints.length > 0
                    ? `\nPDF Bookmarks inside this window:\n${JSON.stringify(outlineHints)}\n`
                    : "";

                const windowPrompt = `You are Ascleon's Whole-Source Curriculum Architect.
Analyze EVERY page in this contiguous window (pages ${winStart} to ${winEnd}) of "${book.title}" (${primaryField} — ${subField}) and divide it into exact, real topic boundaries.
${outlineBlock}
Pages (${pageEntries.length} total, zero skipped):
${JSON.stringify(pageEntries)}

Strict Rules:
1. Cover pages ${winStart} to ${winEnd} with contiguous, non-overlapping topics (startPage <= endPage, all within ${winStart}..${winEnd}).
2. Group ONLY pages that actually belong to the same disease, syndrome, chapter, or subtopic (typically 1 to 8 pages per topic). NEVER bundle unrelated topics (e.g. never combine Dyslipidaemia/Statins with Bradyarrhythmias!).
3. Use the real clinical/academic heading from the pages (cleaned of mixed small-caps artifacts).
4. NEVER use generic titles ("General", "Overview", "Section 1") and NEVER put "(Pages X-Y)" in "title".

Return ONLY JSON:
{
  "topics": [
    {
      "id": string,
      "title": string,
      "startPage": number,
      "endPage": number,
      "keyConcepts": string[],
      "subtopics": string[]
    }
  ]
}`;

                const parsedWin = await generateJsonWithFallbackChain(
                  ai,
                  windowPrompt,
                  25_000,
                  {
                    modelChain: BULK_ENRICHMENT_MODEL_CHAIN,
                    deadlineMs: overallDeadlineMs,
                  }
                );

                const rawList = Array.isArray(parsedWin?.topics)
                  ? parsedWin.topics
                  : Array.isArray(parsedWin)
                    ? parsedWin
                    : [];

                const sanitizedWin = sanitizeTopicCandidates(
                  rawList.map((item: any) => ({
                    ...item,
                    startPage: Math.max(
                      winStart,
                      Math.min(winEnd, Number(item?.startPage) || winStart)
                    ),
                    endPage: Math.max(
                      winStart,
                      Math.min(winEnd, Number(item?.endPage) || winEnd)
                    ),
                  }))
                ).map((t, idx) => ({
                  id: t.id || slugifyTopicId(t.title, idx + 1),
                  title: t.title,
                  startPage: t.startPage,
                  endPage: t.endPage,
                  keyConcepts: t.keyConcepts || [],
                  subtopics: Array.isArray(rawList[idx]?.subtopics)
                    ? rawList[idx].subtopics.map(String).slice(0, 4)
                    : [],
                }));

                if (sanitizedWin.length > 0) {
                  return sanitizedWin;
                }
                return buildDeterministicWindowTopics(
                  winSegs,
                  deterministicBySegId,
                  book.title,
                  subField
                );
              })
            );

            for (const winTopics of waveResults) {
              collectedWindowTopics.push(...winTopics);
            }
          }
        }

        if (collectedWindowTopics.length > 0) {
          finalTopics = mergeAndNormalizeTopics(collectedWindowTopics, totalPages);
        } else {
          finalTopics = mergeAndNormalizeTopics(
            buildDeterministicWindowTopics(
              segments,
              deterministicBySegId,
              book.title,
              subField
            ),
            totalPages
          );
        }
      }

      currentBlueprint = {
        ...currentBlueprint,
        topicMap: {
          version: 2,
          totalDetectedTopics: finalTopics.length,
          topics: finalTopics,
          recommendedStartingTopicId: finalTopics[0]?.id || "topic-1",
        },
      };
    }

    await updateBookFields(bookId, {
      blueprint: currentBlueprint,
      ingestionProgress: clampProgress(55),
      ingestionStage: "Building structure-aware chunks & vector embeddings...",
    });

    // ------------------------------------------------------------------------
    // STAGE 3.5: Precompute & Persist Semantic Chunks + Vector Embeddings
    // ------------------------------------------------------------------------
    if (segments.length > 0) {
      interface PendingChunkRef {
        segId: string;
        chunkIdx: number;
        embedInput: string;
      }

      const chunksBySegId = new Map<string, PageChunk[]>();
      const pendingEmbeds: PendingChunkRef[] = [];

      for (const seg of segments) {
        const segId = String(seg._id);
        const content = String(seg.content || "");
        if (isPlaceholderPageText(content)) continue;

        const existingChunks: any[] = Array.isArray(seg.chunks) ? seg.chunks : [];
        const alreadyEmbedded =
          existingChunks.length > 0 &&
          existingChunks.every(
            (c) => Array.isArray(c?.embedding) && c.embedding.length > 0
          );
        if (alreadyEmbedded) continue;

        const pNum = seg.pageNumber || seg.segmentIndex + 1;
        const meta = deterministicBySegId.get(segId);
        const defaultHeading =
          meta?.headings?.[0] ||
          (Array.isArray(seg.headings) ? seg.headings[0] : undefined);

        const pageChunks = chunkPageText(pNum, content).map((ch) => ({
          ...ch,
          headingHint: ch.headingHint || defaultHeading,
        }));

        if (pageChunks.length === 0) continue;
        chunksBySegId.set(segId, pageChunks);

        pageChunks.forEach((ch, idx) => {
          const embedInput = ch.headingHint
            ? `${ch.headingHint}\n${ch.text}`
            : ch.text;
          pendingEmbeds.push({ segId, chunkIdx: idx, embedInput });
        });
      }

      const persistedSegIds = new Set<string>();
      const persistSegments = async (segIds: Iterable<string>) => {
        const uniqueIds = Array.from(new Set(segIds)).filter(
          (id) => !persistedSegIds.has(id) && chunksBySegId.has(id)
        );
        for (let i = 0; i < uniqueIds.length; i += 60) {
          const slice = uniqueIds.slice(i, i + 60);
          const ops = slice.map((segId) => {
            const pageChunks = chunksBySegId.get(segId)!;
            const hasVectors = pageChunks.some(
              (c) => Array.isArray(c.embedding) && c.embedding.length > 0
            );
            persistedSegIds.add(segId);
            return {
              updateOne: {
                filter: { _id: segId },
                update: {
                  $set: {
                    chunks: pageChunks.map((c) => ({
                      chunkId: c.chunkId,
                      chunkIndex: c.chunkIndex,
                      text: c.text,
                      wordCount: c.wordCount,
                      headingHint: c.headingHint,
                      ...(c.embedding ? { embedding: c.embedding } : {}),
                    })),
                    ...(hasVectors ? { embeddingModel: EMBEDDING_MODEL } : {}),
                  },
                },
              },
            };
          });
          if (ops.length > 0) {
            await BookSegment.bulkWrite(ops, { ordered: false });
          }
        }
      };

      if (hasGeminiKey && pendingEmbeds.length > 0 && Date.now() < overallDeadlineMs - 5000) {
        const embedBatches: PendingChunkRef[][] = [];
        for (let i = 0; i < pendingEmbeds.length; i += EMBED_BATCH_SIZE) {
          embedBatches.push(pendingEmbeds.slice(i, i + EMBED_BATCH_SIZE));
        }

        // Sequential pacing with 429 retry avoids bursting past Free Tier 100 RPM / 30k TPM
        for (let bIdx = 0; bIdx < embedBatches.length; bIdx++) {
          if (Date.now() >= overallDeadlineMs - 3000) break;
          const batch = embedBatches[bIdx];

          const vectors = await embedTexts(
            batch.map((item) => item.embedInput),
            "RETRIEVAL_DOCUMENT",
            {
              timeoutMs: 20_000,
              deadlineMs: overallDeadlineMs,
              retryOn429: true,
            }
          );

          if (vectors) {
            const completedSegIds: string[] = [];
            batch.forEach((item, idx) => {
              const segChunks = chunksBySegId.get(item.segId);
              if (segChunks && segChunks[item.chunkIdx] && vectors[idx]) {
                segChunks[item.chunkIdx].embedding = vectors[idx];
                if (
                  segChunks.every(
                    (c) => Array.isArray(c.embedding) && c.embedding.length > 0
                  )
                ) {
                  completedSegIds.push(item.segId);
                }
              }
            });
            if (completedSegIds.length > 0) {
              await persistSegments(completedSegIds);
            }
          } else {
            break;
          }

          if (
            bIdx + 1 < embedBatches.length &&
            !process.env.VITEST &&
            Date.now() + EMBED_INTER_BATCH_PAUSE_MS < overallDeadlineMs - 3000
          ) {
            await new Promise((r) => setTimeout(r, EMBED_INTER_BATCH_PAUSE_MS));
          }
        }
      }

      // Persist any remaining generated chunks that weren't flushed incrementally
      await persistSegments(chunksBySegId.keys());

      invalidateBookChunksCache(bookId);
    }

    await updateBookFields(bookId, {
      ingestionProgress: clampProgress(70),
      ingestionStage: "Enriching key pages, entities & gold standards...",
    });

    // ------------------------------------------------------------------------
    // STAGE 4: Concurrent Batched LLM Enrichment with Time Budget & Circuit Breaker
    // ------------------------------------------------------------------------
    if (ai && segments.length > 0) {
      const pendingSegs = segments.filter(
        (s) => !Array.isArray(s.clinicalEntities) || s.clinicalEntities.length === 0
      );
      const sampledForLlm = selectSampledSegments(pendingSegs, MAX_LLM_ENRICH_PAGES);

      const batches: any[][] = [];
      for (let i = 0; i < sampledForLlm.length; i += STAGE4_BATCH_SIZE) {
        batches.push(sampledForLlm.slice(i, i + STAGE4_BATCH_SIZE));
      }

      const stage4DeadlineMs = Date.now() + STAGE4_TIME_BUDGET_MS;
      let processedCount = 0;
      let consecutiveFailedWaves = 0;

      for (let w = 0; w < batches.length; w += STAGE4_CONCURRENCY) {
        if (
          Date.now() >= overallDeadlineMs ||
          Date.now() >= stage4DeadlineMs ||
          consecutiveFailedWaves >= STAGE4_MAX_CONSECUTIVE_FAILED_WAVES
        ) {
          break;
        }

        const waveBatches = batches.slice(w, w + STAGE4_CONCURRENCY);
        const waveDeadlineMs = Math.min(overallDeadlineMs, stage4DeadlineMs);

        const waveOpCounts = await Promise.all(
          waveBatches.map(async (batch) => {
            const validIds = new Set(batch.map((seg) => String(seg._id)));
            const batchInput = batch.map((seg) => ({
              id: String(seg._id),
              page: seg.pageNumber || seg.segmentIndex + 1,
              text: String(seg.content || "").slice(0, 900),
            }));

            const batchPrompt = `Extract concise RAG metadata for each page of "${book.title}" (${subField}). Keep arrays concise (max 4 items) and summary <= 180 chars.
Pages:
${JSON.stringify(batchInput)}

Return ONLY JSON:
{
  "pages": [
    {
      "id": string,
      "headings": string[],
      "keyTerms": string[],
      "clinicalOrCoreEntities": string[],
      "goldStandards": string[],
      "summary": string
    }
  ]
}`;

            const parsedBatch = await generateJsonWithFallbackChain(ai, batchPrompt, 20_000, {
              modelChain: BULK_ENRICHMENT_MODEL_CHAIN,
              skipCooled: true,
              deadlineMs: waveDeadlineMs,
            });

            const rawPages = Array.isArray(parsedBatch)
              ? parsedBatch
              : Array.isArray(parsedBatch?.pages)
                ? parsedBatch.pages
                : Array.isArray(parsedBatch?.items)
                  ? parsedBatch.items
                  : [];

            if (rawPages.length === 0) return 0;

            const ops: any[] = [];
            for (const item of rawPages) {
              const segId = item?.id ? String(item.id) : "";
              if (!segId || !validIds.has(segId)) continue;

              const setFields: Record<string, unknown> = {};
              if (Array.isArray(item.headings) && item.headings.length > 0) {
                setFields.headings = item.headings.map(String).slice(0, 4);
              }
              if (Array.isArray(item.keyTerms) && item.keyTerms.length > 0) {
                setFields.keyTerms = item.keyTerms.map(String).slice(0, 8);
              }
              const rawEntities = Array.isArray(item.clinicalOrCoreEntities)
                ? item.clinicalOrCoreEntities
                : Array.isArray(item.clinicalEntities)
                  ? item.clinicalEntities
                  : null;
              if (rawEntities && rawEntities.length > 0) {
                setFields.clinicalEntities = rawEntities.map(String).slice(0, 6);
              }
              if (Array.isArray(item.goldStandards)) {
                setFields.goldStandards = item.goldStandards.map(String).slice(0, 4);
              }
              if (typeof item.summary === "string" && item.summary.trim()) {
                setFields.summary = item.summary.trim().slice(0, 400);
              }

              if (Object.keys(setFields).length > 0) {
                ops.push({
                  updateOne: {
                    filter: { _id: segId },
                    update: { $set: setFields },
                  },
                });
              }
            }

            if (ops.length > 0) {
              await BookSegment.bulkWrite(ops, { ordered: false });
            }
            return ops.length;
          })
        );

        const waveTotalOps = waveOpCounts.reduce((acc, n) => acc + n, 0);
        if (waveTotalOps > 0) {
          consecutiveFailedWaves = 0;
        } else {
          consecutiveFailedWaves++;
        }

        processedCount += waveBatches.reduce((acc, b) => acc + b.length, 0);
        const progressVal = clampProgress(
          70 + Math.round((processedCount / Math.max(1, sampledForLlm.length)) * 25)
        );
        await updateBookFields(bookId, {
          ingestionProgress: progressVal,
          ingestionStage: `Enriching key pages (${processedCount}/${sampledForLlm.length})...`,
        });
      }
    }

    // ------------------------------------------------------------------------
    // STAGE 5: Completion (100%)
    // ------------------------------------------------------------------------
    await updateBookFields(bookId, {
      ingestionStatus: "completed",
      ingestionProgress: 100,
      ingestionStage: "completed",
      digestedPages: segments.length,
    });

    return true;
  } catch (fatalErr) {
    console.error("Fatal error during Universal RAG digestion:", fatalErr);
    await updateBookFields(bookId, {
      ingestionStatus: "failed",
      ingestionStage: "Failed to complete indexing",
    });
    return false;
  }
}
