import {
  isGenericTopicTitle,
  sanitizeTopicCandidates,
  type TopicCandidate,
} from "@/lib/ai/rag/topic-resolution";
import type { LectureScope } from "@/types/lecturer";

export const MAX_LECTURER_PAGE_SPAN = 25;
export const UNINDEXED_FALLBACK_SPAN = 12;

export function clampPageToScope(page: number, scope: Pick<LectureScope, "startPage" | "endPage">): number {
  const min = Math.min(scope.startPage, scope.endPage);
  const max = Math.max(scope.startPage, scope.endPage);
  const num = Number.isFinite(page) ? Math.round(page) : min;
  return Math.max(min, Math.min(max, num));
}

export function isPageWithinScope(page: number, scope: Pick<LectureScope, "startPage" | "endPage">): boolean {
  if (!Number.isFinite(page)) return false;
  const min = Math.min(scope.startPage, scope.endPage);
  const max = Math.max(scope.startPage, scope.endPage);
  return page >= min && page <= max;
}

export function computeAdaptiveBeatCount(pageSpan: number): number {
  const span = Math.max(1, Math.round(pageSpan || 1));
  if (span === 1) return 3;
  if (span <= 3) return 4;
  if (span <= 6) return 5;
  if (span <= 12) return 7;
  return Math.min(10, Math.ceil(span / 2) + 2);
}

export function buildLecturerTopicCandidates(params: {
  blueprint?: { topicMap?: { topics?: unknown }; chapterMap?: unknown } | null;
  segments?: Array<{ pageNumber: number; headings?: string[] }>;
  totalPages: number;
  maxSpan?: number;
}): TopicCandidate[] {
  const maxPage = Math.max(1, params.totalPages || 1);
  const maxSpan = Math.max(1, Math.min(MAX_LECTURER_PAGE_SPAN, params.maxSpan ?? MAX_LECTURER_PAGE_SPAN));

  const rawCandidates = [
    ...sanitizeTopicCandidates(params.blueprint?.topicMap?.topics, maxSpan),
    ...sanitizeTopicCandidates(params.blueprint?.chapterMap, maxSpan),
  ];

  const deduped: TopicCandidate[] = [];
  const seenKeys = new Set<string>();
  const seenRanges = new Set<string>();

  for (const c of rawCandidates) {
    const startPage = Math.max(1, Math.min(c.startPage, maxPage));
    const endPage = Math.max(startPage, Math.min(c.endPage, maxPage, startPage + maxSpan - 1));
    const cleanTitle = c.title.trim();
    if (!cleanTitle || isGenericTopicTitle(cleanTitle)) continue;

    const rangeKey = `${startPage}-${endPage}`;
    const titleKey = `${cleanTitle.toLowerCase()}|${rangeKey}`;
    if (seenKeys.has(titleKey) || seenRanges.has(rangeKey)) continue;

    seenKeys.add(titleKey);
    seenRanges.add(rangeKey);
    deduped.push({
      ...c,
      title: cleanTitle,
      startPage,
      endPage,
    });
  }

  if (deduped.length > 0) {
    return deduped.sort((a, b) => a.startPage - b.startPage || a.endPage - b.endPage);
  }

  const segs = Array.isArray(params.segments)
    ? [...params.segments].sort((a, b) => a.pageNumber - b.pageNumber)
    : [];
  const derived: TopicCandidate[] = [];

  for (const seg of segs) {
    const pageNum = Math.max(1, Math.min(maxPage, Number(seg.pageNumber) || 1));
    const heading = (seg.headings || [])
      .map((h) => String(h || "").trim())
      .find((h) => h.length >= 3 && !isGenericTopicTitle(h));
    if (!heading) continue;

    const last = derived[derived.length - 1];
    if (
      last &&
      last.title.toLowerCase() === heading.toLowerCase() &&
      pageNum - last.startPage < maxSpan
    ) {
      last.endPage = Math.max(last.endPage, pageNum);
    } else if (
      last &&
      pageNum <= last.endPage + 1 &&
      pageNum - last.startPage < 2
    ) {
      last.endPage = Math.max(last.endPage, pageNum);
    } else {
      derived.push({
        title: heading.slice(0, 120),
        startPage: pageNum,
        endPage: pageNum,
      });
    }
  }

  return derived;
}

export function pickBestTopicForPage(
  candidates: TopicCandidate[],
  currentPage: number
): TopicCandidate | undefined {
  const containing = candidates.filter(
    (c) => currentPage >= c.startPage && currentPage <= c.endPage
  );
  if (containing.length === 0) return undefined;
  return containing.sort((a, b) => {
    const spanA = a.endPage - a.startPage;
    const spanB = b.endPage - b.startPage;
    if (spanA !== spanB) return spanA - spanB;
    return b.startPage - a.startPage;
  })[0];
}

export function resolveLectureScope(params: {
  book:
    | {
        title?: string;
        totalPages?: number;
        blueprint?: { topicMap?: { topics?: unknown }; chapterMap?: unknown } | null;
      }
    | null
    | undefined;
  currentPage: number;
  totalPages: number;
  requestedScope?: LectureScope;
}): LectureScope {
  const { book, currentPage, totalPages, requestedScope } = params;
  const maxPage = Math.max(1, totalPages || book?.totalPages || 1);
  const safeCurrent = Math.max(1, Math.min(currentPage || 1, maxPage));

  if (requestedScope) {
    const startPage = Math.max(1, Math.min(requestedScope.startPage, maxPage));
    const rawEnd = Math.max(startPage, Math.min(requestedScope.endPage, maxPage));
    const endPage = Math.min(rawEnd, startPage + MAX_LECTURER_PAGE_SPAN - 1);
    return {
      type: requestedScope.type,
      topicTitle: requestedScope.topicTitle?.trim() || undefined,
      startPage,
      endPage,
    };
  }

  const blueprintTopics = book?.blueprint?.topicMap?.topics;
  const blueprintChapters = book?.blueprint?.chapterMap;
  const candidates = [
    ...sanitizeTopicCandidates(blueprintTopics, MAX_LECTURER_PAGE_SPAN),
    ...sanitizeTopicCandidates(blueprintChapters, MAX_LECTURER_PAGE_SPAN),
  ];

  const matching = pickBestTopicForPage(candidates, safeCurrent);
  if (matching) {
    return {
      type: "topic",
      topicTitle: matching.title,
      startPage: matching.startPage,
      endPage: Math.min(maxPage, matching.endPage),
    };
  }

  const endPage = Math.min(maxPage, safeCurrent + UNINDEXED_FALLBACK_SPAN - 1);
  return {
    type: "range",
    topicTitle: book?.title
      ? `${book.title} (pp. ${safeCurrent}-${endPage})`
      : `Pages ${safeCurrent}-${endPage}`,
    startPage: safeCurrent,
    endPage,
  };
}
