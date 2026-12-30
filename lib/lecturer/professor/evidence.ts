import type {
  LectureScope,
  LectureSectionSpec,
  ProfessorEvidenceAnchor,
  TeachingCue,
} from "@/types/lecturer";

export interface ScopedEvidencePage {
  physicalPageIndex: number;
  displayedPageLabel?: string;
  printedPage?: string;
  text: string;
}

export interface ResolvedEvidenceResult {
  status: "verified" | "ambiguous" | "unverified";
  allowAutoJump: boolean;
  allowHighlight: boolean;
  anchor: ProfessorEvidenceAnchor | null;
  candidatePages: number[];
  reason?: string;
}

interface IndexedCharMap {
  normalized: string;
  toOriginal: number[];
}

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;

function normalizeChar(ch: string): string {
  if (ch === "أ" || ch === "إ" || ch === "آ") return "ا";
  if (ch === "ى") return "ي";
  return ch.toLowerCase();
}

function buildNormalizedWithOffsets(raw: string): IndexedCharMap {
  const nfkc = raw.normalize("NFKC");
  const out: string[] = [];
  const toOriginal: number[] = [];
  let prevWasSpace = true;

  for (let i = 0; i < nfkc.length; i++) {
    const ch = nfkc[i];
    if (ARABIC_DIACRITICS_RE.test(ch)) {
      ARABIC_DIACRITICS_RE.lastIndex = 0;
      continue;
    }
    if (/\s/.test(ch)) {
      if (!prevWasSpace) {
        out.push(" ");
        toOriginal.push(i);
        prevWasSpace = true;
      }
      continue;
    }
    out.push(normalizeChar(ch));
    toOriginal.push(i);
    prevWasSpace = false;
  }

  while (out.length > 0 && out[out.length - 1] === " ") {
    out.pop();
    toOriginal.pop();
  }

  return { normalized: out.join(""), toOriginal };
}

export function normalizeEvidenceText(text: string): string {
  return buildNormalizedWithOffsets(text).normalized;
}

interface MatchCandidate {
  page: ScopedEvidencePage;
  charOffset: number;
  endOffset: number;
  normStart: number;
  normEnd: number;
  contextScore: number;
}

function computeContextScore(
  pageNorm: string,
  normStart: number,
  normEnd: number,
  contextBefore?: string,
  contextAfter?: string
): number {
  let score = 0;
  const beforeNorm = contextBefore ? normalizeEvidenceText(contextBefore) : "";
  const afterNorm = contextAfter ? normalizeEvidenceText(contextAfter) : "";

  if (beforeNorm.length >= 3) {
    const windowBefore = pageNorm.slice(Math.max(0, normStart - beforeNorm.length - 32), normStart);
    if (windowBefore.includes(beforeNorm)) score += 2;
  }
  if (afterNorm.length >= 3) {
    const windowAfter = pageNorm.slice(normEnd, Math.min(pageNorm.length, normEnd + afterNorm.length + 32));
    if (windowAfter.includes(afterNorm)) score += 2;
  }
  return score;
}

function makeAnchorId(physicalPageIndex: number, charOffset: number, normQuote: string): string {
  let hash = 2166136261;
  const input = `${physicalPageIndex}:${charOffset}:${normQuote}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `ev-p${physicalPageIndex}-${(hash >>> 0).toString(16)}`;
}

export function resolveEvidenceInScopedPages(params: {
  quote: string;
  contextBefore?: string;
  contextAfter?: string;
  preferredPage?: number;
  bookId?: string;
  scope: Pick<LectureScope, "startPage" | "endPage">;
  pages: ScopedEvidencePage[];
}): ResolvedEvidenceResult {
  const { quote, contextBefore, contextAfter, preferredPage, bookId, scope, pages } = params;
  const normQuote = normalizeEvidenceText(quote || "");

  if (normQuote.length < 4) {
    return {
      status: "unverified",
      allowAutoJump: false,
      allowHighlight: false,
      anchor: null,
      candidatePages: [],
      reason: "quote_too_short",
    };
  }

  const startPage = Math.min(scope.startPage, scope.endPage);
  const endPage = Math.max(scope.startPage, scope.endPage);

  if (typeof preferredPage === "number" && (preferredPage < startPage || preferredPage > endPage)) {
    return {
      status: "unverified",
      allowAutoJump: false,
      allowHighlight: false,
      anchor: null,
      candidatePages: [],
      reason: "out_of_scope_citation",
    };
  }

  const inScopePages = pages.filter(
    (p) => p.physicalPageIndex >= startPage && p.physicalPageIndex <= endPage
  );
  const extractablePages = inScopePages.filter((p) => normalizeEvidenceText(p.text || "").length > 0);
  if (extractablePages.length === 0) {
    return {
      status: "unverified",
      allowAutoJump: false,
      allowHighlight: false,
      anchor: null,
      candidatePages: [],
      reason: "no_extractable_text",
    };
  }

  const matches: MatchCandidate[] = [];
  for (const page of extractablePages) {
    const rawNfkc = (page.text || "").normalize("NFKC");
    const indexed = buildNormalizedWithOffsets(rawNfkc);
    if (!indexed.normalized) continue;

    let searchFrom = 0;
    while (searchFrom <= indexed.normalized.length - normQuote.length) {
      const found = indexed.normalized.indexOf(normQuote, searchFrom);
      if (found === -1) break;
      const normEnd = found + normQuote.length;
      const charOffset = indexed.toOriginal[found] ?? 0;
      const endOffset = (indexed.toOriginal[normEnd - 1] ?? charOffset) + 1;
      const contextScore = computeContextScore(
        indexed.normalized,
        found,
        normEnd,
        contextBefore,
        contextAfter
      );
      matches.push({
        page,
        charOffset,
        endOffset,
        normStart: found,
        normEnd,
        contextScore,
      });
      searchFrom = found + Math.max(1, normQuote.length);
    }
  }

  if (matches.length === 0) {
    return {
      status: "unverified",
      allowAutoJump: false,
      allowHighlight: false,
      anchor: null,
      candidatePages: [],
      reason: "no_match",
    };
  }

  const candidatePages = Array.from(new Set(matches.map((m) => m.page.physicalPageIndex))).sort(
    (a, b) => a - b
  );

  let chosen: MatchCandidate | null = null;
  if (matches.length === 1) {
    chosen = matches[0];
  } else {
    const hasContext =
      Boolean(contextBefore && normalizeEvidenceText(contextBefore).length >= 3) ||
      Boolean(contextAfter && normalizeEvidenceText(contextAfter).length >= 3);

    if (hasContext) {
      const maxScore = Math.max(...matches.map((m) => m.contextScore));
      if (maxScore > 0) {
        const best = matches.filter((m) => m.contextScore === maxScore);
        if (best.length === 1) {
          chosen = best[0];
        } else if (typeof preferredPage === "number") {
          const onPreferred = best.filter((m) => m.page.physicalPageIndex === preferredPage);
          if (onPreferred.length === 1) chosen = onPreferred[0];
        }
      }
    }
  }

  if (!chosen) {
    return {
      status: "ambiguous",
      allowAutoJump: false,
      allowHighlight: false,
      anchor: {
        id: makeAnchorId(candidatePages[0], 0, normQuote),
        bookId,
        physicalPageIndex: candidatePages[0],
        quote: quote.trim(),
        normalizedQuote: normQuote,
        contextBefore,
        contextAfter,
        status: "ambiguous",
      },
      candidatePages,
      reason: "multiple_matches_without_disambiguating_context",
    };
  }

  const rawText = chosen.page.text.normalize("NFKC");
  const matchedSlice = rawText.slice(chosen.charOffset, chosen.endOffset).trim() || quote.trim();

  return {
    status: "verified",
    allowAutoJump: true,
    allowHighlight: true,
    anchor: {
      id: makeAnchorId(chosen.page.physicalPageIndex, chosen.charOffset, normQuote),
      bookId,
      physicalPageIndex: chosen.page.physicalPageIndex,
      displayedPageLabel: chosen.page.displayedPageLabel,
      printedPage: chosen.page.printedPage,
      quote: matchedSlice,
      normalizedQuote: normQuote,
      contextBefore,
      contextAfter,
      charOffset: chosen.charOffset,
      status: "verified",
    },
    candidatePages,
  };
}

export function resolveCueEvidenceAnchors(
  cue: TeachingCue | null | undefined,
  section: LectureSectionSpec | undefined,
  scopedPages: ScopedEvidencePage[],
  scope: Pick<LectureScope, "startPage" | "endPage">
): ResolvedEvidenceResult[] {
  if (!cue) return [];
  const results: ResolvedEvidenceResult[] = [];
  const existingById = new Map<string, ProfessorEvidenceAnchor>();
  for (const anchor of section?.professorEvidence || []) {
    existingById.set(anchor.id, anchor);
  }

  const seenIds = new Set<string>();
  const evidenceIds = cue.evidenceIds || [];
  for (const id of evidenceIds) {
    const pre = existingById.get(id);
    if (!pre) continue;
    const res = resolveEvidenceInScopedPages({
      quote: pre.quote,
      contextBefore: pre.contextBefore,
      contextAfter: pre.contextAfter,
      preferredPage: pre.physicalPageIndex,
      bookId: pre.bookId,
      scope,
      pages: scopedPages,
    });
    if (res.anchor) {
      res.anchor = {
        ...pre,
        ...res.anchor,
        id: pre.id,
        displayedPageLabel: pre.displayedPageLabel ?? res.anchor.displayedPageLabel,
        printedPage: pre.printedPage ?? res.anchor.printedPage,
        figureRectPct: pre.figureRectPct ?? res.anchor.figureRectPct,
      };
    }
    if (!seenIds.has(id)) {
      seenIds.add(id);
      results.push(res);
    }
  }

  if (results.length === 0 && cue.pdfQuote && cue.pdfQuote.trim()) {
    const quoteRes = resolveEvidenceInScopedPages({
      quote: cue.pdfQuote,
      scope,
      pages: scopedPages,
    });
    results.push(quoteRes);
  }

  return results;
}

export interface PdfNavigationIntent {
  action: "none" | "navigate" | "offer_return";
  targetPage: number | null;
  anchorPage?: number | null;
  quote: string | null;
  displayedPageLabel?: string;
  printedPage?: string;
  evidenceStatus: "verified" | "ambiguous" | "unverified" | "none";
  candidatePages: number[];
  reason?: string;
}

export function detectUserManualPdfMove(params: {
  currentPdfPage: number;
  lastAutoSyncedPage: number | null;
  prevObservedPdfPage: number | null;
}): boolean {
  const { currentPdfPage, lastAutoSyncedPage, prevObservedPdfPage } = params;
  return (
    prevObservedPdfPage !== null &&
    currentPdfPage !== prevObservedPdfPage &&
    currentPdfPage !== lastAutoSyncedPage
  );
}

export function planProfessorPdfSync(params: {
  resolvedEvidence: ResolvedEvidenceResult[];
  fallbackSectionAnchor?: number;
  scope: Pick<LectureScope, "startPage" | "endPage"> | null;
  syncPdfPages: boolean;
  currentPdfPage: number;
  lastAutoSyncedPage: number | null;
  pdfOwnedByUser: boolean;
}): PdfNavigationIntent {
  const {
    resolvedEvidence,
    fallbackSectionAnchor,
    scope,
    syncPdfPages,
    currentPdfPage,
    lastAutoSyncedPage,
    pdfOwnedByUser,
  } = params;

  const inScopeAnchor =
    typeof fallbackSectionAnchor === "number" &&
    scope !== null &&
    fallbackSectionAnchor >= Math.min(scope.startPage, scope.endPage) &&
    fallbackSectionAnchor <= Math.max(scope.startPage, scope.endPage)
      ? fallbackSectionAnchor
      : null;

  // 1. Resolve cue evidence BEFORE ever considering fallbackSectionAnchor
  if (resolvedEvidence.length > 0) {
    const primary = resolvedEvidence.find(
      (r) => r.status === "verified" && r.allowAutoJump && r.anchor
    );
    if (primary && primary.anchor) {
      const targetPage = primary.anchor.physicalPageIndex;
      const base: Omit<PdfNavigationIntent, "action" | "reason"> = {
        targetPage,
        anchorPage: inScopeAnchor,
        quote: primary.anchor.quote,
        displayedPageLabel: primary.anchor.displayedPageLabel,
        printedPage: primary.anchor.printedPage,
        evidenceStatus: "verified",
        candidatePages: primary.candidatePages,
      };
      if (!syncPdfPages) {
        return { ...base, action: "none", reason: "sync_disabled" };
      }
      if (pdfOwnedByUser && currentPdfPage !== targetPage) {
        return { ...base, action: "offer_return", reason: "user_manual_scroll" };
      }
      if (lastAutoSyncedPage === targetPage && currentPdfPage === targetPage) {
        return { ...base, action: "none", reason: "already_on_verified_page" };
      }
      return { ...base, action: "navigate" };
    }

    // 2. Ambiguous or unverified cue citation: NEVER auto-jump and NEVER fall back to section anchor
    const first = resolvedEvidence[0];
    return {
      action: "none",
      targetPage: null,
      anchorPage: inScopeAnchor,
      quote: null,
      evidenceStatus: first.status,
      candidatePages: first.candidatePages,
      reason: first.reason,
    };
  }

  // 3. No explicit cue citation: only gentle in-scope section anchor navigation, zero fabricated highlights
  if (
    syncPdfPages &&
    !pdfOwnedByUser &&
    typeof fallbackSectionAnchor === "number" &&
    scope !== null
  ) {
    const startPage = Math.min(scope.startPage, scope.endPage);
    const endPage = Math.max(scope.startPage, scope.endPage);
    const inScope =
      fallbackSectionAnchor >= startPage && fallbackSectionAnchor <= endPage;
    if (
      inScope &&
      lastAutoSyncedPage !== fallbackSectionAnchor &&
      currentPdfPage !== fallbackSectionAnchor
    ) {
      return {
        action: "navigate",
        targetPage: fallbackSectionAnchor,
        anchorPage: inScopeAnchor,
        quote: null,
        evidenceStatus: "none",
        candidatePages: [fallbackSectionAnchor],
        reason: "section_anchor_fallback",
      };
    }
    return {
      action: "none",
      targetPage: inScope ? fallbackSectionAnchor : null,
      anchorPage: inScopeAnchor,
      quote: null,
      evidenceStatus: "none",
      candidatePages: inScope ? [fallbackSectionAnchor] : [],
      reason: inScope ? "already_on_section_anchor" : "out_of_scope_anchor",
    };
  }

  return {
    action: "none",
    targetPage: null,
    anchorPage: inScopeAnchor,
    quote: null,
    evidenceStatus: "none",
    candidatePages: [],
    reason: !syncPdfPages ? "sync_disabled" : pdfOwnedByUser ? "user_manual_scroll" : "no_anchor",
  };
}
