import type {
  LectureSectionSpec,
  ProfessorClaim,
  ProfessorClaimAlternative,
  ProfessorEvidenceAnchor,
  TeachingCue,
} from "@/types/lecturer";
import type { BoardOp } from "@/types/lesson-board";
import { composeProfessorBoard } from "./compose";
import { resolveEvidenceInScopedPages, type ScopedEvidencePage } from "./evidence";

export interface ClaimSurfaceCheckInput {
  surface: "spoken" | "board" | "bubble" | "quiz" | "recap";
  id: string;
  text: string;
  claimIds?: string[];
  options?: string[];
  correctIndex?: number;
  rationale?: string;
}

export type ClaimConflictCode =
  | "dropped_qualifier"
  | "dropped_exception"
  | "negation_polarity_flip"
  | "collapsed_alternatives"
  | "unsupported_claim_ref"
  | "unverified_evidence";

export interface ClaimConflict {
  claimId: string;
  surface: ClaimSurfaceCheckInput["surface"];
  surfaceId: string;
  code: ClaimConflictCode;
  detail: string;
}

export interface ClaimValidationReport {
  status: "verified" | "quarantined" | "unverified_legacy";
  conflicts: ClaimConflict[];
  quarantinedClaimIds: Set<string>;
  quarantinedSurfaceIds: Set<string>;
  requiresSpokenRegeneration: boolean;
}

const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "into",
  "only",
  "when",
  "where",
  "while",
  "must",
  "have",
  "has",
  "are",
  "was",
  "were",
  "will",
  "can",
  "may",
  "not",
  "but",
  "than",
  "then",
  "also",
  "very",
  "more",
  "less",
  "over",
  "under",
  "use",
  "used",
  "give",
  "start",
  "add",
  "treat",
  "patients",
  "patient",
  "cases",
  "case",
  "risk",
  "factor",
  "factors",
  "في",
  "من",
  "على",
  "إلى",
  "عن",
  "لو",
  "بس",
  "مع",
  "أو",
  "و",
]);

const NEGATION_PATTERN =
  /\b(?:do\s+not|don't|does\s+not|doesn't|never|avoid|contraindicated|not\s+indicated|not\s+recommended|without|hold|withhold|stop|no\s+longer)\b|(?:^|\s)(?:أوعى|لا\s+تعطي|لا\s+تبدأ|ممنوع|مش\s+|بدون\s+|تجنب)(?=\s|$)/i;

const CONDITIONAL_MARKER_PATTERN =
  /\b(?:if|unless|except|only\s+when|only\s+if|provided|suspected|confirmed|allergic|allergy|severe|high[-\s]?risk|low[-\s]?risk|prior|history)\b|(?:لو|إلا|بشرط|فقط|عند|في\s+حالة|لو\s+مشتبه)/i;

function normalizeForMatch(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

function extractSignificantTokens(raw: string): string[] {
  const norm = normalizeForMatch(raw);
  const matches = norm.match(/[\p{L}\p{N}]+(?:[+.\-/<>=≤≥][\p{L}\p{N}]+)*/gu) || [];
  return Array.from(
    new Set(
      matches
        .map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+]+$/gu, ""))
        .filter((t) => (t.length >= 3 || /[0-9+<>=≤≥]/.test(t)) && !STOPWORDS.has(t))
    )
  );
}

function hasQualifierPreserved(surfaceNorm: string, qualifier: string): boolean {
  const qNorm = normalizeForMatch(qualifier);
  if (!qNorm) return true;
  if (surfaceNorm.includes(qNorm)) return true;

  // Preserve numeric thresholds verbatim if present in the qualifier
  const thresholdMatches = qNorm.match(/(?:<=|>=|<|>|≤|≥)\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:%|mg\/dl|mg\/l|mmol\/l|meq\/l|mmhg)/g);
  if (thresholdMatches) {
    for (const thr of thresholdMatches) {
      const compactThr = thr.replace(/\s+/g, "");
      const compactSurface = surfaceNorm.replace(/\s+/g, "");
      if (!compactSurface.includes(compactThr)) return false;
    }
  }

  const tokens = extractSignificantTokens(qualifier).filter(
    (t) => !/^(if|unless|except|only|when|in|suspected|confirmed)$/.test(t)
  );
  if (tokens.length === 0) return surfaceNorm.includes(qNorm);

  let hitCount = 0;
  for (const tok of tokens) {
    if (surfaceNorm.includes(tok)) hitCount++;
  }
  const requiredHits = tokens.length <= 2 ? tokens.length : Math.ceil(tokens.length * 0.6);
  return hitCount >= requiredHits;
}

function hasExceptionPreserved(surfaceNorm: string, exception: string): boolean {
  const exNorm = normalizeForMatch(exception);
  if (!exNorm) return true;
  if (!/(?:\b(?:except|unless|but\s+not|excluding|other\s+than)\b|إلا|ما\s*عدا|باستثناء)/.test(surfaceNorm)) {
    return false;
  }
  return hasQualifierPreserved(surfaceNorm, exception);
}

function surfaceMentionsClaimSubject(surfaceNorm: string, claim: ProfessorClaim): boolean {
  const subjectTokens = extractSignificantTokens(claim.subject);
  if (subjectTokens.length === 0) return false;
  let hits = 0;
  for (const tok of subjectTokens) {
    if (surfaceNorm.includes(tok)) hits++;
  }
  const needed = subjectTokens.length === 1 ? 1 : Math.ceil(subjectTokens.length * 0.6);
  return hits >= needed;
}

function checkCollapsedAlternatives(
  surfaceText: string,
  surfaceNorm: string,
  claim: ProfessorClaim
): boolean {
  const alts = claim.alternatives || [];
  if (alts.length < 2) return false;

  const hasSlashList = /\p{L}{2,}\s*\/\s*\p{L}{2,}/u.test(surfaceText);
  if (!hasSlashList) return false;

  const mentionedOutcomes = alts.filter((alt) => {
    const outTokens = extractSignificantTokens(alt.outcome);
    return outTokens.length > 0 && outTokens.every((t) => surfaceNorm.includes(t));
  });
  if (mentionedOutcomes.length < 2) return false;

  const conditionsPreserved = alts.every((alt) => {
    const condTokens = extractSignificantTokens(alt.condition);
    if (condTokens.length === 0) return true;
    const matched = condTokens.filter((t) => surfaceNorm.includes(t)).length;
    return matched >= Math.ceil(condTokens.length * 0.6);
  });

  return !conditionsPreserved;
}

export function validateTeachingClaims(params: {
  claims: ProfessorClaim[];
  evidence: ProfessorEvidenceAnchor[];
  surfaces: ClaimSurfaceCheckInput[];
}): ClaimValidationReport {
  const { claims, evidence, surfaces } = params;
  if (claims.length === 0) {
    return {
      status: "unverified_legacy",
      conflicts: [],
      quarantinedClaimIds: new Set(),
      quarantinedSurfaceIds: new Set(),
      requiresSpokenRegeneration: false,
    };
  }

  const claimById = new Map(claims.map((c) => [c.id, c]));
  const evidenceById = new Map(evidence.map((e) => [e.id, e]));
  const conflicts: ClaimConflict[] = [];
  const quarantinedClaimIds = new Set<string>();
  const quarantinedSurfaceIds = new Set<string>();
  let requiresSpokenRegeneration = false;

  const flagConflict = (conflict: ClaimConflict) => {
    conflicts.push(conflict);
    if (claimById.has(conflict.claimId)) {
      quarantinedClaimIds.add(conflict.claimId);
    }
    quarantinedSurfaceIds.add(conflict.surfaceId);
    if (conflict.surface === "spoken") {
      requiresSpokenRegeneration = true;
    }
  };

  for (const claim of claims) {
    const verifiedAnchors = claim.evidenceIds
      .map((id) => evidenceById.get(id))
      .filter((a): a is ProfessorEvidenceAnchor => Boolean(a && a.status === "verified"));
    if (claim.evidenceIds.length === 0 || verifiedAnchors.length === 0) {
      quarantinedClaimIds.add(claim.id);
      conflicts.push({
        claimId: claim.id,
        surface: "board",
        surfaceId: `claim:${claim.id}`,
        code: "unverified_evidence",
        detail: `Claim "${claim.id}" has no verified evidence anchor.`,
      });
    }
  }

  for (const s of surfaces) {
    const explicitIds = s.claimIds || [];
    for (const cid of explicitIds) {
      if (!claimById.has(cid)) {
        flagConflict({
          claimId: cid,
          surface: s.surface,
          surfaceId: s.id,
          code: "unsupported_claim_ref",
          detail: `Surface "${s.id}" references unknown claim "${cid}".`,
        });
      }
    }

    const correctOptionText =
      s.surface === "quiz" &&
      Array.isArray(s.options) &&
      typeof s.correctIndex === "number" &&
      s.options[s.correctIndex]
        ? s.options[s.correctIndex]
        : "";
    const combinedText = [s.text, correctOptionText, s.rationale || ""].filter(Boolean).join(" ");
    const surfaceNorm = normalizeForMatch(combinedText);

    const candidateClaims = new Set<ProfessorClaim>();
    for (const cid of explicitIds) {
      const c = claimById.get(cid);
      if (c) candidateClaims.add(c);
    }
    for (const claim of claims) {
      if (surfaceMentionsClaimSubject(surfaceNorm, claim)) {
        candidateClaims.add(claim);
      }
    }

    for (const claim of candidateClaims) {
      const textToAudit = s.surface === "quiz" && correctOptionText
        ? `${s.text} ${correctOptionText} ${s.rationale || ""}`
        : combinedText;
      const auditNorm = normalizeForMatch(textToAudit);

      // 1. Collapsed conditional alternatives (e.g., "Drug A / Drug B" without conditions)
      if (
        (claim.relation === "alternative" || (claim.alternatives?.length || 0) >= 2) &&
        checkCollapsedAlternatives(textToAudit, auditNorm, claim)
      ) {
        flagConflict({
          claimId: claim.id,
          surface: s.surface,
          surfaceId: s.id,
          code: "collapsed_alternatives",
          detail: `Surface "${s.id}" collapsed conditional alternatives for claim "${claim.id}" without preserving their distinguishing conditions.`,
        });
      }

      // 2. Negation polarity flip
      const claimIsNegated = Boolean(claim.negation) || NEGATION_PATTERN.test(claim.statement);
      const surfaceIsNegated = NEGATION_PATTERN.test(textToAudit);
      if (claimIsNegated && !surfaceIsNegated) {
        flagConflict({
          claimId: claim.id,
          surface: s.surface,
          surfaceId: s.id,
          code: "negation_polarity_flip",
          detail: `Surface "${s.id}" omitted negation for negated claim "${claim.id}".`,
        });
      }

      // 3. Dropped qualifiers (checked across explicitly linked or subject-matching surfaces)
      if (claim.qualifiers.length > 0) {
        for (const qualifier of claim.qualifiers) {
          if (!hasQualifierPreserved(auditNorm, qualifier)) {
            const isExplicit = explicitIds.includes(claim.id);
            const looksBlanket = !CONDITIONAL_MARKER_PATTERN.test(textToAudit);
            if (isExplicit || looksBlanket) {
              flagConflict({
                claimId: claim.id,
                surface: s.surface,
                surfaceId: s.id,
                code: "dropped_qualifier",
                detail: `Surface "${s.id}" dropped required qualifier "${qualifier}" for claim "${claim.id}".`,
              });
            }
          }
        }
      }

      // 4. Dropped exception
      if (claim.exception && claim.exception.trim()) {
        if (!hasExceptionPreserved(auditNorm, claim.exception)) {
          flagConflict({
            claimId: claim.id,
            surface: s.surface,
            surfaceId: s.id,
            code: "dropped_exception",
            detail: `Surface "${s.id}" dropped exception "${claim.exception}" for claim "${claim.id}".`,
          });
        }
      }
    }
  }

  // Cascade quarantine: any surface referencing a quarantined claim is quarantined
  for (const s of surfaces) {
    if ((s.claimIds || []).some((cid) => quarantinedClaimIds.has(cid))) {
      quarantinedSurfaceIds.add(s.id);
      if (s.surface === "spoken") {
        requiresSpokenRegeneration = true;
      }
    }
  }

  return {
    status: quarantinedClaimIds.size > 0 || conflicts.length > 0 ? "quarantined" : "verified",
    conflicts,
    quarantinedClaimIds,
    quarantinedSurfaceIds,
    requiresSpokenRegeneration,
  };
}

function boardOpToText(op: BoardOp): string {
  switch (op.t) {
    case "title":
      return [op.text, op.subtitle].filter(Boolean).join(" ");
    case "write":
      return op.text;
    case "bullets":
      return [op.heading, ...(op.items || [])].filter(Boolean).join(" ");
    case "term":
      return `${op.term} ${op.definition}`;
    case "flow":
      return (op.steps || []).map((s) => `${s.label} ${s.sub || ""}`).join(" ");
    case "compare":
      return [
        op.leftTitle,
        op.rightTitle,
        ...(op.rows || []).flatMap((r) => [r.left, r.right]),
      ]
        .filter(Boolean)
        .join(" ");
    case "cycle":
      return (op.nodes || []).map((n) => n.label).join(" ");
    case "timeline":
      return (op.events || []).map((e) => `${e.time} ${e.label}`).join(" ");
    case "formula":
      return [op.label, op.tex].filter(Boolean).join(" ");
    case "data_chart":
      return [op.title, ...(op.items || []).map((i) => `${i.label} ${i.value}`)].filter(Boolean).join(" ");
    default:
      return "";
  }
}

export function collectSectionClaimSurfaces(
  section: LectureSectionSpec
): ClaimSurfaceCheckInput[] {
  const surfaces: ClaimSurfaceCheckInput[] = [];
  const baseIdx = section.sectionIndex;

  if (section.narrationScript?.trim()) {
    surfaces.push({
      surface: "spoken",
      id: `spoken-${baseIdx}`,
      text: section.narrationScript,
    });
  }
  for (const cue of section.teachingCues || []) {
    surfaces.push({
      surface: "spoken",
      id: `cue-${cue.id}`,
      text: cue.spokenText,
      claimIds: cue.claimIds,
    });
    if (cue.thoughtBubble) {
      surfaces.push({
        surface: "bubble",
        id: `bubble-${cue.id}`,
        text: `${cue.thoughtBubble.label} ${cue.thoughtBubble.insight}`,
        claimIds: cue.claimIds,
      });
    }
  }
  if (section.explanationCard) {
    surfaces.push({
      surface: "recap",
      id: `card-${baseIdx}`,
      text: [
        section.explanationCard.summary,
        ...(section.explanationCard.bullets || []),
      ].join(" "),
    });
  }
  (section.boardOps || []).forEach((op, idx) => {
    const txt = boardOpToText(op);
    if (txt.trim()) {
      surfaces.push({
        surface: "board",
        id: `board-${baseIdx}-op-${idx}`,
        text: txt,
      });
    }
  });
  if (section.thoughtWidget) {
    surfaces.push({
      surface: "bubble",
      id: `thought-${baseIdx}`,
      text: `${section.thoughtWidget.label} ${section.thoughtWidget.insight}`,
    });
  }
  if (section.quizSpec) {
    surfaces.push({
      surface: "quiz",
      id: `quiz-${baseIdx}`,
      text: section.quizSpec.question,
      options: section.quizSpec.options,
      correctIndex: section.quizSpec.correctIndex,
      rationale: section.quizSpec.rationale,
    });
  }
  return surfaces;
}

export function sanitizeSectionWithClaimGuard(
  section: LectureSectionSpec,
  report: ClaimValidationReport
): LectureSectionSpec {
  if (report.status === "unverified_legacy" || report.status === "verified") {
    return section;
  }

  const baseIdx = section.sectionIndex;
  const quarantinedSet = report.quarantinedSurfaceIds;
  const isCardQuarantined = quarantinedSet.has(`card-${baseIdx}`);
  const isQuizQuarantined = quarantinedSet.has(`quiz-${baseIdx}`);
  const isThoughtQuarantined = quarantinedSet.has(`thought-${baseIdx}`);

  const nextBoardOps = (section.boardOps || []).map((op, idx) => {
    if (!quarantinedSet.has(`board-${baseIdx}-op-${idx}`)) return op;
    if (op.t === "title") {
      return {
        ...op,
        subtitle: "Claim quarantined — pending clinical review",
      };
    }
    return {
      t: "write" as const,
      text: "Claim quarantined — pending source verification.",
    };
  });

  const nextClaims = (section.professorClaims || []).map((c) =>
    report.quarantinedClaimIds.has(c.id) ? { ...c, status: "quarantined" as const } : c
  );

  const nextCues = section.teachingCues?.map((cue) => {
    const bubbleQuarantined = quarantinedSet.has(`bubble-${cue.id}`);
    const cueQuarantined =
      quarantinedSet.has(`cue-${cue.id}`) ||
      (cue.claimIds || []).some((id) => report.quarantinedClaimIds.has(id));
    if (!bubbleQuarantined && !cueQuarantined) return cue;
    return {
      ...cue,
      ...(bubbleQuarantined ? { thoughtBubble: undefined } : {}),
      ...(cueQuarantined ? { socraticCheckIn: undefined } : {}),
    };
  });

  return {
    ...section,
    professorClaims: nextClaims,
    boardOps: nextBoardOps,
    explanationCard: isCardQuarantined
      ? {
          summary: "This section summary was quarantined because a clinical qualifier or exception could not be verified across all surfaces.",
          bullets: ["Pending clinical review against the verified source page."],
        }
      : section.explanationCard,
    thoughtWidget: isThoughtQuarantined ? undefined : section.thoughtWidget,
    quizSpec: isQuizQuarantined ? undefined : section.quizSpec,
    teachingCues: nextCues,
  };
}

const VALID_CLAIM_RELATIONS = new Set<ProfessorClaim["relation"]>([
  "distinguishes",
  "causes",
  "indicates",
  "qualifies",
  "contraindicates",
  "sequence",
  "alternative",
]);

export function deriveSectionClaimsAndEvidence(params: {
  sectionIndex: number;
  pageAnchor: number;
  scope: { startPage: number; endPage: number };
  segments: Array<{ pageNumber: number; content?: string; goldStandards?: string[] }>;
  boardOps: BoardOp[];
  explanationCard: { summary: string; bullets: string[]; katexFormulas?: string[] };
  teachingCues: TeachingCue[];
  highYieldSuggestions?: Array<{ pageNumber: number; quote: string; noteText: string }>;
  rawClaims?: unknown;
  clinicalPhase?: LectureSectionSpec["clinicalPhase"];
  layeredExhibit?: LectureSectionSpec["layeredExhibit"];
  figureRef?: LectureSectionSpec["figureRef"];
  quizSpec?: LectureSectionSpec["quizSpec"];
  title?: string;
}): {
  claims: ProfessorClaim[];
  evidence: ProfessorEvidenceAnchor[];
  teachingCues: TeachingCue[];
} {
  const {
    sectionIndex,
    pageAnchor,
    scope,
    segments,
    boardOps,
    explanationCard,
    teachingCues,
    highYieldSuggestions = [],
    rawClaims,
    clinicalPhase = "mechanism",
    layeredExhibit,
    figureRef,
    quizSpec,
    title,
  } = params;

  const scopedPages: ScopedEvidencePage[] = segments
    .filter((s) => s && Number.isFinite(s.pageNumber))
    .map((s) => {
      const content = s.content || "";
      const contentNorm = normalizeForMatch(content);
      const uniqueStandards = (s.goldStandards || []).filter((g) => {
        const gNorm = normalizeForMatch(g);
        return Boolean(gNorm) && !contentNorm.includes(gNorm);
      });
      return {
        physicalPageIndex: s.pageNumber,
        displayedPageLabel: String(s.pageNumber),
        text: [content, ...uniqueStandards].filter(Boolean).join("\n"),
      };
    });

  const evidence: ProfessorEvidenceAnchor[] = [];
  const quoteToEvidenceId = new Map<string, string>();
  const registerQuote = (
    quote: string | undefined,
    preferredPage?: number
  ): string | null => {
    const trimmed = typeof quote === "string" ? quote.trim().slice(0, 280) : "";
    if (trimmed.length < 4) return null;
    const key = normalizeForMatch(trimmed);
    if (!key) return null;
    const existing = quoteToEvidenceId.get(key);
    if (existing) return existing;

    const resolved = resolveEvidenceInScopedPages({
      quote: trimmed,
      preferredPage,
      scope,
      pages: scopedPages,
    });
    const evId = `ev-${sectionIndex}-${evidence.length}`;
    const anchor: ProfessorEvidenceAnchor = resolved.anchor
      ? { ...resolved.anchor, id: evId }
      : {
          id: evId,
          physicalPageIndex: preferredPage ?? pageAnchor,
          displayedPageLabel: String(preferredPage ?? pageAnchor),
          quote: trimmed,
          status: resolved.status === "ambiguous" ? "ambiguous" : "unverified",
        };
    evidence.push(anchor);
    quoteToEvidenceId.set(key, evId);
    return evId;
  };

  // Register quotes from cues and high-yield suggestions
  const cueEvIdByIndex = new Map<number, string>();
  teachingCues.forEach((cue, idx) => {
    const id = registerQuote(cue.pdfQuote, pageAnchor);
    if (id) cueEvIdByIndex.set(idx, id);
  });
  for (const hy of highYieldSuggestions) {
    registerQuote(hy.quote, hy.pageNumber);
  }

  const verifiedEvidenceIds = evidence
    .filter((e) => e.status === "verified")
    .map((e) => e.id);

  // Parse explicit rawClaims from compiler JSON when present
  const claims: ProfessorClaim[] = [];
  if (Array.isArray(rawClaims)) {
    for (let i = 0; i < Math.min(rawClaims.length, 8); i += 1) {
      const rec =
        rawClaims[i] && typeof rawClaims[i] === "object"
          ? (rawClaims[i] as Record<string, unknown>)
          : null;
      if (!rec) continue;
      const statement = typeof rec.statement === "string" ? rec.statement.trim() : "";
      const subject = typeof rec.subject === "string" ? rec.subject.trim() : "";
      if (!statement || !subject) continue;

      const relRaw = typeof rec.relation === "string" ? rec.relation.trim() : "indicates";
      const relation: ProfessorClaim["relation"] = VALID_CLAIM_RELATIONS.has(
        relRaw as ProfessorClaim["relation"]
      )
        ? (relRaw as ProfessorClaim["relation"])
        : "indicates";

      const qualifiers = Array.isArray(rec.qualifiers)
        ? rec.qualifiers
            .map((q) => (typeof q === "string" ? q.trim() : ""))
            .filter(Boolean)
            .slice(0, 6)
        : [];
      const alternatives: ProfessorClaimAlternative[] = Array.isArray(rec.alternatives)
        ? rec.alternatives
            .map((a) => {
              const ar = a && typeof a === "object" ? (a as Record<string, unknown>) : null;
              if (!ar) return null;
              const condition = typeof ar.condition === "string" ? ar.condition.trim() : "";
              const outcome = typeof ar.outcome === "string" ? ar.outcome.trim() : "";
              return condition && outcome ? { condition, outcome } : null;
            })
            .filter((x): x is ProfessorClaimAlternative => x !== null)
            .slice(0, 4)
        : [];

      const qId = registerQuote(
        typeof rec.quote === "string" ? rec.quote : undefined,
        typeof rec.pageNumber === "number" ? rec.pageNumber : pageAnchor
      );
      const claimEvidenceIds = qId
        ? [qId]
        : verifiedEvidenceIds.length > 0
          ? [verifiedEvidenceIds[0]]
          : [];

      claims.push({
        id:
          typeof rec.id === "string" && rec.id.trim()
            ? rec.id.trim().slice(0, 64)
            : `cl-${sectionIndex}-${claims.length}`,
        subject: subject.slice(0, 120),
        relation,
        statement: statement.slice(0, 400),
        qualifiers,
        negation: Boolean(rec.negation) || undefined,
        exception:
          typeof rec.exception === "string" && rec.exception.trim()
            ? rec.exception.trim().slice(0, 220)
            : undefined,
        alternatives: alternatives.length > 0 ? alternatives : undefined,
        evidenceIds: claimEvidenceIds,
        status: claimEvidenceIds.some((id) =>
          evidence.some((e) => e.id === id && e.status === "verified")
        )
          ? "verified"
          : "unverified",
      });
    }
  }

  // Deterministic backfill from boardOps / explanationCard when compiler omitted rawClaims
  if (claims.length === 0) {
    for (const op of boardOps) {
      if (op.t === "compare" && Array.isArray(op.rows) && op.rows.length > 0) {
        const leftTitle = (op.leftTitle || "Option A").trim();
        const rightTitle = (op.rightTitle || "Option B").trim();
        for (let rIdx = 0; rIdx < Math.min(op.rows.length, 4); rIdx += 1) {
          const row = op.rows[rIdx];
          const stmt = `${leftTitle}: ${row.left} vs ${rightTitle}: ${row.right}`;
          claims.push({
            id: `cl-${sectionIndex}-cmp-${rIdx}`,
            subject: `${leftTitle} vs ${rightTitle}`,
            relation: "distinguishes",
            statement: stmt,
            qualifiers: [],
            evidenceIds: verifiedEvidenceIds.slice(0, 1),
            status: verifiedEvidenceIds.length > 0 ? "verified" : "unverified",
          });
        }
      } else if (op.t === "bullets" && Array.isArray(op.items)) {
        op.items.slice(0, 4).forEach((item, bIdx) => {
          if (CONDITIONAL_MARKER_PATTERN.test(item)) {
            claims.push({
              id: `cl-${sectionIndex}-bul-${bIdx}`,
              subject: (op.heading || item.split(":")[0] || "Clinical rule").slice(0, 120),
              relation: "qualifies",
              statement: item.slice(0, 400),
              qualifiers: [],
              evidenceIds: verifiedEvidenceIds.slice(0, 1),
              status: verifiedEvidenceIds.length > 0 ? "verified" : "unverified",
            });
          }
        });
      }
    }

    if (claims.length === 0 && explanationCard.summary?.trim()) {
      claims.push({
        id: `cl-${sectionIndex}-sum`,
        subject: explanationCard.summary.trim().split(/[:.]/)[0].slice(0, 120) || "Key concept",
        relation: "indicates",
        statement: explanationCard.summary.trim().slice(0, 400),
        qualifiers: [],
        evidenceIds: verifiedEvidenceIds.slice(0, 1),
        status: verifiedEvidenceIds.length > 0 ? "verified" : "unverified",
      });
    }
  }

  const composedForIds = composeProfessorBoard({
    section: {
      sectionIndex,
      title: title || explanationCard.summary || "Core Concept",
      clinicalPhase,
      pageAnchor,
      narrationScript: "",
      explanationCard,
      boardOps,
      layeredExhibit,
      figureRef,
      quizSpec,
      professorClaims: claims,
      professorEvidence: evidence,
      highYieldSuggestions,
    },
    revealedOpIndices: boardOps.map((_, idx) => idx),
    activeOpIndex: null,
    hideFutureAnswers: true,
  });

  const enrichedCues: TeachingCue[] = teachingCues.map((cue, idx) => {
    let revealMarkIds = cue.revealMarkIds;
    if (Array.isArray(cue.revealOpIndices) && cue.revealOpIndices.length > 0) {
      const mappedIds: string[] = [];
      const seen = new Set<string>();
      for (const opIdx of cue.revealOpIndices) {
        const markIds = composedForIds.markIdsByOpIndex[opIdx] || [];
        for (const mid of markIds) {
          if (!seen.has(mid)) {
            seen.add(mid);
            mappedIds.push(mid);
          }
        }
      }
      revealMarkIds =
        mappedIds.length > 0
          ? mappedIds
          : composedForIds.visibleMarkIds.length > 0
            ? [...composedForIds.visibleMarkIds]
            : undefined;
    }
    const cueEvId = cueEvIdByIndex.get(idx);
    const evidenceIds = cueEvId
      ? Array.from(new Set([...(cue.evidenceIds || []), cueEvId]))
      : cue.evidenceIds;
    const cueNorm = normalizeForMatch(cue.spokenText);
    const matchingClaimIds = claims
      .filter(
        (c) =>
          (cueEvId && c.evidenceIds.includes(cueEvId)) ||
          surfaceMentionsClaimSubject(cueNorm, c)
      )
      .map((c) => c.id);
    const claimIds =
      matchingClaimIds.length > 0
        ? Array.from(new Set([...(cue.claimIds || []), ...matchingClaimIds]))
        : cue.claimIds;

    return {
      ...cue,
      ...(revealMarkIds ? { revealMarkIds } : {}),
      ...(evidenceIds ? { evidenceIds } : {}),
      ...(claimIds ? { claimIds } : {}),
    };
  });

  return { claims, evidence, teachingCues: enrichedCues };
}
