import type { StudyLanguage } from "@/lib/language";
import { isGenericTopicTitle } from "@/lib/ai/rag/topic-resolution";
import { retrieveFromBookRAG } from "@/lib/ai/rag/book-rag-retriever";
import { callStructuredJson } from "@/lib/whiteboard/ai-client";
import type { BoardOp } from "@/types/lesson-board";
import {
  buildBilingualLanguageDirective,
  needsBilingualRewrite,
  resolveProfessorVoiceId,
  synthesizeLecturerBeatAudio,
} from "./bilingual-voice";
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
  ExplanationCardSpecSchema,
  HighYieldSuggestionSchema,
  QuizCheckpointSpecSchema,
  ThoughtWidgetSpecSchema,
  type ClinicalPhase,
  type DetourNodeRecord,
  type DirectorCueKeyframe,
  type ExhibitKindV3,
  type LayeredExhibitCallout,
  type LayeredExhibitPayload,
  type LectureCue,
  type LectureOutlineItem,
  type LectureScope,
  type LectureSectionSpec,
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

export const LECTURER_PIPELINE_VERSION = 3;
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
  for (const seg of segments) {
    if (seg && Number.isFinite(seg.pageNumber)) {
      segByPage.set(seg.pageNumber, seg);
    }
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
      matchedSeg = segments.find((s) => s.pageNumber >= pageAnchor) || segments[0];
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
  const ordered = [...(scoped.length > 0 ? scoped : segments)].sort((a, b) => {
    if (pageAnchor !== undefined) {
      const da = Math.abs(a.pageNumber - pageAnchor);
      const db = Math.abs(b.pageNumber - pageAnchor);
      if (da !== db) return da - db;
    }
    return a.pageNumber - b.pageNumber;
  });

  return ordered
    .slice(0, 8)
    .map((s) => {
      const headings = s.headings?.length ? ` [${s.headings.join(" / ")}]` : "";
      const entities = s.clinicalEntities?.length
        ? `\nClinical Entities: ${s.clinicalEntities.slice(0, 12).join(", ")}`
        : "";
      const gs = s.goldStandards?.length
        ? `\nGold Standards: ${s.goldStandards.slice(0, 8).join("; ")}`
        : "";
      const body = (s.content || "").slice(0, 1600);
      return `--- Page ${s.pageNumber}${headings} ---\n${body}${entities}${gs}`;
    })
    .join("\n\n");
}

const OUTLINE_JSON_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    objective: { type: "string" },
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
  segments: SegmentSnippet[];
  bookHeadings: string[];
}): Promise<{ title: string; objective: string; outline: LectureOutlineItem[] }> {
  const { bookId, bookTitle, scope, language, segments, bookHeadings } = params;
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
    `You are an experienced medical lecturer designing a focused ${targetBeatCount}-beat lecture outline from "${bookTitle}".`,
    `STRICT HARD SCOPE LOCK: Only cover content inside "${scope.topicTitle || "Study Range"}" (pages ${scope.startPage}..${scope.endPage}). Do NOT introduce concepts from outside these pages.`,
    `Book outline headings (for orientation only): ${headingsList || "None"}.`,
    buildBilingualLanguageDirective(language),
    `Never paraphrase the textbook sequentially. Structure beats as a clinical arc: case_hook -> mechanism -> clinical_pearl -> management -> recall_check.`,
    `Every pageAnchor MUST lie strictly within [${scope.startPage}, ${scope.endPage}].`,
    `Source Material:\n${canonicalContext}`,
  ].join("\n\n");

  const { data } = await callStructuredJson<{
    title: string;
    objective: string;
    outline: LectureOutlineItem[];
  }>({
    prompt,
    schema: OUTLINE_JSON_SCHEMA,
    timeoutMs: 25_000,
    validate: (raw: unknown) => {
      const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
      if (!obj || !Array.isArray(obj.outline) || obj.outline.length === 0) {
        throw new Error("Invalid lecture outline response");
      }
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
          return {
            sectionIndex: idx,
            title: String(item.title || `Beat ${idx + 1}`).trim().slice(0, 140),
            clinicalPhase: phase,
            pageAnchor,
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
      },
      required: ["summary", "bullets"],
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
          chartType: { type: "string", enum: ["bar", "line"] },
          yUnit: { type: "string" },
          series: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                points: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      x: { type: "string" },
                      y: { type: "number" },
                    },
                    required: ["x", "y"],
                  },
                },
              },
              required: ["name", "points"],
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
        "layered_illustration",
        "analogy_comic",
        "clinical_chart",
        "anatomy_3d",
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
  },
  required: ["narrationScript", "explanationCard", "boardOps"],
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
  beatTitle: string;
}): Promise<string> {
  const { narrationScript, language, beatTitle } = params;
  if (!needsBilingualRewrite(narrationScript, language)) {
    return narrationScript;
  }

  try {
    const { data } = await callStructuredJson<{ narrationScript: string }>({
      prompt: [
        `Rewrite the following medical lecture narration for "${beatTitle}" so it strictly obeys the Egyptian Arabic + English medical code-switching rules.`,
        buildBilingualLanguageDirective(language),
        `CRITICAL: Do NOT merely add an Arabic greeting. Every sentence frame, explanation, and reasoning step MUST be in natural Egyptian Arabic, keeping ONLY medical terms, drugs, labs, and anatomical names in English.`,
        `Original draft to rewrite:\n${narrationScript}`,
      ].join("\n\n"),
      schema: BILINGUAL_REWRITE_SCHEMA,
      timeoutMs: 14_000,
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

function sanitizeBoardOps(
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
        case "data_chart":
          if (Array.isArray(rec.series) && rec.series.length > 0) {
            valid.push(rec as unknown as BoardOp);
          }
          break;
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

export async function compileLectureSection(params: {
  lessonBoardId: string;
  sectionIndex: number;
  outlineItem: LectureOutlineItem;
  bookTitle: string;
  scope: LectureScope;
  language: StudyLanguage;
  voiceId: string;
  preferredModel?: string;
  segments: SegmentSnippet[];
}): Promise<{ section: LectureSectionSpec; ttsModel?: string }> {
  const {
    lessonBoardId,
    sectionIndex,
    outlineItem,
    bookTitle,
    scope,
    language,
    voiceId,
    preferredModel,
    segments,
  } = params;

  const safeVoiceId = resolveProfessorVoiceId(voiceId);
  const clampedAnchor = clampPageToScope(outlineItem.pageAnchor, scope);
  const context = buildCanonicalSegmentContext(segments, clampedAnchor, scope);

  const prompt = [
    `You are Dr. Ascleon, a senior attending physician and master clinical educator teaching Beat ${sectionIndex + 1}: "${outlineItem.title}" (phase: ${outlineItem.clinicalPhase}, anchor page: ${clampedAnchor}) from "${bookTitle}".`,
    `HARD SCOPE LOCK: Teach strictly from pages ${scope.startPage}..${scope.endPage} provided below. Never invent facts from other chapters.`,
    buildBilingualLanguageDirective(language),
    `Teaching & Output Rules:`,
    `1. Teach like a real bedside mentor — explain the "why" and "how", clinical traps, and diagnostic/management reasoning. NEVER read or paraphrase the textbook verbatim, and NEVER open with "In this section we will discuss...".`,
    sectionIndex === 0
      ? `2. This is Beat 1 (the opening hook). Open with a vivid, memorable clinical scenario or high-stakes bedside question from the source pages, then immediately anchor the core pathophysiology or diagnostic rule so the student is hooked and oriented.`
      : `2. Connect this beat smoothly to the clinical arc while staying laser-focused on the source pages.`,
    `3. Write narrationScript (120 to 190 words) strictly for natural spoken human voice: short rhythmic sentences, conversational transitions, and readable clinical units.`,
    `4. Provide 2 to 4 rich boardOps for the interactive whiteboard: start with a "title" op, then include at least one visual diagram op ("flow", "compare", "cycle", "timeline", "data_chart", or "formula"), plus "bullets" if helpful.`,
    `5. In explanationCard, provide a crisp clinical summary, 3 to 5 high-yield bullets, and katexFormulas if equations/thresholds apply.`,
    `6. In thoughtWidget, provide ONE short punchy floating intuition, exam trap, or pearl (label <= 30 chars, insight <= 150 chars) that pops out as a thought bubble above Dr. Ascleon.`,
    `7. Choose exhibitKind ("whiteboard" | "layered_illustration" | "analogy_comic" | "clinical_chart" | "pdf_figure" | "anatomy_3d") and provide a concise zero-text visualPrompt plus 2 to 4 exhibitCallouts ({xPct, yPct, label, detail, tone}) when exhibitKind !== "whiteboard" so accurate medical labels overlay cleanly on top of the visual.`,
    `8. Include quizSpec (2 to 4 options) on recall_check beats or whenever a quick clinical checkpoint locks in the concept.`,
    `9. Include at most 2 highYieldSuggestions strictly grounded in Gold Standards or exam-critical thresholds on these pages.`,
    `Source Material (pages ${scope.startPage}-${scope.endPage}):\n${context}`,
  ].join("\n\n");

  const { data } = await callStructuredJson<{
    narrationScript: string;
    explanationCard: { summary: string; bullets: string[]; katexFormulas?: string[] };
    boardOps: BoardOp[];
    thoughtWidget?: ThoughtWidgetSpec;
    exhibitKind?: ExhibitKindV3;
    visualPrompt?: string;
    exhibitCallouts?: LayeredExhibitCallout[];
    quizSpec?: { question: string; options: string[]; correctIndex: number; rationale: string };
    highYieldSuggestions: Array<{ pageNumber: number; quote: string; noteText: string }>;
  }>({
    prompt,
    schema: SECTION_JSON_SCHEMA,
    timeoutMs: 25_000,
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
        "layered_illustration",
        "analogy_comic",
        "clinical_chart",
        "anatomy_3d",
      ]);
      const exhibitKind: ExhibitKindV3 =
        typeof obj.exhibitKind === "string" &&
        validExhibitKinds.has(obj.exhibitKind as ExhibitKindV3)
          ? (obj.exhibitKind as ExhibitKindV3)
          : "whiteboard";

      const visualPrompt =
        typeof obj.visualPrompt === "string" && obj.visualPrompt.trim()
          ? obj.visualPrompt.trim().slice(0, 600)
          : undefined;

      const quizParsed = QuizCheckpointSpecSchema.safeParse(obj.quizSpec);
      const quizSpec = quizParsed.success
        ? {
            ...quizParsed.data,
            correctIndex: Math.min(
              quizParsed.data.correctIndex,
              Math.max(0, quizParsed.data.options.length - 1)
            ),
          }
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

      return {
        narrationScript: obj.narrationScript.trim().slice(0, 1800),
        explanationCard,
        boardOps: sanitizeBoardOps(obj.boardOps, outlineItem.title, explanationCard.bullets),
        thoughtWidget,
        exhibitKind,
        visualPrompt,
        exhibitCallouts: sanitizeExhibitCallouts(obj.exhibitCallouts),
        quizSpec,
        highYieldSuggestions,
      };
    },
  });

  const finalNarration = await ensureEgyptianBilingualNarration({
    narrationScript: data.narrationScript,
    language,
    beatTitle: outlineItem.title,
  });

  let audioUrl: string | undefined;
  let audioDurationMs = Math.max(
    6000,
    Math.round((finalNarration.split(/\s+/).filter(Boolean).length / 2.3) * 1000)
  );
  let ttsModel: string | undefined;

  const resolvedExhibitKind = data.exhibitKind ?? "whiteboard";
  const scopeHashFallback = `${scope.type}-${scope.startPage}-${scope.endPage}`;

  const [audioOutcome, layeredExhibit] = await Promise.all([
    synthesizeLecturerBeatAudio({
      lessonId: lessonBoardId,
      sectionIndex,
      narration: finalNarration,
      language,
      voiceId: safeVoiceId,
      preferredModel,
      strictPin: Boolean(preferredModel),
    }).catch((ttsErr) => {
      console.warn(
        `[Lecturer] TTS synthesis failed for section ${sectionIndex}; falling back to virtual cadence:`,
        ttsErr instanceof Error ? ttsErr.message : ttsErr
      );
      return null;
    }),
    buildLayeredExhibitForBeat({
      scopeHash: scopeHashFallback,
      sectionIndex,
      title: outlineItem.title,
      exhibitKind: resolvedExhibitKind,
      visualPrompt: data.visualPrompt,
      callouts: data.exhibitCallouts || [],
      sourceText: context,
    }).catch((): LayeredExhibitPayload | undefined => undefined),
  ]);

  if (audioOutcome) {
    audioUrl = audioOutcome.audioUrl;
    audioDurationMs = audioOutcome.audioDurationMs;
    ttsModel = audioOutcome.model;
  }

  const directorTrack = buildDirectorTrackForSection({
    sectionIndex,
    clinicalPhase: outlineItem.clinicalPhase,
    hasThoughtWidget: Boolean(data.thoughtWidget),
    exhibitKind: layeredExhibit ? layeredExhibit.kind : "whiteboard",
    hasQuiz: Boolean(data.quizSpec),
  });

  const section: LectureSectionSpec = {
    sectionIndex,
    title: outlineItem.title,
    clinicalPhase: outlineItem.clinicalPhase,
    pageAnchor: clampedAnchor,
    narrationScript: finalNarration,
    explanationCard: data.explanationCard,
    boardOps: data.boardOps,
    thoughtWidget: data.thoughtWidget,
    exhibitKind: resolvedExhibitKind,
    visualPrompt: data.visualPrompt,
    layeredExhibit,
    directorTrack,
    quizSpec: data.quizSpec,
    highYieldSuggestions: data.highYieldSuggestions,
    audioUrl,
    audioDurationMs,
    cues: buildCuesFromNarration(sectionIndex, finalNarration, audioDurationMs),
    status: "ready",
  };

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
  parentSectionIndex: number;
}): Promise<DetourNodeRecord> {
  const { question, beatTitle, beatSummary, pageText, language, parentSectionIndex } = params;

  const prompt = [
    `A medical student interrupted the lecture during "${beatTitle}" (${beatSummary}) to ask: "${question}".`,
    buildBilingualLanguageDirective(language),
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
