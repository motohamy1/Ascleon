import type { StudyScope } from "@/components/reader/StudyScopeBar";

export interface TopicCandidate {
  id?: string;
  title: string;
  startPage: number;
  endPage: number;
  keyConcepts?: string[];
}

export type TopicResolutionResult =
  | { status: "resolved"; topic: TopicCandidate }
  | { status: "ambiguous"; candidates: TopicCandidate[] }
  | { status: "page_only"; detectedHeading?: string };

const GENERIC_TOPIC_TITLES = new Set([
  "",
  "general",
  "general academic",
  "general study",
  "active document",
  "overview",
  "introduction",
  "untitled",
  "summary",
]);

const GENERIC_SUBHEADINGS = new Set([
  "OVERVIEW",
  "INTRODUCTION",
  "CLASSIFICATION",
  "DEFINITION",
  "ETIOLOGY",
  "AETIOLOGY",
  "PATHOPHYSIOLOGY",
  "CLINICAL FEATURES",
  "SYMPTOMS",
  "SIGNS",
  "DIAGNOSIS",
  "INVESTIGATIONS",
  "MANAGEMENT",
  "TREATMENT",
  "COMPLICATIONS",
  "PROGNOSIS",
  "SUMMARY",
  "KEY POINTS",
  "REFERENCES",
]);

const SYNTHETIC_FALLBACK_RE =
  /^(section|part|chunk|segment)\s+\d+(\s*\(pages?\s*\d+\s*[-–]\s*\d+\))?(\s*\(part\s+\d+\))?$/i;

const TRAILING_PAGES_PAREN_RE = /\s*\(pages?\s*\d+\s*[-–]\s*\d+\)\s*$/i;

export function isSyntheticFallbackTopicTitle(title?: string | null): boolean {
  const trimmed = (title || "").trim();
  if (!trimmed) return false;
  return SYNTHETIC_FALLBACK_RE.test(trimmed);
}

export function isGenericTopicTitle(title?: string | null): boolean {
  const trimmed = (title || "").trim();
  const low = trimmed.toLowerCase();
  if (GENERIC_TOPIC_TITLES.has(low)) return true;
  return isSyntheticFallbackTopicTitle(trimmed);
}

const SMALL_CAPS_MINOR_WORDS = new Set([
  "and", "or", "of", "in", "the", "for", "with", "to", "on", "at", "by", "from", "vs",
]);

/**
 * Normalizes mixed-case small-caps PDF/OCR artifacts (e.g. "BradyarrhythMias",
 * "sinus BradyCardia") while preserving true uppercase acronyms ("AV", "SVT", "ECG").
 */
export function normalizeSmallCapsHeading(raw: string): string {
  const cleaned = (raw || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";

  const tokens = cleaned.split(" ");
  const hasAnomalousMixedCaps = tokens.some(
    (w) => /[a-z][A-Z]/.test(w) || (/[A-Z]/.test(w) && /[a-z]/.test(w) && !/^[A-Z][a-z]+$/.test(w))
  );
  const allLower = cleaned === cleaned.toLowerCase() && /[a-z]/.test(cleaned);

  if (!hasAnomalousMixedCaps && !allLower) {
    return cleaned;
  }

  return tokens
    .map((word, idx) => {
      // Preserve short all-caps acronyms (AV, SVT, ECG, MRCP, SSS, WPW, etc.)
      if (/^[A-Z0-9]{2,6}$/.test(word)) return word;
      // Preserve parenthesized acronyms like (SSS) or (PSVT)
      if (/^\([A-Z0-9]{2,8}\)$/.test(word)) return word;

      const lower = word.toLowerCase();
      if (idx > 0 && SMALL_CAPS_MINOR_WORDS.has(lower)) {
        return lower;
      }
      return lower.replace(/^([^a-z\u0600-\u06FF]*)([a-z])/i, (_, p, c) => `${p}${c.toUpperCase()}`);
    })
    .join(" ");
}

/**
 * Extracts leading topic headings from flat single-line PDF text (e.g. legacy PDFs
 * whose text items were joined with spaces and lack newlines).
 */
export function extractFlatLeadingHeadings(pageText: string): string[] {
  if (!pageText || !pageText.trim()) return [];
  let slice = pageText.trim().replace(/^\d{1,4}\s+/, "");
  slice = slice.slice(0, 260);

  // Stop before bullets or standard clinical subheading cues
  const cueMatch = slice.match(
    /(?:[•▪❖җÂ]|(?:^|\s)(?:overview|introduction|definition\s+and\s+overview|definition|aetiology|etiology|pathophysiology|clinical\s+features|management|treatment|diagnosis|investigations|causes|types|figure\s+\d+)\b)/i
  );
  if (cueMatch && typeof cueMatch.index === "number" && cueMatch.index > 3) {
    slice = slice.slice(0, cueMatch.index).trim();
  }

  // Split by multi-space column/block gaps
  const parts = slice
    .split(/\s{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const headings: string[] = [];
  const seen = new Set<string>();

  for (const part of parts) {
    if (headings.length >= 3) break;
    if (part.length < 3 || part.length > 72) continue;
    if (/^(page\s*\d+|\d+\s*\/\s*\d+|\d+)$/i.test(part)) continue;
    if (/[.?!:;]$/.test(part)) break;
    // Stop if part looks like a prose sentence rather than a heading
    if (/^(these|this|the|in|a|an|it|when|patients|there|cardiac|for)\s+/i.test(part) && part.split(/\s+/).length > 5) {
      break;
    }
    const normalized = normalizeSmallCapsHeading(part);
    const upper = normalized.toUpperCase();
    if (GENERIC_SUBHEADINGS.has(upper) || isGenericTopicTitle(normalized)) continue;
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      headings.push(normalized);
    }
  }

  return headings;
}

export function sanitizeStudyScope(
  scope: StudyScope | undefined | null,
  activePage: number
): StudyScope {
  const safeActive = Math.max(1, Number(activePage) || 1);
  if (!scope) {
    return { type: "page", startPage: safeActive, endPage: safeActive };
  }

  const rawStart = Number(scope.startPage) || safeActive;
  const rawEnd = Number(scope.endPage) || rawStart;
  const startPage = Math.max(1, Math.min(rawStart, rawEnd));
  const endPage = Math.max(1, Math.max(rawStart, rawEnd));

  if (scope.type === "topic" && isGenericTopicTitle(scope.topicTitle)) {
    return { type: "page", startPage: safeActive, endPage: safeActive };
  }

  if (scope.type === "page") {
    return { ...scope, type: "page", startPage: safeActive, endPage: safeActive };
  }

  return {
    ...scope,
    startPage,
    endPage,
    topicTitle: isGenericTopicTitle(scope.topicTitle) ? undefined : scope.topicTitle?.trim(),
  };
}

const MAX_COHESIVE_TOPIC_SPAN = 12;

export function sanitizeTopicCandidates(
  topics: unknown,
  maxSpan: number = MAX_COHESIVE_TOPIC_SPAN
): TopicCandidate[] {
  if (!Array.isArray(topics)) return [];
  const effectiveMaxSpan = Math.max(
    1,
    Math.floor(Number.isFinite(maxSpan) ? maxSpan : MAX_COHESIVE_TOPIC_SPAN)
  );
  const seen = new Set<string>();
  const valid: TopicCandidate[] = [];

  for (const item of topics) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const rawTitle = typeof raw.title === "string" ? raw.title.trim() : "";
    const title = rawTitle.replace(TRAILING_PAGES_PAREN_RE, "").trim();
    if (isGenericTopicTitle(rawTitle) || isGenericTopicTitle(title)) continue;

    const p1 = Number(raw.startPage);
    const p2 = Number(raw.endPage);
    if (!Number.isFinite(p1) || !Number.isFinite(p2) || p1 <= 0 || p2 <= 0) continue;

    const startPage = Math.min(p1, p2);
    const endPage = Math.max(p1, p2);
    const baseKeyConcepts = Array.isArray(raw.keyConcepts)
      ? raw.keyConcepts.filter((k): k is string => typeof k === "string")
      : undefined;
    const span = endPage - startPage + 1;

    if (span <= effectiveMaxSpan) {
      const dedupeKey = `${title.toLowerCase()}|${startPage}|${endPage}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      valid.push({
        id: typeof raw.id === "string" ? raw.id : undefined,
        title,
        startPage,
        endPage,
        keyConcepts: baseKeyConcepts,
      });
    } else {
      // Subdivide oversized multi-chapter buckets into focused study windows
      const totalParts = Math.ceil(span / effectiveMaxSpan);
      for (let partIdx = 0; partIdx < totalParts; partIdx++) {
        const subStart = startPage + partIdx * effectiveMaxSpan;
        const subEnd = Math.min(endPage, subStart + effectiveMaxSpan - 1);
        const subTitle =
          totalParts > 1 ? `${title} (Part ${partIdx + 1})` : title;
        const dedupeKey = `${subTitle.toLowerCase()}|${subStart}|${subEnd}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        valid.push({
          id:
            typeof raw.id === "string"
              ? `${raw.id}-p${partIdx + 1}`
              : undefined,
          title: subTitle,
          startPage: subStart,
          endPage: subEnd,
          keyConcepts: baseKeyConcepts,
        });
      }
    }
  }

  return valid;
}

/**
 * Extracts the primary topic heading from the top of a page's raw text.
 * Skips page numbers and generic section subheadings like "OVERVIEW" or "MANAGEMENT".
 */
export function extractPrimaryPageHeading(pageText: string): string | undefined {
  if (!pageText || !pageText.trim()) return undefined;
  const trimmed = pageText.trim();

  if (trimmed.includes("\n")) {
    const lines = trimmed
      .slice(0, 700)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines.slice(0, 8)) {
      if (/^(page\s*\d+|\d+\s*\/\s*\d+|\d+)$/i.test(line)) continue;
      if (line.length < 3 || line.length > 72) continue;
      const upper = line.toUpperCase();
      if (GENERIC_SUBHEADINGS.has(upper) || isGenericTopicTitle(line)) continue;
      // Prefer lines without terminal sentence punctuation (headings/titles)
      if (!/[.?!:;]$/.test(line) && /^[A-Za-z0-9\u0600-\u06FF]/.test(line)) {
        return normalizeSmallCapsHeading(line);
      }
    }
  }

  const flatHeadings = extractFlatLeadingHeadings(trimmed);
  return flatHeadings[0];
}

/**
 * Resolves which topic is active on `activePage`, even when the student is in the
 * middle of a multi-page topic. Returns `ambiguous` with candidate choices if
 * multiple distinct topics overlap or conflict.
 */
export function resolveActivePageTopic(params: {
  activePage: number;
  activePageText?: string;
  topicMapTopics?: unknown;
  nearbySegments?: Array<{ pageNumber: number; headings?: string[]; content?: string }>;
  query?: string;
}): TopicResolutionResult {
  const { activePage, activePageText = "", topicMapTopics, nearbySegments = [], query = "" } = params;
  const candidatesFromMap = sanitizeTopicCandidates(topicMapTopics);

  // 1. Topics in topicMap whose range covers activePage
  const coveringTopics = candidatesFromMap.filter(
    (t) => t.startPage <= activePage && activePage <= t.endPage
  );

  // 2. Check if query explicitly names one or more topics in topicMap
  const qLower = query.toLowerCase();
  const isGenericSummaryPrompt =
    /\b(executive\s+(topic|page|range)\s+summary|summarize\s+this|explain\s+this\s+(topic|page))\b/i.test(
      query
    );

  if (!isGenericSummaryPrompt && query.trim().length > 3) {
    const queryMatches = candidatesFromMap.filter((t) => {
      const tLower = t.title.toLowerCase();
      if (qLower.includes(tLower)) return true;
      const words = tLower.split(/\s+/).filter((w) => w.length > 3);
      return words.length > 0 && words.every((w) => qLower.includes(w));
    });

    if (queryMatches.length === 1) {
      return { status: "resolved", topic: queryMatches[0] };
    }
    if (queryMatches.length > 1) {
      return { status: "ambiguous", candidates: queryMatches.slice(0, 4) };
    }
  }

  // 3. If coveringTopics has 1 clear match, verify against activePage heading if present
  const pageHeading = extractPrimaryPageHeading(activePageText);
  if (coveringTopics.length === 1) {
    return { status: "resolved", topic: coveringTopics[0] };
  }
  if (coveringTopics.length > 1) {
    // If pageHeading strongly matches exactly one covering topic, resolve it
    if (pageHeading) {
      const hLow = pageHeading.toLowerCase();
      const exactHeadingMatches = coveringTopics.filter(
        (t) => t.title.toLowerCase().includes(hLow) || hLow.includes(t.title.toLowerCase())
      );
      if (exactHeadingMatches.length === 1) {
        return { status: "resolved", topic: exactHeadingMatches[0] };
      }
    }
    return { status: "ambiguous", candidates: coveringTopics.slice(0, 4) };
  }

  // 4. Fallback: inspect nearbySegments (activePage and preceding pages) for headings
  const segmentTopics: TopicCandidate[] = [];
  const seenTitles = new Set<string>();
  const sortedNearby = [...nearbySegments].sort((a, b) => a.pageNumber - b.pageNumber);

  for (const seg of sortedNearby) {
    if (seg.pageNumber > activePage) continue;
    const headings = (seg.headings || []).filter(
      (h) => !isGenericTopicTitle(h) && !GENERIC_SUBHEADINGS.has(h.trim().toUpperCase())
    );
    for (const h of headings) {
      const key = h.trim().toLowerCase();
      if (!seenTitles.has(key)) {
        seenTitles.add(key);
        segmentTopics.push({
          title: h.trim(),
          startPage: seg.pageNumber,
          endPage: activePage,
        });
      }
    }
  }

  if (pageHeading && !seenTitles.has(pageHeading.toLowerCase())) {
    segmentTopics.unshift({
      title: pageHeading,
      startPage: activePage,
      endPage: activePage,
    });
  }

  if (segmentTopics.length === 1) {
    return { status: "resolved", topic: segmentTopics[0] };
  }
  if (segmentTopics.length > 1 && pageHeading) {
    const hLow = pageHeading.toLowerCase();
    const matched = segmentTopics.find((t) => t.title.toLowerCase() === hLow);
    if (matched) {
      return { status: "resolved", topic: matched };
    }
    return { status: "ambiguous", candidates: segmentTopics.slice(0, 4) };
  }

  return { status: "page_only", detectedHeading: pageHeading };
}
