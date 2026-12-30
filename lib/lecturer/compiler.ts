import type { ArabicDialect, StudyLanguage } from "@/lib/language";
import { isGenericTopicTitle } from "@/lib/ai/rag/topic-resolution";
import { retrieveFromBookRAG } from "@/lib/ai/rag/book-rag-retriever";
import { callStructuredJson } from "@/lib/whiteboard/ai-client";
import type { BoardOp } from "@/types/lesson-board";
import {
  buildBilingualLanguageDirective,
  getOpeningAngleForBeat,
  needsBilingualRewrite,
  resolveProfessorVoiceId,
  synthesizeLecturerBeatAudio,
} from "./bilingual-voice";
import { stripLecturerBoilerplate } from "./professor/speech";
import {
  sanitizeQuizCheckpointSpec,
  sanitizeSocraticCheckInSpec,
} from "./professor/grading";
import {
  collectSectionClaimSurfaces,
  deriveSectionClaimsAndEvidence,
  sanitizeSectionWithClaimGuard,
  validateTeachingClaims,
} from "./professor/claims";
import {
  resolveProfessorFeatureFlags,
  type ProfessorFeatureFlags,
} from "./professor/flags";
import {
  buildLayeredExhibitForBeat,
  sanitizeExhibitCallouts,
} from "./layered-exhibits";
import {
  clampPageToScope,
  computeAdaptiveBeatCount,
  isPageWithinScope,
} from "./scope";
import {
  ClinicalPhaseSchema,
  DoctorGestureKindSchema,
  ExplanationCardSpecSchema,
  HighYieldSuggestionSchema,
  LecturerCueStageModeSchema,
  QuizCheckpointSpecSchema,
  SocraticCheckInSpecSchema,
  ThoughtWidgetSpecSchema,
  type ClinicalPhase,
  type DetourNodeRecord,
  type DirectorCueKeyframe,
  type DoctorGestureKind,
  type ExhibitKindV3,
  type InfographicChartSpec,
  type LayeredExhibitCallout,
  type LayeredExhibitPayload,
  type LectureCue,
  type LectureOutlineItem,
  type LectureScope,
  type LectureSectionSpec,
  type LecturerCueStageMode,
  type SocraticCheckInSpec,
  type TeachingCue,
  type ThoughtWidgetSpec,
} from "@/types/lecturer";

export {
  MAX_LECTURER_PAGE_SPAN,
  UNINDEXED_FALLBACK_SPAN,
  buildLecturerTopicCandidates,
  clampPageToScope,
  computeAdaptiveBeatCount,
  isPageWithinScope,
  pickBestTopicForPage,
  resolveLectureScope,
} from "./scope";

export const LECTURER_PIPELINE_VERSION = 5;
export const MAX_DETOURS_PER_SESSION = 10;
export const MAX_HIGH_YIELD_PER_SECTION = 2;

export interface SegmentSnippet {
  pageNumber: number;
  content?: string;
  headings?: string[];
  clinicalEntities?: string[];
  goldStandards?: string[];
}

export function buildInitialBeatOutlineFromSegments(
  segments: SegmentSnippet[],
  scope: LectureScope
): LectureOutlineItem[] {
  const start = Math.max(1, scope.startPage);
  const end = Math.max(start, scope.endPage);
  const span = end - start + 1;
  const targetCount = computeAdaptiveBeatCount(span);

  const segByPage = new Map<number, SegmentSnippet>();
  const scopedSegs = segments.filter(
    (s) => s && Number.isFinite(s.pageNumber) && s.pageNumber >= start && s.pageNumber <= end
  );
  for (const seg of scopedSegs) {
    segByPage.set(seg.pageNumber, seg);
  }

  const phasesForIndex = (idx: number, total: number): ClinicalPhase => {
    if (idx === 0) return "case_hook";
    if (idx === total - 1) return "recall_check";
    if (idx === total - 2 && total >= 5) return "management";
    if (idx % 2 === 1) return "mechanism";
    return "clinical_pearl";
  };

  const items: LectureOutlineItem[] = [];
  for (let idx = 0; idx < targetCount; idx++) {
    const pageAnchor =
      span <= 1
        ? start
        : Math.min(
            end,
            start + Math.floor((idx * (span - 1)) / Math.max(1, targetCount - 1))
          );

    let matchedSeg = segByPage.get(pageAnchor);
    if (!matchedSeg) {
      matchedSeg = scopedSegs.find((s) => s.pageNumber >= pageAnchor) || scopedSegs[0];
    }

    const heading = matchedSeg?.headings
      ?.map((h) => String(h || "").trim())
      .find((h) => h.length >= 3 && !isGenericTopicTitle(h));
    const entity = matchedSeg?.clinicalEntities
      ?.map((e) => String(e || "").trim())
      .find((e) => e.length >= 3);

    const clinicalPhase = phasesForIndex(idx, targetCount);
    const phaseDefault =
      clinicalPhase === "case_hook"
        ? "Clinical Framing & Hook"
        : clinicalPhase === "mechanism"
          ? "Core Mechanism"
          : clinicalPhase === "clinical_pearl"
            ? "Clinical Pearls & Diagnosis"
            : clinicalPhase === "management"
              ? "Management & Thresholds"
              : "Active Recall Check";

    const baseTitle = heading || entity || scope.topicTitle || phaseDefault;
    const title =
      idx === 0 && scope.topicTitle
        ? `${scope.topicTitle}: ${phaseDefault}`.slice(0, 120)
        : idx === targetCount - 1
          ? `Recall Check: ${baseTitle}`.slice(0, 120)
          : `${baseTitle} (p. ${pageAnchor})`.slice(0, 120);

    items.push({
      sectionIndex: idx,
      title,
      clinicalPhase,
      pageAnchor,
    });
  }

  return items;
}

export function buildCuesFromNarration(
  sectionIndex: number,
  narrationScript: string,
  durationMs: number
): LectureCue[] {
  const safeDuration = Math.max(2000, Math.round(durationMs || 8000));
  const rawSentences = narrationScript
    .split(/(?<=[.!?؟])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const sentences = rawSentences.length > 0 ? rawSentences : [narrationScript.trim() || "Section"];
  const weights = sentences.map((s) => Math.max(1, s.split(/\s+/).length));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  let cursorMs = 0;
  return sentences.map((text, idx) => {
    const isLast = idx === sentences.length - 1;
    const sliceMs = isLast
      ? safeDuration - cursorMs
      : Math.max(400, Math.round((weights[idx] / totalWeight) * safeDuration));
    const startMs = cursorMs;
    const endMs = Math.min(safeDuration, startMs + sliceMs);
    cursorMs = endMs;
    return {
      segmentId: `sec-${sectionIndex}-seg-${idx}`,
      nodeId: `node-${sectionIndex}-${idx}`,
      text,
      startMs,
      endMs,
    };
  });
}

function buildCanonicalSegmentContext(
  segments: SegmentSnippet[],
  pageAnchor?: number,
  scope?: Pick<LectureScope, "startPage" | "endPage">
): string {
  const scoped = scope
    ? segments.filter((s) => isPageWithinScope(s.pageNumber, scope))
    : segments;
  if (scoped.length === 0) {
    return scope
      ? `--- No extracted text available strictly inside selected pages ${scope.startPage}-${scope.endPage}. Stay strictly within the scope title and do not import content from other pages. ---`
      : "";
  }
  const ordered = [...scoped].sort((a, b) => {
    if (pageAnchor !== undefined) {
      const da = Math.abs(a.pageNumber - pageAnchor);
      const db = Math.abs(b.pageNumber - pageAnchor);
      if (da !== db) return da - db;
    }
    return a.pageNumber - b.pageNumber;
  });

  const maxPages = Math.min(ordered.length, 25);
  const selected = ordered.slice(0, maxPages);
  const perPageBodyBudget = Math.max(420, Math.min(1800, Math.floor(14_000 / Math.max(1, selected.length))));

  return selected
    .map((s) => {
      const headings = s.headings?.length ? ` [${s.headings.join(" / ")}]` : "";
      const entities = s.clinicalEntities?.length
        ? `\nClinical Entities: ${s.clinicalEntities.slice(0, 12).join(", ")}`
        : "";
      const gs = s.goldStandards?.length
        ? `\nGold Standards: ${s.goldStandards.slice(0, 8).join("; ")}`
        : "";
      const body = (s.content || "").slice(0, perPageBodyBudget);
      return `--- Page ${s.pageNumber}${headings} ---\n${body}${entities}${gs}`;
    })
    .join("\n\n");
}

const OUTLINE_JSON_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    objective: { type: "string" },
    caseThread: { type: "string" },
    outline: {
      type: "array",
      items: {
        type: "object",
        properties: {
          sectionIndex: { type: "integer" },
          title: { type: "string" },
          clinicalPhase: {
            type: "string",
            enum: ["case_hook", "mechanism", "clinical_pearl", "management", "recall_check"],
          },
          pageAnchor: { type: "integer" },
          mustTeach: { type: "array", items: { type: "string" } },
          forbiddenDuplicates: { type: "array", items: { type: "string" } },
          openingBridge: { type: "string" },
          closingHandoff: { type: "string" },
        },
        required: ["sectionIndex", "title", "clinicalPhase", "pageAnchor"],
      },
    },
  },
  required: ["title", "objective", "outline"],
};

export async function compileLectureOutline(params: {
  bookId: string;
  bookTitle: string;
  scope: LectureScope;
  language: StudyLanguage;
  arabicDialect?: ArabicDialect;
  segments: SegmentSnippet[];
  bookHeadings: string[];
}): Promise<{ title: string; objective: string; outline: LectureOutlineItem[] }> {
  const {
    bookId,
    bookTitle,
    scope,
    language,
    arabicDialect = "egyptian",
    segments,
    bookHeadings,
  } = params;
  const scopedSegments = segments.filter((s) => isPageWithinScope(s.pageNumber, scope));
  const pageSpan = Math.max(1, scope.endPage - scope.startPage + 1);
  const targetBeatCount = computeAdaptiveBeatCount(pageSpan);

  let ragContext = "";
  try {
    const rag = await retrieveFromBookRAG({
      bookId,
      query: scope.topicTitle || `${bookTitle} pages ${scope.startPage} to ${scope.endPage}`,
      scope: {
        type: scope.type,
        startPage: scope.startPage,
        endPage: scope.endPage,
        topicTitle: scope.topicTitle,
      },
      activePage: scope.startPage,
      topK: 8,
    });
    const inScopeRagSegments = Array.isArray(rag.segments)
      ? rag.segments.filter((seg) => isPageWithinScope(seg.pageNumber, scope))
      : [];
    if (inScopeRagSegments.length > 0) {
      ragContext = buildCanonicalSegmentContext(inScopeRagSegments, scope.startPage, scope).slice(0, 6000);
    }
  } catch {
    ragContext = "";
  }

  const canonicalContext =
    ragContext || buildCanonicalSegmentContext(scopedSegments, scope.startPage, scope);
  const headingsList = bookHeadings.slice(0, 20).join(" | ");

  const prompt = [
    `You are a senior attending physician and master medical educator designing a cohesive ${targetBeatCount}-beat MASTER LECTURE PLAN from "${bookTitle}".`,
    `STRICT CURRICULUM SCOPE: Anchor every beat inside "${scope.topicTitle || "Study Range"}" (pages ${scope.startPage}..${scope.endPage}).`,
    `Book outline headings (for orientation only): ${headingsList || "None"}.`,
    buildBilingualLanguageDirective(language, arabicDialect),
    `WHOLE-LECTURE ARCHITECTURE RULES (CRITICAL):`,
    `- Design ONE continuous patient vignette ("caseThread") that evolves across ALL beats from initial presentation (including an atypical/masked clue later) through mechanism, stratification, management, and final decision.`,
    `- Assign strict CONCEPT OWNERSHIP per beat: list 2-4 exact concepts in "mustTeach" that belong ONLY to that beat, and list already-assigned concepts in "forbiddenDuplicates" so NO two beats ever repeat the same topic or table.`,
    `- Write "openingBridge" and "closingHandoff" so ONLY Beat 0 greets the audience and ONLY the final beat gives a wrap-up/outro.`,
    `- Never paraphrase the textbook sequentially. Structure beats as a true clinical rounds arc: case_hook -> mechanism -> clinical_pearl -> management -> recall_check.`,
    `- Every pageAnchor MUST lie strictly within [${scope.startPage}, ${scope.endPage}].`,
    `Source Material:\n${canonicalContext}`,
  ].join("\n\n");

  const { data } = await callStructuredJson<{
    title: string;
    objective: string;
    caseThread?: string;
    outline: LectureOutlineItem[];
  }>({
    prompt,
    schema: OUTLINE_JSON_SCHEMA,
    timeoutMs: 28_000,
    reasoningTier: "deep",
    validate: (raw: unknown) => {
      const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
      if (!obj || !Array.isArray(obj.outline) || obj.outline.length === 0) {
        throw new Error("Invalid lecture outline response");
      }
      const cleanStrList = (val: unknown, max = 6) =>
        Array.isArray(val)
          ? val
              .map((v) => String(v || "").trim().slice(0, 120))
              .filter(Boolean)
              .slice(0, max)
          : undefined;
      const outline: LectureOutlineItem[] = obj.outline
        .slice(0, 10)
        .map((itemRaw: unknown, idx: number) => {
          const item =
            itemRaw && typeof itemRaw === "object" ? (itemRaw as Record<string, unknown>) : {};
          const parsedPhase = ClinicalPhaseSchema.safeParse(item.clinicalPhase);
          const phase: ClinicalPhase = parsedPhase.success ? parsedPhase.data : "mechanism";
          const rawPage = Number(item.pageAnchor);
          const pageAnchor = Number.isFinite(rawPage)
            ? clampPageToScope(rawPage, scope)
            : scope.startPage;
          const mustTeach = cleanStrList(item.mustTeach, 5);
          const forbiddenDuplicates = cleanStrList(item.forbiddenDuplicates, 6);
          return {
            sectionIndex: idx,
            title: String(item.title || `Beat ${idx + 1}`).trim().slice(0, 140),
            clinicalPhase: phase,
            pageAnchor,
            ...(mustTeach?.length ? { mustTeach } : {}),
            ...(forbiddenDuplicates?.length ? { forbiddenDuplicates } : {}),
            ...(typeof item.openingBridge === "string" && item.openingBridge.trim()
              ? { openingBridge: item.openingBridge.trim().slice(0, 220) }
              : {}),
            ...(typeof item.closingHandoff === "string" && item.closingHandoff.trim()
              ? { closingHandoff: item.closingHandoff.trim().slice(0, 220) }
              : {}),
          };
        });

      return {
        title: String(obj.title || scope.topicTitle || bookTitle).trim().slice(0, 180),
        objective: String(obj.objective || "").trim().slice(0, 400),
        outline,
      };
    },
  });

  return data;
}

const SECTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    narrationScript: { type: "string" },
    explanationCard: {
      type: "object",
      properties: {
        summary: { type: "string" },
        bullets: { type: "array", items: { type: "string" } },
        katexFormulas: { type: "array", items: { type: "string" } },
        atypicalTwist: { type: "string" },
        differentialDiscriminator: { type: "string" },
        examTrap: { type: "string" },
      },
      required: ["summary", "bullets"],
    },
    chartSpec: {
      type: "object",
      properties: {
        chartType: { type: "string", enum: ["bar", "line"] },
        yLabel: { type: "string" },
        series: {
          type: "array",
          items: {
            type: "object",
            properties: {
              label: { type: "string" },
              value: { type: "number" },
              tone: { type: "string", enum: ["neutral", "normal", "pathology"] },
            },
            required: ["label", "value"],
          },
        },
        takeaway: { type: "string" },
      },
      required: ["chartType", "series"],
    },
    boardOps: {
      type: "array",
      items: {
        type: "object",
        properties: {
          t: {
            type: "string",
            enum: [
              "title",
              "write",
              "bullets",
              "term",
              "flow",
              "compare",
              "cycle",
              "timeline",
              "formula",
              "data_chart",
            ],
          },
          text: { type: "string" },
          subtitle: { type: "string" },
          heading: { type: "string" },
          items: { type: "array", items: { type: "string" } },
          term: { type: "string" },
          definition: { type: "string" },
          steps: {
            type: "array",
            items: {
              type: "object",
              properties: {
                label: { type: "string" },
                sub: { type: "string" },
                tone: { type: "string", enum: ["neutral", "normal", "pathology"] },
              },
              required: ["label"],
            },
          },
          leftTitle: { type: "string" },
          rightTitle: { type: "string" },
          rows: {
            type: "array",
            items: {
              type: "object",
              properties: {
                left: { type: "string" },
                right: { type: "string" },
              },
              required: ["left", "right"],
            },
          },
          nodes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                label: { type: "string" },
                tone: { type: "string", enum: ["neutral", "normal", "pathology"] },
              },
              required: ["label"],
            },
          },
          events: {
            type: "array",
            items: {
              type: "object",
              properties: {
                time: { type: "string" },
                label: { type: "string" },
              },
              required: ["time", "label"],
            },
          },
          tex: { type: "string" },
          label: { type: "string" },
          title: { type: "string" },
          chartType: { type: "string", enum: ["bar", "pie"] },
          unit: { type: "string" },
          chartItems: {
            type: "array",
            items: {
              type: "object",
              properties: {
                label: { type: "string" },
                value: { type: "number" },
                tone: { type: "string", enum: ["neutral", "normal", "pathology"] },
              },
              required: ["label", "value"],
            },
          },
          tone: { type: "string", enum: ["neutral", "normal", "pathology"] },
        },
        required: ["t"],
      },
    },
    quizSpec: {
      type: "object",
      properties: {
        question: { type: "string" },
        options: { type: "array", items: { type: "string" } },
        correctIndex: { type: "integer" },
        rationale: { type: "string" },
      },
      required: ["question", "options", "correctIndex", "rationale"],
    },
    highYieldSuggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          pageNumber: { type: "integer" },
          quote: { type: "string" },
          noteText: { type: "string" },
        },
        required: ["pageNumber", "quote", "noteText"],
      },
    },
    thoughtWidget: {
      type: "object",
      properties: {
        label: { type: "string" },
        insight: { type: "string" },
        tone: { type: "string", enum: ["intuition", "trap", "pearl"] },
      },
      required: ["label", "insight", "tone"],
    },
    exhibitKind: {
      type: "string",
      enum: [
        "whiteboard",
        "pdf_figure",
        "concept_infographic",
        "layered_illustration",
        "analogy_comic",
        "clinical_chart",
      ],
    },
    visualPrompt: { type: "string" },
    exhibitCallouts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          xPct: { type: "number" },
          yPct: { type: "number" },
          label: { type: "string" },
          detail: { type: "string" },
          tone: { type: "string", enum: ["normal", "pathology", "pearl"] },
        },
        required: ["xPct", "yPct", "label"],
      },
    },
    teachingCues: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          spokenText: { type: "string" },
          stageMode: { type: "string", enum: ["direct_talk", "board_mode"] },
          gesture: {
            type: "string",
            enum: [
              "podium_talk",
              "thinking_bubble",
              "point_board",
              "perch_card",
              "climb_exhibit",
              "ask_student",
              "celebrate",
            ],
          },
          focusTarget: { type: "string" },
          thoughtBubble: {
            type: "object",
            properties: {
              label: { type: "string" },
              insight: { type: "string" },
              tone: { type: "string", enum: ["intuition", "trap", "pearl"] },
            },
            required: ["label", "insight", "tone"],
          },
          revealOpIndices: { type: "array", items: { type: "integer" } },
          socraticCheckIn: {
            type: "object",
            properties: {
              prompt: { type: "string" },
              options: { type: "array", items: { type: "string" } },
              correctIndex: { type: "integer" },
              expectedInsight: { type: "string" },
              feedbackCorrect: { type: "string" },
              feedbackIncorrect: { type: "string" },
              feedbackSkip: { type: "string" },
            },
            required: ["prompt"],
          },
          pdfQuote: { type: "string" },
        },
        required: ["spokenText", "stageMode", "gesture"],
      },
    },
    claims: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          subject: { type: "string" },
          relation: {
            type: "string",
            enum: [
              "distinguishes",
              "causes",
              "indicates",
              "qualifies",
              "contraindicates",
              "sequence",
              "alternative",
            ],
          },
          statement: { type: "string" },
          qualifiers: { type: "array", items: { type: "string" } },
          negation: { type: "boolean" },
          exception: { type: "string" },
          alternatives: {
            type: "array",
            items: {
              type: "object",
              properties: {
                condition: { type: "string" },
                outcome: { type: "string" },
              },
              required: ["condition", "outcome"],
            },
          },
          quote: { type: "string" },
          pageNumber: { type: "integer" },
        },
        required: ["subject", "statement"],
      },
    },
  },
  required: ["narrationScript", "explanationCard", "boardOps", "teachingCues"],
};

const BILINGUAL_REWRITE_SCHEMA = {
  type: "object",
  properties: {
    narrationScript: { type: "string" },
  },
  required: ["narrationScript"],
};

export function buildDirectorTrackForSection(params: {
  sectionIndex: number;
  clinicalPhase: ClinicalPhase;
  hasThoughtWidget: boolean;
  exhibitKind: ExhibitKindV3;
  hasQuiz: boolean;
}): DirectorCueKeyframe[] {
  const { sectionIndex, clinicalPhase, hasThoughtWidget, exhibitKind, hasQuiz } = params;
  const track: DirectorCueKeyframe[] = [
    {
      atFraction: 0,
      shot: "doctor_closeup",
      gesture: clinicalPhase === "case_hook" ? "podium_talk" : "podium_talk",
      focusTarget: `beat-${sectionIndex}`,
    },
  ];

  if (hasThoughtWidget) {
    track.push({
      atFraction: 0.16,
      shot: "thought_idea",
      gesture: "thinking_bubble",
      focusTarget: `thought-${sectionIndex}`,
    });
  }

  track.push({
    atFraction: hasThoughtWidget ? 0.34 : 0.22,
    shot: "board_focus",
    gesture: "point_board",
    focusTarget: `board-${sectionIndex}`,
  });

  if (exhibitKind !== "whiteboard") {
    track.push({
      atFraction: 0.64,
      shot: "exhibit_spotlight",
      gesture: exhibitKind === "analogy_comic" ? "climb_exhibit" : "perch_card",
      focusTarget: `exhibit-${sectionIndex}`,
    });
  }

  if (hasQuiz || clinicalPhase === "recall_check") {
    track.push({
      atFraction: 0.84,
      shot: "checkpoint_stage",
      gesture: "ask_student",
      focusTarget: `quiz-${sectionIndex}`,
    });
  }

  return track;
}

async function ensureEgyptianBilingualNarration(params: {
  narrationScript: string;
  language: StudyLanguage;
  arabicDialect?: ArabicDialect;
  beatTitle: string;
}): Promise<string> {
  const { narrationScript, language, arabicDialect = "egyptian", beatTitle } = params;
  if (!needsBilingualRewrite(narrationScript, language, arabicDialect)) {
    return narrationScript;
  }

  try {
    const { data } = await callStructuredJson<{ narrationScript: string }>({
      prompt: [
        `Rewrite the following medical lecture narration for "${beatTitle}" so it strictly obeys the target Arabic dialect + English medical code-switching rules.`,
        buildBilingualLanguageDirective(language, arabicDialect),
        arabicDialect === "msa"
          ? `CRITICAL: Write fluent modern academic Arabic (الفصحى الطبية السلسة) with light functional diacritics on ambiguous words and silent pausal endings. Do NOT glue "الـ" to English letters. Keep medical terms in crisp English.`
          : `CRITICAL: Do NOT merely add an Arabic greeting. Every sentence frame, explanation, and reasoning step MUST be in pure natural Egyptian Colloquial Arabic (zero MSA case endings), keeping ONLY medical terms, drugs, labs, scores, and anatomical names in crisp English.`,
        `Original draft to rewrite:\n${narrationScript}`,
      ].join("\n\n"),
      schema: BILINGUAL_REWRITE_SCHEMA,
      timeoutMs: 7_000,
      totalTimeoutMs: 9_000,
      validate: (raw: unknown) => {
        const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
        if (!obj || typeof obj.narrationScript !== "string" || !obj.narrationScript.trim()) {
          throw new Error("Empty rewrite narration");
        }
        return { narrationScript: obj.narrationScript.trim().slice(0, 1800) };
      },
    });
    return data.narrationScript;
  } catch {
    return narrationScript;
  }
}

export function sanitizeBoardOps(
  rawOps: unknown,
  fallbackTitle: string,
  fallbackBullets: string[] = []
): BoardOp[] {
  const valid: BoardOp[] = [];
  if (Array.isArray(rawOps)) {
    for (const op of rawOps) {
      const rec = op && typeof op === "object" ? (op as Record<string, unknown>) : null;
      if (!rec || typeof rec.t !== "string") continue;
      switch (rec.t) {
        case "title":
        case "write":
          if (typeof rec.text === "string" && rec.text.trim()) {
            valid.push(rec as unknown as BoardOp);
          }
          break;
        case "bullets":
          if (Array.isArray(rec.items) && rec.items.length > 0) {
            valid.push(rec as unknown as BoardOp);
          }
          break;
        case "term":
          if (typeof rec.term === "string" && typeof rec.definition === "string") {
            valid.push(rec as unknown as BoardOp);
          }
          break;
        case "flow":
          if (Array.isArray(rec.steps) && rec.steps.length >= 2) {
            valid.push(rec as unknown as BoardOp);
          }
          break;
        case "compare":
          if (
            typeof rec.leftTitle === "string" &&
            typeof rec.rightTitle === "string" &&
            Array.isArray(rec.rows) &&
            rec.rows.length > 0
          ) {
            valid.push(rec as unknown as BoardOp);
          }
          break;
        case "cycle":
          if (Array.isArray(rec.nodes) && rec.nodes.length >= 2) {
            valid.push(rec as unknown as BoardOp);
          }
          break;
        case "timeline":
          if (Array.isArray(rec.events) && rec.events.length >= 2) {
            valid.push(rec as unknown as BoardOp);
          }
          break;
        case "formula":
          if (typeof rec.tex === "string" && rec.tex.trim()) {
            valid.push(rec as unknown as BoardOp);
          }
          break;
        case "data_chart": {
          const unit =
            typeof rec.unit === "string" && rec.unit.trim()
              ? rec.unit.trim()
              : typeof rec.yUnit === "string" && rec.yUnit.trim()
                ? rec.yUnit.trim()
                : "";
          const chartType: "bar" | "pie" = rec.chartType === "pie" ? "pie" : "bar";
          const rawItems = Array.isArray(rec.items)
            ? rec.items
            : Array.isArray(rec.chartItems)
              ? rec.chartItems
              : null;
          let normalizedItems: Array<{
            label: string;
            value: number;
            tone?: "neutral" | "normal" | "pathology";
          }> = [];
          if (rawItems) {
            normalizedItems = rawItems
              .map((it) => {
                if (!it || typeof it !== "object") return null;
                const obj = it as Record<string, unknown>;
                const label = typeof obj.label === "string" ? obj.label.trim() : "";
                const value = Number(obj.value);
                if (!label || !Number.isFinite(value)) return null;
                const tone =
                  obj.tone === "normal" || obj.tone === "pathology" || obj.tone === "neutral"
                    ? obj.tone
                    : undefined;
                return { label, value, ...(tone ? { tone } : {}) };
              })
              .filter(
                (
                  x
                ): x is {
                  label: string;
                  value: number;
                  tone?: "neutral" | "normal" | "pathology";
                } => x !== null
              );
          } else if (Array.isArray(rec.series) && rec.series.length > 0) {
            const firstSeries = rec.series[0] as { points?: unknown } | undefined;
            if (Array.isArray(firstSeries?.points)) {
              normalizedItems = firstSeries.points
                .map((pt) => {
                  if (!pt || typeof pt !== "object") return null;
                  const obj = pt as Record<string, unknown>;
                  const label = typeof obj.x === "string" ? obj.x.trim() : "";
                  const value = Number(obj.y);
                  if (!label || !Number.isFinite(value)) return null;
                  return { label, value };
                })
                .filter((x): x is { label: string; value: number } => x !== null);
            }
          }
          if (normalizedItems.length >= 2) {
            valid.push({
              t: "data_chart",
              ...(typeof rec.title === "string" && rec.title.trim()
                ? { title: rec.title.trim() }
                : {}),
              chartType,
              unit,
              items: normalizedItems,
            });
          } else {
            valid.push({
              t: "data_chart",
              ...(typeof rec.title === "string" && rec.title.trim()
                ? { title: rec.title.trim() }
                : {}),
              chartType,
              unit,
              items: normalizedItems,
            });
          }
          break;
        }
      }
    }
  }
  if (valid.length === 0) {
    valid.push({ t: "title", text: fallbackTitle, tone: "normal" });
  }
  const hasRichContent = valid.some((op) => op.t !== "title");
  if (!hasRichContent && fallbackBullets.length > 0) {
    valid.push({
      t: "bullets",
      heading: "Key Takeaways",
      items: fallbackBullets.slice(0, 4),
      tone: "normal",
    });
  }
  return valid.slice(0, 6);
}

interface RawTeachingCueDraft {
  id: string;
  spokenText: string;
  stageMode: LecturerCueStageMode;
  gesture: DoctorGestureKind;
  focusTarget?: string;
  thoughtBubble?: ThoughtWidgetSpec;
  revealOpIndices?: number[];
  socraticCheckIn?: SocraticCheckInSpec;
  pdfQuote?: string;
}

export interface PreviousBeatLedgerEntry {
  sectionIndex: number;
  title: string;
  summary: string;
  firstSentence?: string;
  lastSentence?: string;
  coveredTopics?: string[];
  lastHeardClaim?: string;
  openQuestion?: string;
  introducedTerms?: string[];
}

function sanitizeAndGuardNarrativeContinuity(
  cues: RawTeachingCueDraft[],
  sectionIndex: number,
  isFinalBeat = false
): RawTeachingCueDraft[] {
  return cues.map((cue, idx) => {
    const text = stripLecturerBoilerplate(cue.spokenText, {
      sectionIndex: sectionIndex === 0 && idx === 0 ? 0 : 1,
      isFinalBeat: isFinalBeat && idx === cues.length - 1,
      afterCheckIn: idx > 0 && Boolean(cues[idx - 1].socraticCheckIn),
    });
    const safeText = text.length >= 12 ? text : cue.spokenText.trim();
    return safeText === cue.spokenText ? cue : { ...cue, spokenText: safeText };
  });
}

function sanitizeTeachingCues(params: {
  rawCues: unknown;
  sectionIndex: number;
  boardOpsCount: number;
  fallbackNarration: string;
  fallbackThought?: ThoughtWidgetSpec;
  hasExhibit: boolean;
  hasQuiz: boolean;
}): RawTeachingCueDraft[] {
  const {
    rawCues,
    sectionIndex,
    boardOpsCount,
    fallbackNarration,
    fallbackThought,
    hasExhibit,
    hasQuiz,
  } = params;

  const cleaned: RawTeachingCueDraft[] = [];
  if (Array.isArray(rawCues)) {
    for (let i = 0; i < Math.min(rawCues.length, 10); i++) {
      const rec =
        rawCues[i] && typeof rawCues[i] === "object"
          ? (rawCues[i] as Record<string, unknown>)
          : null;
      if (!rec) continue;
      const spokenText =
        typeof rec.spokenText === "string" ? rec.spokenText.trim().slice(0, 1200) : "";
      if (!spokenText) continue;

      const stageParsed = LecturerCueStageModeSchema.safeParse(rec.stageMode);
      const stageMode: LecturerCueStageMode = stageParsed.success
        ? stageParsed.data
        : "board_mode";

      const gestureParsed = DoctorGestureKindSchema.safeParse(rec.gesture);
      const gesture: DoctorGestureKind = gestureParsed.success
        ? gestureParsed.data
        : stageMode === "direct_talk"
          ? "podium_talk"
          : "point_board";

      const thoughtParsed = ThoughtWidgetSpecSchema.safeParse(rec.thoughtBubble);
      const socraticParsed = SocraticCheckInSpecSchema.safeParse(rec.socraticCheckIn);
      const safeSocratic = socraticParsed.success
        ? sanitizeSocraticCheckInSpec(socraticParsed.data)
        : undefined;

      const revealOpIndices = Array.isArray(rec.revealOpIndices)
        ? rec.revealOpIndices
            .map((n) => Number(n))
            .filter((n) => Number.isInteger(n) && n >= 0 && n < Math.max(1, boardOpsCount))
        : undefined;

      const focusTarget =
        typeof rec.focusTarget === "string" && rec.focusTarget.trim()
          ? rec.focusTarget.trim().slice(0, 80)
          : stageMode === "direct_talk"
            ? `beat-${sectionIndex}`
            : `board-${sectionIndex}`;

      const pdfQuote =
        typeof rec.pdfQuote === "string" && rec.pdfQuote.trim()
          ? rec.pdfQuote.trim().slice(0, 240)
          : undefined;

      cleaned.push({
        id:
          typeof rec.id === "string" && rec.id.trim()
            ? rec.id.trim().slice(0, 64)
            : `cue-${sectionIndex}-${cleaned.length}`,
        spokenText,
        stageMode,
        gesture,
        focusTarget,
        thoughtBubble: thoughtParsed.success ? thoughtParsed.data : undefined,
        revealOpIndices: revealOpIndices?.length ? revealOpIndices : undefined,
        socraticCheckIn: safeSocratic,
        pdfQuote,
      });
    }
  }

  if (cleaned.length > 0) return cleaned;

  // Fallback synthesis if an older model omits teachingCues
  const sentences = fallbackNarration
    .split(/(?<=[.!?؟])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length <= 1) {
    return [
      {
        id: `cue-${sectionIndex}-0`,
        spokenText: fallbackNarration.trim() || `Let's unpack this concept.`,
        stageMode: "direct_talk",
        gesture: fallbackThought ? "thinking_bubble" : "podium_talk",
        focusTarget: `beat-${sectionIndex}`,
        thoughtBubble: fallbackThought,
      },
    ];
  }

  const opening = sentences[0];
  const mid = sentences.slice(1, Math.max(2, sentences.length - 1)).join(" ");
  const closing = sentences.length > 2 ? sentences[sentences.length - 1] : "";

  const result: RawTeachingCueDraft[] = [
    {
      id: `cue-${sectionIndex}-0`,
      spokenText: opening,
      stageMode: "direct_talk",
      gesture: fallbackThought ? "thinking_bubble" : "podium_talk",
      focusTarget: `beat-${sectionIndex}`,
      thoughtBubble: fallbackThought,
    },
    {
      id: `cue-${sectionIndex}-1`,
      spokenText: mid,
      stageMode: "board_mode",
      gesture: "point_board",
      focusTarget: `board-${sectionIndex}`,
      revealOpIndices: Array.from({ length: boardOpsCount }, (_, idx) => idx),
    },
  ];
  if (closing) {
    result.push({
      id: `cue-${sectionIndex}-2`,
      spokenText: closing,
      stageMode: hasExhibit || hasQuiz ? "board_mode" : "direct_talk",
      gesture: hasQuiz ? "ask_student" : hasExhibit ? "perch_card" : "podium_talk",
      focusTarget: hasQuiz
        ? `quiz-${sectionIndex}`
        : hasExhibit
          ? `exhibit-${sectionIndex}`
          : `beat-${sectionIndex}`,
    });
  }
  return result;
}

function buildDirectorTrackFromTeachingCues(params: {
  teachingCues: TeachingCue[];
  totalDurationMs: number;
  sectionIndex: number;
}): DirectorCueKeyframe[] {
  const { teachingCues, totalDurationMs, sectionIndex } = params;
  const safeTotal = Math.max(1000, totalDurationMs);
  return teachingCues.map((cue) => ({
    atFraction: Math.max(0, Math.min(0.99, cue.startMs / safeTotal)),
    shot: cue.socraticCheckIn
      ? "checkpoint_stage"
      : cue.stageMode === "direct_talk"
        ? cue.thoughtBubble
          ? "thought_idea"
          : "doctor_closeup"
        : cue.focusTarget?.startsWith("exhibit-")
          ? "exhibit_spotlight"
          : cue.focusTarget?.startsWith("quiz-")
            ? "checkpoint_stage"
            : "board_focus",
    gesture: cue.gesture,
    focusTarget: cue.focusTarget || `board-${sectionIndex}`,
    thoughtText: cue.thoughtBubble?.insight,
  }));
}

export async function compileLectureSection(params: {
  lessonBoardId: string;
  sectionIndex: number;
  outlineItem: LectureOutlineItem;
  masterOutline?: LectureOutlineItem[];
  previousBeatsLedger?: PreviousBeatLedgerEntry[];
  bookTitle: string;
  scope: LectureScope;
  language: StudyLanguage;
  arabicDialect?: ArabicDialect;
  voiceId: string;
  preferredModel?: string;
  segments: SegmentSnippet[];
  professorFlags?: Partial<ProfessorFeatureFlags>;
}): Promise<{ section: LectureSectionSpec; ttsModel?: string }> {
  const {
    lessonBoardId,
    sectionIndex,
    outlineItem,
    masterOutline = [],
    previousBeatsLedger = [],
    bookTitle,
    scope,
    language,
    arabicDialect = "egyptian",
    voiceId,
    preferredModel,
    segments,
    professorFlags: flagOverrides,
  } = params;

  const startedAt = Date.now();
  const TOTAL_BUDGET_MS = 52_000;
  const safeVoiceId = resolveProfessorVoiceId(voiceId);
  const clampedAnchor = clampPageToScope(outlineItem.pageAnchor, scope);
  const context = buildCanonicalSegmentContext(segments, clampedAnchor, scope);
  const totalBeats = masterOutline.length || Math.max(1, sectionIndex + 1);
  const isFirstBeat = sectionIndex === 0;
  const isLastBeat = masterOutline.length > 0 && sectionIndex === masterOutline.length - 1;

  const masterRoadmapText =
    masterOutline.length > 0
      ? masterOutline
          .map(
            (o) =>
              `  Beat ${o.sectionIndex + 1} (p.${o.pageAnchor}, ${o.clinicalPhase}): ${o.title}` +
              (o.mustTeach?.length ? ` | OWNS: ${o.mustTeach.join(", ")}` : "")
          )
          .join("\n")
      : "";

  const previousLedgerText =
    previousBeatsLedger.length > 0
      ? previousBeatsLedger
          .map(
            (b) =>
              `  Beat ${b.sectionIndex + 1} ("${b.title}") already taught: ${b.summary}` +
              (b.coveredTopics?.length ? ` [${b.coveredTopics.join("; ")}]` : "") +
              (b.firstSentence ? ` | Opened with (DO NOT REPEAT): "${b.firstSentence}"` : "") +
              (b.lastHeardClaim ? ` | Last claim: "${b.lastHeardClaim}"` : "") +
              (b.openQuestion ? ` | Open question: "${b.openQuestion}"` : "") +
              (b.introducedTerms?.length ? ` | Terms already introduced: ${b.introducedTerms.join(", ")}` : "") +
              (b.lastSentence ? ` | Ended with: "${b.lastSentence}"` : "")
          )
          .join("\n")
      : "";
  const openingAngle = getOpeningAngleForBeat(sectionIndex);

  const prompt = [
    `You are Dr. Ascleon, a deeply experienced senior attending physician teaching hospital residents Beat ${sectionIndex + 1} of ${totalBeats}: "${outlineItem.title}" (phase: ${outlineItem.clinicalPhase}, anchor page: ${clampedAnchor}) from "${bookTitle}".`,
    buildBilingualLanguageDirective(language, arabicDialect),
    masterRoadmapText ? `FULL LECTURE ROADMAP (command the whole arc):\n${masterRoadmapText}` : "",
    previousLedgerText
      ? `ALREADY COVERED IN PREVIOUS BEATS (DO NOT REPEAT OR RE-TEACH):\n${previousLedgerText}`
      : "",
    outlineItem.mustTeach?.length
      ? `THIS BEAT EXCLUSIVELY OWNS: ${outlineItem.mustTeach.join(", ")}.`
      : "",
    outlineItem.forbiddenDuplicates?.length
      ? `FORBIDDEN DUPLICATES (covered elsewhere): ${outlineItem.forbiddenDuplicates.join(", ")}.`
      : "",
    `5-DIMENSION DEEP ATTENDING MASTERY (NEVER PARAPHRASE OR SUMMARIZE SUPERFICIALLY):`,
    `- TIER 1 (Strict Source Accuracy): Every cutoff, score, threshold, drug, and guideline recommendation drawn from pages ${scope.startPage}..${scope.endPage} below MUST match the source pages accurately.`,
    `- TIER 2 (Authorized Clinical Depth): Never stay stuck rephrasing textbook sentences! Deepen this exact topic across 5 dimensions:`,
    `  1. **Causal First-Principles ("Why A -> B -> C")**: Explain *why* each clinical sign, lab rise, or hemodynamic shift occurs physiologically.`,
    `  2. **Classic Case Vignette**: Anchor the beat in a concrete bedside patient scenario.`,
    `  3. **Atypical / Twisted Presentation ("atypicalTwist")**: Give 1 realistic masked or disguised scenario (e.g., elderly, diabetic, pregnant, immunocompromised, or silent presentation that tricks juniors). If this clinical twist goes beyond the literal text on the page, briefly signpost it naturally aloud (e.g., "وخلي بالك، دي نقطة إكلينيكية مهمة بره السطر المكتوب في الصفحة..." / "وَأُضِيفُ هُنَا مَلحُوظَةً سَرِيرِيَّةً مُهِمَّةً تُكَمِّلُ مَا فِي الصَّفحَةِ..."). NEVER contradict the book's numbers or drift into a different disease topic from other pages.`,
    `  4. **Differential Discriminator ("differentialDiscriminator")**: Name the single bedside clue or test that separates the top look-alike diagnoses.`,
    `  5. **Board Exam Trap ("examTrap")**: Expose the exact phrasing trap examiners use and why the #1 distractor is wrong. Make quizSpec and socraticCheckIn mini-vignette reasoning questions, never trivial recall definitions.`,
    `CONTINUITY, OPENING VARIETY & GREETING/OUTRO CONTRACT (STRICT):`,
    `- REQUIRED OPENING ANGLE FOR THIS BEAT: ${openingAngle}`,
    `- BANNED REPETITIVE OPENERS: NEVER open with "Imagine this", "Picture this", "Let's imagine", "Let's picture", "تخيل معايا", "تخيل معي", "تصور معايا", or "تَخَيَّلْ". Do NOT reuse any opening line shown in ALREADY COVERED above.`,
    isFirstBeat
      ? `- Beat 1 of ${totalBeats}: Open cue 0 in "direct_talk" mode with a sharp, realistic bedside case hook or high-stakes clinical question. Do NOT give a lecture wrap-up or closing outro at the end of Beat 1!`
      : `- Beat ${sectionIndex + 1} of ${totalBeats}: NO greeting ("أهلاً", "Welcome", etc.)! Bridge directly from the previous beat's last idea (${outlineItem.openingBridge || "continue naturally mid-rounds"}).`,
    isLastBeat
      ? `- This IS the final beat: close smoothly with a concise senior-attending wrap-up connecting all beats.`
      : `- This is NOT the final beat: NEVER say "now you're ready to handle any case" or any closing outro! Hand off cleanly to Beat ${sectionIndex + 2} (${outlineItem.closingHandoff || "bridge smoothly to the next step"}).`,
    `- CONNECTED-THOUGHT SPOKEN DELIVERY: Write spokenText as one cohesive spoken explanation, never announcing headings/slide labels ("Beat 2:", "Section 1:"), never reading Markdown/table punctuation, and avoiding artificial verbal tics or routine fake praise.`,
    `DYNAMIC STAGE CHOREOGRAPHY (teachingCues — typically 4 to 6 cohesive cues):`,
    `- Break your explanation into ordered atomic teachingCues:`,
    `  * "direct_talk": Speaking face-to-face (hooks, pathophysiology intuition, mental models, warnings/traps, Socratic check-ins). Add a concise "thoughtBubble" ({label, insight, tone}) on key mental-model or trap cues.`,
    `  * "board_mode": Actively walking through the whiteboard/exhibit. Set "revealOpIndices" to the 0-based indices of boardOps that match what you are explaining RIGHT THEN so the board stays visible and reveals in lockstep with your voice.`,
    `- Include a short verbatim "pdfQuote" from the anchor page when referencing a specific guideline/table/line so the PDF pane can highlight it.`,
    `- When including a "socraticCheckIn":`,
    `  * Put the FULL clinical scenario and question inside that cue's "spokenText" (the UI pauses AFTER spokenText ends so the resident hears the entire case first!).`,
    `  * Populate options (2-3 crisp choices), correctIndex (0-based), expectedInsight, feedbackCorrect (affirm why), feedbackIncorrect (address the trap), and feedbackSkip (neutral bridge, NEVER fake praise!).`,
    `  * CRITICAL: The cue IMMEDIATELY AFTER a socraticCheckIn MUST NOT assume the user answered correctly (NEVER start with "ممتاز! أكيد لأ!" or "Great job!"). Begin neutrally explaining the reasoning.`,
    `- Set "focusTarget" to "board-${sectionIndex}", "exhibit-${sectionIndex}", "chart-${sectionIndex}", "quiz-${sectionIndex}", or "beat-${sectionIndex}".`,
    `- ZERO UNUSED ASSETS RULE (CRITICAL): Every exhibit, chartSpec, and quizSpec you emit MUST be explicitly referenced by at least one teachingCue's "focusTarget" AND discussed aloud in that cue's spokenText. Do NOT emit a chartSpec or exhibit that the narration never points to or explains.`,
    `- Populate "narrationScript" with the full concatenation of all cue spokenTexts.`,
    `WHITEBOARD VISUAL DENSITY BUDGET (ZERO CLIPPING / ZERO OVERLAP):`,
    language === "mixed"
      ? `- MIX MODE BOARD TERMINOLOGY: In boardOps, exhibitCallouts, explanationCard, and thoughtWidget, keep all medical diagnoses, clinical signs, drugs, anatomical structures, scores, and lab thresholds in crisp English (e.g., "Sudden tearing chest pain", "Aortic dissection", "CT angiography"). Never translate clinical terms into formal MSA Arabic on the board.`
      : "",
    `- Provide 2 to 4 crisp, uncluttered boardOps starting with a "title" op.`,
    `- Keep flowchart step labels <= 6 words and subtitles <= 8 words; keep compare cells <= 6 words; keep bullet items <= 10 words.`,
    `- NEVER include concepts belonging to other beats on this beat's whiteboard.`,
    `- In explanationCard, provide a crisp clinical summary, 3 to 5 high-yield bullets, and katexFormulas if thresholds/equations apply.`,
    `- Keep clinical math expressions cleanly written (e.g., "PaO2 < 92%", "BP <= 60 mmHg", "CRP 20–100 mg/L").`,
    `- Choose exhibitKind ("concept_infographic" | "analogy_comic" | "layered_illustration" | "clinical_chart" | "pdf_figure" | "whiteboard"). STRONGLY prefer "concept_infographic" (a clean NotebookLM-style summary infographic with 3-5 short English labels) or "analogy_comic" on core beats so the canvas is visually unforgettable — rotate kinds across beats! Always provide a rich "visualPrompt" and 2-5 "exhibitCallouts" (xPct, yPct, label, detail, tone).`,
    `- Whenever the source pages contain numeric comparisons, cutoffs, stages, timelines, or probabilities, ALSO populate "chartSpec" ({ chartType: "bar" | "line", yLabel, series: [{ label, value, tone }], takeaway }) so the canvas renders an interactive quantitative chart alongside the board.`,
    `- Include quizSpec (2 to 4 options) on recall_check beats (and optionally key clinical_pearl beats).`,
    `- Populate explanationCard.atypicalTwist, explanationCard.differentialDiscriminator, and explanationCard.examTrap whenever applicable (keep each punchy and high-yield, <= 2 lines).`,
    `- Include at most 2 highYieldSuggestions strictly grounded in Gold Standards on these pages.`,
    `- Optionally emit structured "claims" (subject, relation, statement, qualifiers, negation, exception, alternatives, verbatim quote, pageNumber). Preserve every clinical qualifier, exception, and conditional alternative intact (never collapse conditional options into a slash-separated list).`,
    `Source Material (pages ${scope.startPage}-${scope.endPage}):\n${context}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const { data } = await callStructuredJson<{
    narrationScript: string;
    explanationCard: { summary: string; bullets: string[]; katexFormulas?: string[] };
    boardOps: BoardOp[];
    thoughtWidget?: ThoughtWidgetSpec;
    exhibitKind?: ExhibitKindV3;
    visualPrompt?: string;
    exhibitCallouts?: LayeredExhibitCallout[];
    chartSpec?: InfographicChartSpec;
    teachingCues: RawTeachingCueDraft[];
    rawClaims?: unknown;
    quizSpec?: { question: string; options: string[]; correctIndex: number; rationale: string };
    highYieldSuggestions: Array<{ pageNumber: number; quote: string; noteText: string }>;
  }>({
    prompt,
    schema: SECTION_JSON_SCHEMA,
    timeoutMs: 14_000,
    totalTimeoutMs: 42_000,
    reasoningTier: "deep",
    validate: (raw: unknown) => {
      const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
      if (!obj || typeof obj.narrationScript !== "string") {
        throw new Error("Invalid section compiler output");
      }

      const cardParsed = ExplanationCardSpecSchema.safeParse(obj.explanationCard);
      const explanationCard = cardParsed.success
        ? cardParsed.data
        : {
            summary: obj.narrationScript.slice(0, 240),
            bullets: [outlineItem.title],
          };

      const thoughtParsed = ThoughtWidgetSpecSchema.safeParse(obj.thoughtWidget);
      const thoughtWidget = thoughtParsed.success ? thoughtParsed.data : undefined;

      const validExhibitKinds = new Set<ExhibitKindV3>([
        "whiteboard",
        "pdf_figure",
        "concept_infographic",
        "layered_illustration",
        "analogy_comic",
        "clinical_chart",
      ]);
      const exhibitKind: ExhibitKindV3 =
        typeof obj.exhibitKind === "string" &&
        validExhibitKinds.has(obj.exhibitKind as ExhibitKindV3)
          ? (obj.exhibitKind as ExhibitKindV3)
          : sectionIndex % 2 === 0
            ? "concept_infographic"
            : "analogy_comic";

      let chartSpec: InfographicChartSpec | undefined;
      if (obj.chartSpec && typeof obj.chartSpec === "object") {
        const rawChart = obj.chartSpec as Record<string, unknown>;
        if (Array.isArray(rawChart.series) && rawChart.series.length >= 2) {
          const validSeries = rawChart.series
            .slice(0, 7)
            .map((entry) => {
              const e = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : null;
              if (!e || typeof e.label !== "string" || !Number.isFinite(Number(e.value))) return null;
              const tone: "neutral" | "normal" | "pathology" =
                e.tone === "normal" || e.tone === "pathology" ? e.tone : "neutral";
              return { label: e.label.trim().slice(0, 28), value: Number(e.value), tone };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
          if (validSeries.length >= 2) {
            chartSpec = {
              chartType: rawChart.chartType === "line" ? "line" : "bar",
              yLabel: typeof rawChart.yLabel === "string" ? rawChart.yLabel.trim().slice(0, 32) : undefined,
              series: validSeries,
              takeaway: typeof rawChart.takeaway === "string" ? rawChart.takeaway.trim().slice(0, 180) : undefined,
            };
          }
        }
      }

      const visualPrompt =
        typeof obj.visualPrompt === "string" && obj.visualPrompt.trim()
          ? obj.visualPrompt.trim().slice(0, 600)
          : undefined;

      const quizParsed = QuizCheckpointSpecSchema.safeParse(obj.quizSpec);
      const quizSpec = quizParsed.success
        ? sanitizeQuizCheckpointSpec(quizParsed.data)
        : undefined;

      const boardOps = sanitizeBoardOps(obj.boardOps, outlineItem.title, explanationCard.bullets);
      const rawTeachingCues = sanitizeTeachingCues({
        rawCues: obj.teachingCues,
        sectionIndex,
        boardOpsCount: boardOps.length,
        fallbackNarration: obj.narrationScript.trim(),
        fallbackThought: thoughtWidget,
        hasExhibit: exhibitKind !== "whiteboard",
        hasQuiz: Boolean(quizSpec),
      });

      // Prune unreferenced orphan chart/quiz assets so the canvas only contains taught material
      const targetedSet = new Set(
        rawTeachingCues.map((c) => c.focusTarget).filter((t): t is string => Boolean(t))
      );
      const effectiveChartSpec =
        chartSpec && targetedSet.has(`chart-${sectionIndex}`) ? chartSpec : undefined;
      const effectiveQuizSpec =
        quizSpec &&
        (targetedSet.has(`quiz-${sectionIndex}`) ||
          outlineItem.clinicalPhase === "recall_check")
          ? quizSpec
          : undefined;

      const rawSuggestions = Array.isArray(obj.highYieldSuggestions)
        ? obj.highYieldSuggestions
        : [];
      const highYieldSuggestions = rawSuggestions
        .map((sRaw: unknown) => {
          const s = sRaw && typeof sRaw === "object" ? (sRaw as Record<string, unknown>) : {};
          const clampedPage = clampPageToScope(
            Number(s.pageNumber) || clampedAnchor,
            scope
          );
          const parsed = HighYieldSuggestionSchema.safeParse({
            pageNumber: clampedPage,
            quote: s.quote,
            noteText: s.noteText,
          });
          return parsed.success ? parsed.data : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .slice(0, MAX_HIGH_YIELD_PER_SECTION);

      const joinedNarration = rawTeachingCues.map((c) => c.spokenText).join(" ").trim();
      return {
        narrationScript: (joinedNarration || obj.narrationScript.trim()).slice(0, 6000),
        explanationCard,
        boardOps,
        thoughtWidget,
        exhibitKind,
        visualPrompt,
        exhibitCallouts: sanitizeExhibitCallouts(obj.exhibitCallouts),
        chartSpec: effectiveChartSpec,
        teachingCues: rawTeachingCues,
        rawClaims: obj.claims,
        quizSpec: effectiveQuizSpec,
        highYieldSuggestions,
      };
    },
  });

  // Launch NotebookLM-style infographic / comic generation ONLY when a teachingCue actually references it
  // (prevents wasting budget or leaving unused orphan visuals on the canvas).
  const resolvedExhibitKind = data.exhibitKind ?? "concept_infographic";
  const exhibitIsReferenced = data.teachingCues.some(
    (c) => c.focusTarget === `exhibit-${sectionIndex}`
  );
  const scopeHashFallback = `${scope.type}-${scope.startPage}-${scope.endPage}`;
  const earlyExhibitBudgetMs = Math.max(
    6_000,
    Math.min(20_000, TOTAL_BUDGET_MS - (Date.now() - startedAt) - 3_000)
  );
  const exhibitPromise: Promise<LayeredExhibitPayload | undefined> =
    exhibitIsReferenced && resolvedExhibitKind !== "whiteboard"
      ? (() => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          return Promise.race([
            buildLayeredExhibitForBeat({
              scopeHash: scopeHashFallback,
              sectionIndex,
              title: outlineItem.title,
              exhibitKind: resolvedExhibitKind,
              visualPrompt: data.visualPrompt || data.explanationCard.summary,
              callouts: data.exhibitCallouts || [],
              sourceText: context,
              timeoutMs: earlyExhibitBudgetMs,
            }).catch((): LayeredExhibitPayload | undefined => undefined),
            new Promise<undefined>((resolve) => {
              timer = setTimeout(() => resolve(undefined), earlyExhibitBudgetMs);
            }),
          ]).finally(() => {
            if (timer) clearTimeout(timer);
          });
        })()
      : Promise.resolve(undefined);

  // Bilingual gate per cue (rewrites only cues that drifted from the chosen language/dialect)
  const remainingForRewrite = TOTAL_BUDGET_MS - (Date.now() - startedAt);
  const bilingualCues =
    remainingForRewrite > 18_000
      ? await Promise.all(
          data.teachingCues.map(async (cue) => {
            if (!needsBilingualRewrite(cue.spokenText, language, arabicDialect)) return cue;
            const rewrittenText = await ensureEgyptianBilingualNarration({
              narrationScript: cue.spokenText,
              language,
              arabicDialect,
              beatTitle: outlineItem.title,
            });
            return { ...cue, spokenText: rewrittenText };
          })
        )
      : data.teachingCues;
  const profFlags = resolveProfessorFeatureFlags(flagOverrides);
  // Pre-TTS deterministic QA gate: strips rogue greetings on Beat 2+, heading announcements & fake praise after check-ins
  const rewrittenCues = profFlags.professorVoiceV2
    ? sanitizeAndGuardNarrativeContinuity(bilingualCues, sectionIndex, isLastBeat)
    : bilingualCues;
  const finalNarration = rewrittenCues.map((c) => c.spokenText).join(" ").trim();

  const remainingForMedia = TOTAL_BUDGET_MS - (Date.now() - startedAt) - 2_000;
  const ttsBudgetMs = Math.min(20_000, remainingForMedia);

  // Single-pass synthesis per beat for consistent professor timbre, natural prosody across cues,
  // and bounded latency inside the 60s serverless limit. When provider timestamps or PCM pause
  // alignment are returned, consume them directly instead of guessed word proportions.
  const audioPromise =
    remainingForMedia >= 6_000
      ? synthesizeLecturerBeatAudio({
          lessonId: lessonBoardId,
          sectionIndex,
          narration: finalNarration,
          language,
          arabicDialect,
          voiceId: safeVoiceId,
          preferredModel,
          strictPin: Boolean(preferredModel),
          timeoutMs: ttsBudgetMs,
          useVoiceV2: profFlags.professorVoiceV2,
          ...(profFlags.professorPreciseTiming
            ? {
                cueIds: rewrittenCues.map((c) => c.id),
                cueTexts: rewrittenCues.map((c) => c.spokenText),
              }
            : {}),
        })
          .then((single) => ({
            ...single,
            cueTimings:
              single.cueAnchorMap?.cues.length === rewrittenCues.length
                ? single.cueAnchorMap.cues.map((c) => ({
                    startMs: c.startMs,
                    endMs: c.endMs,
                  }))
                : (null as Array<{ startMs: number; endMs: number }> | null),
          }))
          .catch((singleErr) => {
            console.warn(
              `[Lecturer] Single-pass TTS failed for section ${sectionIndex}:`,
              singleErr instanceof Error ? singleErr.message : singleErr
            );
            return null;
          })
      : Promise.resolve(null);

  const [audioOutcome, layeredExhibit] = await Promise.all([
    audioPromise,
    exhibitPromise,
  ]);

  let audioUrl: string | undefined;
  let ttsModel: string | undefined;
  let audioDurationMs = 0;

  const estimatedCueDurations = rewrittenCues.map((c) =>
    Math.max(2500, Math.round((c.spokenText.split(/\s+/).filter(Boolean).length / 2.2) * 1000))
  );
  const estimatedTotalMs = estimatedCueDurations.reduce((a, b) => a + b, 0);

  let measuredTeachingCues: TeachingCue[];
  if (audioOutcome && Array.isArray(audioOutcome.cueTimings) && audioOutcome.cueTimings.length === rewrittenCues.length) {
    audioUrl = audioOutcome.audioUrl;
    audioDurationMs = audioOutcome.audioDurationMs;
    ttsModel = audioOutcome.model;
    measuredTeachingCues = rewrittenCues.map((cue, idx) => ({
      ...cue,
      startMs: audioOutcome.cueTimings![idx].startMs,
      endMs: audioOutcome.cueTimings![idx].endMs,
    }));
  } else {
    if (audioOutcome) {
      audioUrl = audioOutcome.audioUrl;
      audioDurationMs = audioOutcome.audioDurationMs;
      ttsModel = audioOutcome.model;
    } else {
      audioDurationMs = Math.max(6000, estimatedTotalMs);
    }
    const scale = estimatedTotalMs > 0 ? audioDurationMs / estimatedTotalMs : 1;
    let cursorMs = 0;
    measuredTeachingCues = rewrittenCues.map((cue, idx) => {
      const isLast = idx === rewrittenCues.length - 1;
      const slice = isLast
        ? Math.max(500, audioDurationMs - cursorMs)
        : Math.max(500, Math.round(estimatedCueDurations[idx] * scale));
      const startMs = cursorMs;
      const endMs = Math.min(audioDurationMs, startMs + slice);
      cursorMs = endMs;
      return { ...cue, startMs, endMs };
    });
  }

  const syncedCues: LectureCue[] = measuredTeachingCues.map((cue, idx) => ({
    segmentId: `sec-${sectionIndex}-cue-${idx}`,
    nodeId: cue.focusTarget || `board-${sectionIndex}`,
    text: cue.spokenText,
    startMs: cue.startMs,
    endMs: cue.endMs,
  }));

  const directorTrack = buildDirectorTrackFromTeachingCues({
    teachingCues: measuredTeachingCues,
    totalDurationMs: audioDurationMs,
    sectionIndex,
  });

  const measuredConfidence = audioOutcome?.cueAnchorMap?.confidence;
  const timedCues: TeachingCue[] = measuredConfidence
    ? measuredTeachingCues.map((cue) => ({ ...cue, timingConfidence: measuredConfidence }))
    : measuredTeachingCues;

  const derivedIntegrity = deriveSectionClaimsAndEvidence({
    sectionIndex,
    pageAnchor: clampedAnchor,
    scope,
    segments,
    boardOps: data.boardOps,
    explanationCard: data.explanationCard,
    teachingCues: timedCues,
    highYieldSuggestions: data.highYieldSuggestions,
    rawClaims: data.rawClaims,
    clinicalPhase: outlineItem.clinicalPhase,
    layeredExhibit,
    quizSpec: data.quizSpec,
    title: outlineItem.title,
  });

  const baseSection: LectureSectionSpec = {
    sectionIndex,
    title: outlineItem.title,
    clinicalPhase: outlineItem.clinicalPhase,
    pageAnchor: clampedAnchor,
    narrationScript: finalNarration,
    explanationCard: data.explanationCard,
    boardOps: data.boardOps,
    thoughtWidget: data.thoughtWidget,
    exhibitKind: layeredExhibit ? resolvedExhibitKind : "whiteboard",
    visualPrompt: data.visualPrompt,
    layeredExhibit,
    chartSpec: data.chartSpec,
    directorTrack,
    teachingCues: derivedIntegrity.teachingCues,
    professorClaims: derivedIntegrity.claims,
    professorEvidence: derivedIntegrity.evidence,
    quizSpec: data.quizSpec,
    highYieldSuggestions: data.highYieldSuggestions,
    audioUrl,
    audioDurationMs,
    audioStatus: audioUrl ? "ready" : "failed",
    cues: syncedCues,
    status: "ready",
    ...(audioOutcome?.cueAnchorMap ? { cueAnchorMap: audioOutcome.cueAnchorMap } : {}),
    timingProvenance: audioOutcome?.timingProvenance ?? "estimated",
    ...(audioOutcome
      ? {
          voiceProfileMeta: {
            provider: audioOutcome.provider || "gemini",
            model: audioOutcome.model,
            voiceId: audioOutcome.voiceId,
            language,
            arabicDialect,
            ...(audioOutcome.fallbackReason ? { fallbackReason: audioOutcome.fallbackReason } : {}),
          },
        }
      : {}),
  };

  const claimReport = validateTeachingClaims({
    claims: derivedIntegrity.claims,
    evidence: derivedIntegrity.evidence,
    surfaces: collectSectionClaimSurfaces(baseSection),
  });
  const section = sanitizeSectionWithClaimGuard(baseSection, claimReport);

  return { section, ttsModel };
}

const DETOUR_JSON_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    summary: { type: "string" },
    boardOps: { type: "array", items: { type: "object" } },
  },
  required: ["title", "summary"],
};

export async function compileTextDetour(params: {
  question: string;
  beatTitle: string;
  beatSummary: string;
  pageText: string;
  language: StudyLanguage;
  arabicDialect?: ArabicDialect;
  parentSectionIndex: number;
}): Promise<DetourNodeRecord> {
  const {
    question,
    beatTitle,
    beatSummary,
    pageText,
    language,
    arabicDialect = "egyptian",
    parentSectionIndex,
  } = params;

  const prompt = [
    `A medical student interrupted the lecture during "${beatTitle}" (${beatSummary}) to ask: "${question}".`,
    buildBilingualLanguageDirective(language, arabicDialect),
    `Give a crisp, clinically accurate answer with optional whiteboard ops (no raster images).`,
    pageText ? `Reference Page Context:\n${pageText.slice(0, 2000)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const { data } = await callStructuredJson<{
    title: string;
    summary: string;
    boardOps?: BoardOp[];
  }>({
    prompt,
    schema: DETOUR_JSON_SCHEMA,
    timeoutMs: 10_000,
    validate: (raw: unknown) => {
      const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
      if (!obj || typeof obj.summary !== "string") {
        throw new Error("Invalid detour output");
      }
      return {
        title: String(obj.title || question).trim().slice(0, 120),
        summary: obj.summary.trim().slice(0, 1500),
        boardOps: Array.isArray(obj.boardOps) ? sanitizeBoardOps(obj.boardOps, question) : undefined,
      };
    },
  });

  return {
    id: `detour-${parentSectionIndex}-${Date.now()}`,
    parentSectionIndex,
    question: question.trim(),
    title: data.title,
    summary: data.summary,
    boardOps: data.boardOps,
    createdAt: new Date().toISOString(),
  };
}
