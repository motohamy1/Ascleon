import type {
  LectureOutlineItem,
  LectureSectionSpec,
} from "@/types/lecturer";
import type { BoardOp } from "@/types/lesson-board";

export type ProfessorVisualRelation =
  | "annotated_figure"
  | "decision_fork"
  | "discrimination_table"
  | "mechanism_schematic"
  | "chronology"
  | "magnitude_chart"
  | "recall_focus";

export interface ProfessorBoardMark {
  id: string;
  opIndex: number;
  role:
    | "anchor"
    | "clue_a"
    | "clue_b"
    | "condition_split"
    | "branch"
    | "mechanism_step"
    | "callout"
    | "chart_bar"
    | "takeaway";
  label: string;
  detail?: string;
  qualifier?: string;
  condition?: string;
  side?: "left" | "right" | "split" | "center";
  tone: "normal" | "pathology" | "pearl" | "neutral";
  evidenceId?: string;
  numericValue?: number;
  unit?: string;
}

export interface ComposedProfessorBoard {
  sectionIndex: number;
  relationKind: ProfessorVisualRelation;
  questionHeader: string;
  priorAnchor: { sectionIndex: number; title: string; summary: string } | null;
  leftHeading?: string;
  rightHeading?: string;
  forkCondition?: string;
  figureRef?: LectureSectionSpec["figureRef"];
  exhibit?: LectureSectionSpec["layeredExhibit"];
  chartUnit?: string;
  marks: ProfessorBoardMark[];
  markIdsByOpIndex: Record<number, string[]>;
  visibleMarkIds: string[];
  activeMarkId: string | null;
  quizSpec: LectureSectionSpec["quizSpec"] | null;
  accessibilitySummary: string;
  fallbackUsed: boolean;
}

function isValidChartOp(
  op: BoardOp | undefined
): op is Extract<BoardOp, { t: "data_chart" }> {
  if (!op || op.t !== "data_chart") return false;
  if (!Array.isArray(op.items) || op.items.length < 2) return false;
  const hasUnit = Boolean(op.unit && op.unit.trim().length > 0);
  const allFinite = op.items.every(
    (it) => it && typeof it.label === "string" && it.label.trim().length > 0 && Number.isFinite(it.value)
  );
  return hasUnit && allFinite;
}

function chooseRelationKind(section: LectureSectionSpec | undefined): {
  kind: ProfessorVisualRelation;
  fallbackUsed: boolean;
} {
  if (!section) return { kind: "mechanism_schematic", fallbackUsed: false };

  const activeClaims = (section.professorClaims || []).filter(
    (c) => c.status !== "quarantined"
  );
  const ops = section.boardOps || [];

  const hasForkClaim = activeClaims.some(
    (c) => c.relation === "alternative" || (Array.isArray(c.alternatives) && c.alternatives.length >= 2)
  );
  if (hasForkClaim) {
    return { kind: "decision_fork", fallbackUsed: false };
  }

  const hasCompareOp = ops.some((op) => op.t === "compare");
  const hasContrastClaim = activeClaims.some((c) => c.relation === "distinguishes");
  if (hasCompareOp || hasContrastClaim) {
    return { kind: "discrimination_table", fallbackUsed: false };
  }

  const hasRichBoardOps = ops.some((op) => op.t !== "title");
  const hasAnnotatedFigure =
    Boolean(section.figureRef) ||
    Boolean(section.layeredExhibit?.imageUrl) ||
    (!hasRichBoardOps && Boolean(section.layeredExhibit?.callouts?.length));
  if (hasAnnotatedFigure) {
    return { kind: "annotated_figure", fallbackUsed: false };
  }

  if (ops.some((op) => op.t === "timeline")) {
    return { kind: "chronology", fallbackUsed: false };
  }

  const chartOp = ops.find((op) => op.t === "data_chart");
  if (chartOp) {
    if (isValidChartOp(chartOp)) {
      return { kind: "magnitude_chart", fallbackUsed: false };
    }
    return { kind: "mechanism_schematic", fallbackUsed: true };
  }

  if (ops.some((op) => op.t === "flow" || op.t === "cycle")) {
    return { kind: "mechanism_schematic", fallbackUsed: false };
  }

  if (section.clinicalPhase === "recall_check") {
    return { kind: "recall_focus", fallbackUsed: false };
  }

  return { kind: "mechanism_schematic", fallbackUsed: false };
}

function opToneToMarkTone(tone?: "neutral" | "normal" | "pathology"): ProfessorBoardMark["tone"] {
  if (tone === "pathology") return "pathology";
  if (tone === "normal") return "normal";
  return "neutral";
}

function buildAccessibilitySummary(
  relationKind: ProfessorVisualRelation,
  questionHeader: string,
  visibleMarks: ProfessorBoardMark[],
  hideFutureAnswers: boolean
): string {
  const parts = [`${questionHeader}. View: ${relationKind.replace(/_/g, " ")}.`];
  for (const m of visibleMarks) {
    if (hideFutureAnswers && m.role === "takeaway") continue;
    const pieces = [m.condition ? `If ${m.condition}:` : "", m.label, m.qualifier ? `(${m.qualifier})` : "", m.detail || ""].filter(Boolean);
    if (pieces.length > 0) {
      parts.push(pieces.join(" "));
    }
  }
  return parts.join(" ");
}

export function composeProfessorBoard(params: {
  section: LectureSectionSpec | undefined;
  outlineItem?: LectureOutlineItem;
  revealedOpIndices: number[];
  activeOpIndex: number | null;
  priorDistinction?: { sectionIndex: number; title: string; summary: string } | null;
  hideFutureAnswers?: boolean;
}): ComposedProfessorBoard {
  const {
    section,
    outlineItem,
    revealedOpIndices,
    activeOpIndex,
    priorDistinction = null,
    hideFutureAnswers = false,
  } = params;

  const sectionIndex = section?.sectionIndex ?? outlineItem?.sectionIndex ?? 0;
  const rawTitle = (section?.title || outlineItem?.title || "Core Concept").trim();
  const questionHeader = rawTitle.replace(/^(?:beat|slide|section)\s+\d+\s*[:.\-–—]\s*/i, "").trim();

  const { kind: relationKind, fallbackUsed } = chooseRelationKind(section);
  const ops = section?.boardOps || [];
  const maxValidOpIndex = Math.max(0, ops.length - 1);
  const marks: ProfessorBoardMark[] = [];
  let leftHeading: string | undefined;
  let rightHeading: string | undefined;
  let forkCondition: string | undefined;
  let chartUnit: string | undefined;

  const pushMark = (m: Omit<ProfessorBoardMark, "id">) => {
    marks.push({
      id: `sec-${sectionIndex}-mark-${marks.length}`,
      ...m,
    });
  };

  if (relationKind === "decision_fork") {
    const forkClaim = (section?.professorClaims || []).find(
      (c) =>
        c.status !== "quarantined" &&
        (c.relation === "alternative" || (c.alternatives?.length || 0) >= 2)
    );
    if (forkClaim) {
      forkCondition = forkClaim.subject;
      pushMark({
        opIndex: 0,
        role: "condition_split",
        label: forkClaim.subject,
        detail: forkClaim.qualifiers.length > 0 ? forkClaim.qualifiers.join("; ") : undefined,
        side: "split",
        tone: "pearl",
        evidenceId: forkClaim.evidenceIds[0],
      });
      const alts = forkClaim.alternatives || [];
      alts.forEach((alt, idx) => {
        pushMark({
          opIndex: Math.min(maxValidOpIndex, idx + 1),
          role: "branch",
          label: alt.outcome,
          condition: alt.condition,
          qualifier: forkClaim.exception || forkClaim.qualifiers[0],
          side: idx % 2 === 0 ? "left" : "right",
          tone: idx === 0 ? "normal" : "pathology",
          evidenceId: forkClaim.evidenceIds[0],
        });
      });
    }
  } else if (relationKind === "discrimination_table") {
    const compareIdx = ops.findIndex((op) => op.t === "compare");
    const compareOp = compareIdx >= 0 ? (ops[compareIdx] as Extract<BoardOp, { t: "compare" }>) : null;
    if (compareOp) {
      leftHeading = compareOp.leftTitle;
      rightHeading = compareOp.rightTitle;
      compareOp.rows.forEach((row, rIdx) => {
        const mappedOp = rIdx === 0 ? 0 : Math.min(maxValidOpIndex, compareIdx + rIdx);
        pushMark({
          opIndex: mappedOp,
          role: "clue_a",
          label: row.left,
          side: "left",
          tone: opToneToMarkTone(compareOp.leftTone),
        });
        pushMark({
          opIndex: mappedOp,
          role: "clue_b",
          label: row.right,
          side: "right",
          tone: opToneToMarkTone(compareOp.rightTone),
        });
      });
    } else {
      const claim = (section?.professorClaims || []).find(
        (c) => c.status !== "quarantined" && c.relation === "distinguishes"
      );
      if (claim) {
        leftHeading = "Option A";
        rightHeading = "Option B";
        pushMark({
          opIndex: 0,
          role: "clue_a",
          label: claim.subject,
          detail: claim.statement,
          qualifier: claim.qualifiers.join("; ") || undefined,
          side: "left",
          tone: "normal",
          evidenceId: claim.evidenceIds[0],
        });
        if (claim.exception) {
          pushMark({
            opIndex: Math.min(maxValidOpIndex, 1),
            role: "clue_b",
            label: claim.exception,
            side: "right",
            tone: "pathology",
            evidenceId: claim.evidenceIds[0],
          });
        }
      }
    }
  } else if (relationKind === "annotated_figure") {
    const callouts = section?.layeredExhibit?.callouts || [];
    callouts.forEach((c, idx) => {
      pushMark({
        opIndex: idx === 0 ? 0 : Math.min(maxValidOpIndex, idx),
        role: "callout",
        label: c.label,
        detail: c.detail,
        side: "center",
        tone: c.tone === "pathology" ? "pathology" : c.tone === "pearl" ? "pearl" : "normal",
      });
    });
  } else if (relationKind === "chronology") {
    const tlIdx = ops.findIndex((op) => op.t === "timeline");
    const tlOp = tlIdx >= 0 ? (ops[tlIdx] as Extract<BoardOp, { t: "timeline" }>) : null;
    tlOp?.events.forEach((ev, idx) => {
      pushMark({
        opIndex: idx === 0 ? 0 : Math.min(maxValidOpIndex, tlIdx + idx),
        role: "mechanism_step",
        label: ev.label,
        condition: ev.time,
        side: "center",
        tone: opToneToMarkTone(ev.tone),
      });
    });
  } else if (relationKind === "magnitude_chart") {
    const chartIdx = ops.findIndex((op) => op.t === "data_chart");
    const chartOp = chartIdx >= 0 ? ops[chartIdx] : undefined;
    if (isValidChartOp(chartOp)) {
      chartUnit = chartOp.unit;
      chartOp.items.forEach((item, idx) => {
        pushMark({
          opIndex: idx === 0 ? 0 : chartIdx,
          role: "chart_bar",
          label: item.label,
          numericValue: item.value,
          unit: chartOp.unit,
          side: "center",
          tone: opToneToMarkTone(item.tone),
        });
      });
    }
  } else if (relationKind === "recall_focus") {
    // NEVER include correctIndex, correct option, or rationale while hideFutureAnswers is true
    const prompt = section?.quizSpec?.question || questionHeader;
    pushMark({
      opIndex: 0,
      role: "anchor",
      label: prompt,
      side: "center",
      tone: "pearl",
    });
    if (!hideFutureAnswers && section?.quizSpec) {
      const ans = section.quizSpec.options[section.quizSpec.correctIndex];
      if (ans) {
        pushMark({
          opIndex: maxValidOpIndex,
          role: "takeaway",
          label: ans,
          detail: section.quizSpec.rationale,
          side: "center",
          tone: "normal",
        });
      }
    }
  } else {
    // mechanism_schematic (generalized progressive causal marks)
    ops.forEach((op, opIdx) => {
      if (op.t === "title") {
        pushMark({
          opIndex: opIdx,
          role: "anchor",
          label: op.text,
          detail: op.subtitle,
          side: "center",
          tone: opToneToMarkTone(op.tone),
        });
      } else if (op.t === "write") {
        pushMark({
          opIndex: opIdx,
          role: "mechanism_step",
          label: op.text,
          side: "center",
          tone: opToneToMarkTone(op.tone),
        });
      } else if (op.t === "bullets") {
        op.items.forEach((item) => {
          pushMark({
            opIndex: opIdx,
            role: "mechanism_step",
            label: item,
            side: "center",
            tone: opToneToMarkTone(op.tone),
          });
        });
      } else if (op.t === "term") {
        pushMark({
          opIndex: opIdx,
          role: "mechanism_step",
          label: op.term,
          detail: op.definition,
          side: "center",
          tone: opToneToMarkTone(op.tone),
        });
      } else if (op.t === "flow") {
        op.steps.forEach((rawStep) => {
          const st = rawStep as unknown as
            | string
            | { label: string; sub?: string; tone?: "neutral" | "normal" | "pathology" };
          if (typeof st === "string") {
            pushMark({
              opIndex: opIdx,
              role: "mechanism_step",
              label: st,
              side: "center",
              tone: "neutral",
            });
          } else {
            pushMark({
              opIndex: opIdx,
              role: "mechanism_step",
              label: st.label,
              detail: st.sub,
              side: "center",
              tone: opToneToMarkTone(st.tone),
            });
          }
        });
      } else if (op.t === "cycle") {
        op.nodes.forEach((nd) => {
          pushMark({
            opIndex: opIdx,
            role: "mechanism_step",
            label: nd.label,
            side: "center",
            tone: opToneToMarkTone(nd.tone),
          });
        });
      } else if (op.t === "formula") {
        pushMark({
          opIndex: opIdx,
          role: "mechanism_step",
          label: op.label || op.tex,
          detail: op.label ? op.tex : undefined,
          side: "center",
          tone: "neutral",
        });
      } else if (op.t === "source_figure") {
        pushMark({
          opIndex: opIdx,
          role: "callout",
          label: op.caption,
          detail: op.callouts?.length ? op.callouts.join(" · ") : undefined,
          side: "center",
          tone: "normal",
        });
      } else if (op.t === "function_plot") {
        pushMark({
          opIndex: opIdx,
          role: "mechanism_step",
          label: op.title || op.expr,
          detail: op.title ? op.expr : undefined,
          side: "center",
          tone: "neutral",
        });
      } else if (op.t === "data_chart" && fallbackUsed) {
        pushMark({
          opIndex: opIdx,
          role: "mechanism_step",
          label: op.title || "Values unavailable — verify source table",
          side: "center",
          tone: "neutral",
        });
      }
    });
  }

  if (marks.length === 0) {
    pushMark({
      opIndex: 0,
      role: "anchor",
      label: questionHeader,
      side: "center",
      tone: "normal",
    });
  }

  const markIdsByOpIndex: Record<number, string[]> = {};
  for (const m of marks) {
    if (!markIdsByOpIndex[m.opIndex]) {
      markIdsByOpIndex[m.opIndex] = [];
    }
    markIdsByOpIndex[m.opIndex].push(m.id);
  }

  const allowedOps = new Set(revealedOpIndices);
  // Guarantee at least the opening mark is visible when the board is rendered
  const visibleMarks = marks.filter((m, idx) => {
    if (hideFutureAnswers && m.role === "takeaway") return false;
    if (!hideFutureAnswers && m.role === "takeaway") return true;
    if (allowedOps.size === 0) return idx === 0;
    return allowedOps.has(m.opIndex);
  });
  const effectiveVisible = visibleMarks.length > 0 ? visibleMarks : [marks[0]];

  const activeMark =
    (activeOpIndex !== null
      ? [...effectiveVisible].reverse().find((m) => m.opIndex === activeOpIndex)
      : undefined) || effectiveVisible[effectiveVisible.length - 1];

  return {
    sectionIndex,
    relationKind,
    questionHeader,
    priorAnchor: priorDistinction,
    leftHeading,
    rightHeading,
    forkCondition,
    figureRef: section?.figureRef,
    exhibit: section?.layeredExhibit,
    chartUnit,
    marks,
    markIdsByOpIndex,
    visibleMarkIds: effectiveVisible.map((m) => m.id),
    activeMarkId: activeMark?.id ?? null,
    quizSpec: section?.quizSpec ?? null,
    accessibilitySummary: buildAccessibilitySummary(
      relationKind,
      questionHeader,
      effectiveVisible,
      hideFutureAnswers
    ),
    fallbackUsed,
  };
}
