import type { Edge, Node } from "@xyflow/react";
import type {
  CameraShotKind,
  DetourNodeRecord,
  DoctorGestureKind,
  LectureOutlineItem,
  LectureSectionSpec,
  LecturerCueStageMode,
  SocraticCheckInSpec,
  TeachingCue,
  ThoughtWidgetSpec,
} from "@/types/lecturer";

export const STAGE_BEAT_STRIDE_X = 1480;
export const STAGE_STATION_HEADER_Y = -125;
export const STAGE_BOARD_Y = 0;
export const STAGE_THOUGHT_Y = -260;
export const STAGE_CARD_Y = 395;
export const STAGE_EXHIBIT_OFFSET_X = 505;
export const STAGE_EXHIBIT_Y = 0;
export const STAGE_CHART_OFFSET_X = 505;
export const STAGE_CHART_Y = 395;
export const STAGE_QUIZ_OFFSET_X = 505;
export const STAGE_QUIZ_Y = 395;
export const STAGE_DETOUR_BASE_Y = 810;
export const STAGE_DETOUR_STEP_Y = 320;

export type StationFocusRole = "active_target" | "active_sibling" | "inactive_station";

export interface ActiveDirectorState {
  stageMode: LecturerCueStageMode;
  shot: CameraShotKind;
  gesture: DoctorGestureKind;
  focusTarget: string;
  thoughtVisible: boolean;
  activeCueIndex: number;
  activeTeachingCue: TeachingCue | null;
  activeThoughtBubble: ThoughtWidgetSpec | null;
  revealedOpCount: number | null;
  socraticCheckIn: SocraticCheckInSpec | null;
}

export function resolveDirectorKeyframe(
  section: LectureSectionSpec | undefined,
  fraction: number,
  sectionIndex: number,
  elapsedMs?: number
): ActiveDirectorState {
  const f = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));

  // Primary path: exact millisecond TeachingCue boundaries
  const teachingCues = section?.teachingCues;
  if (Array.isArray(teachingCues) && teachingCues.length > 0) {
    const durationMs =
      section?.audioDurationMs && section.audioDurationMs > 0
        ? section.audioDurationMs
        : teachingCues[teachingCues.length - 1].endMs || 10_000;
    const cursorMs =
      typeof elapsedMs === "number" && Number.isFinite(elapsedMs)
        ? Math.max(0, elapsedMs)
        : f * durationMs;

    let cueIdx = 0;
    for (let i = 0; i < teachingCues.length; i++) {
      const cue = teachingCues[i];
      if (cursorMs >= cue.startMs) {
        cueIdx = i;
      } else {
        break;
      }
    }

    const activeCue = teachingCues[cueIdx];
    const stageMode: LecturerCueStageMode = activeCue.socraticCheckIn
      ? "direct_talk"
      : activeCue.stageMode;

    let maxOpIndex = -1;
    for (let i = 0; i <= cueIdx; i++) {
      const indices = teachingCues[i].revealOpIndices;
      if (Array.isArray(indices)) {
        for (const opIdx of indices) {
          if (opIdx > maxOpIndex) maxOpIndex = opIdx;
        }
      }
    }

    const rawTarget = activeCue.focusTarget || `board-${sectionIndex}`;
    const shot: CameraShotKind = activeCue.socraticCheckIn
      ? "checkpoint_stage"
      : rawTarget.startsWith("exhibit-")
        ? "exhibit_spotlight"
        : rawTarget.startsWith("chart-")
          ? "exhibit_spotlight"
          : rawTarget.startsWith("quiz-")
            ? "checkpoint_stage"
            : rawTarget.startsWith("card-")
              ? "board_focus"
              : stageMode === "direct_talk" && activeCue.thoughtBubble
                ? "thought_idea"
                : "board_focus";

    return {
      stageMode,
      shot,
      gesture: activeCue.gesture,
      focusTarget: rawTarget,
      thoughtVisible: Boolean(activeCue.thoughtBubble),
      activeCueIndex: cueIdx,
      activeTeachingCue: activeCue,
      activeThoughtBubble: activeCue.thoughtBubble || null,
      revealedOpCount: maxOpIndex >= 0 ? maxOpIndex + 1 : null,
      socraticCheckIn: activeCue.socraticCheckIn || null,
    };
  }

  // Legacy fallback for older sessions without teachingCues
  const track = section?.directorTrack;
  if (Array.isArray(track) && track.length > 0) {
    const sorted = [...track].sort((a, b) => a.atFraction - b.atFraction);
    let active = sorted[0];
    for (const kf of sorted) {
      if (kf.atFraction <= f) {
        active = kf;
      } else {
        break;
      }
    }
    const isDirect = active.shot === "doctor_closeup" || active.shot === "thought_idea";
    const showThought =
      Boolean(section?.thoughtWidget) &&
      (active.shot === "thought_idea" || f >= 0.14);
    return {
      stageMode: isDirect ? "direct_talk" : "board_mode",
      shot: active.shot,
      gesture: active.gesture,
      focusTarget: active.focusTarget || `board-${sectionIndex}`,
      thoughtVisible: showThought,
      activeCueIndex: 0,
      activeTeachingCue: null,
      activeThoughtBubble: showThought && section?.thoughtWidget ? section.thoughtWidget : null,
      revealedOpCount: null,
      socraticCheckIn: null,
    };
  }

  if (f < 0.18) {
    return {
      stageMode: "board_mode",
      shot: "board_focus",
      gesture: "point_board",
      focusTarget: `board-${sectionIndex}`,
      thoughtVisible: false,
      activeCueIndex: 0,
      activeTeachingCue: null,
      activeThoughtBubble: null,
      revealedOpCount: null,
      socraticCheckIn: null,
    };
  }

  if (f < 0.65) {
    return {
      stageMode: "board_mode",
      shot: "board_focus",
      gesture: "point_board",
      focusTarget: `board-${sectionIndex}`,
      thoughtVisible: false,
      activeCueIndex: 0,
      activeTeachingCue: null,
      activeThoughtBubble: null,
      revealedOpCount: null,
      socraticCheckIn: null,
    };
  }

  if (section?.quizSpec && f >= 0.85) {
    return {
      stageMode: "board_mode",
      shot: "checkpoint_stage",
      gesture: "ask_student",
      focusTarget: `quiz-${sectionIndex}`,
      thoughtVisible: false,
      activeCueIndex: 0,
      activeTeachingCue: null,
      activeThoughtBubble: null,
      revealedOpCount: null,
      socraticCheckIn: null,
    };
  }

  return {
    stageMode: "board_mode",
    shot: section?.layeredExhibit ? "exhibit_spotlight" : "board_focus",
    gesture: section?.layeredExhibit ? "climb_exhibit" : "point_board",
    focusTarget: section?.layeredExhibit
      ? `exhibit-${sectionIndex}`
      : `card-${sectionIndex}`,
    thoughtVisible: false,
    activeCueIndex: 0,
    activeTeachingCue: null,
    activeThoughtBubble: null,
    revealedOpCount: null,
    socraticCheckIn: null,
  };
}

export interface QuizAnswerPayload {
  sectionIndex: number;
  question: string;
  selectedOption: string;
  selectedIndex: number;
  isCorrect: boolean;
}

function resolveFocusRole(params: {
  nodeId: string;
  stationIndex: number;
  activeSectionIndex: number;
  activeFocusTarget?: string | null;
  isOverview?: boolean;
}): StationFocusRole {
  const { nodeId, stationIndex, activeSectionIndex, activeFocusTarget, isOverview } = params;
  if (isOverview) return stationIndex === activeSectionIndex ? "active_target" : "active_sibling";
  if (stationIndex !== activeSectionIndex) return "inactive_station";
  if (activeFocusTarget && activeFocusTarget === nodeId) return "active_target";
  if (!activeFocusTarget && nodeId === `board-${stationIndex}`) return "active_target";
  return "active_sibling";
}

function stationFocusStyle(role: StationFocusRole): { opacity: number; filter?: string; transition: string } {
  if (role === "active_target") {
    return { opacity: 1, transition: "opacity 320ms ease, filter 320ms ease" };
  }
  if (role === "active_sibling") {
    return { opacity: 0.78, transition: "opacity 320ms ease, filter 320ms ease" };
  }
  return {
    opacity: 0.24,
    filter: "saturate(0.45)",
    transition: "opacity 320ms ease, filter 320ms ease",
  };
}

export function getReferencedBeatAssets(params: {
  section: LectureSectionSpec | undefined;
  sectionIndex: number;
  activeFocusTarget?: string | null;
  isActive?: boolean;
}): { showExhibit: boolean; showChart: boolean; showQuiz: boolean } {
  const { section, sectionIndex, activeFocusTarget = null, isActive = false } = params;
  if (!section) {
    return { showExhibit: false, showChart: false, showQuiz: false };
  }

  const hasLegacyExhibitData = Boolean(
    section.layeredExhibit && section.layeredExhibit.kind !== "whiteboard"
  );
  const hasExhibitData = Boolean(
    hasLegacyExhibitData &&
      (section.layeredExhibit?.imageUrl ||
        section.layeredExhibit?.comicSpec ||
        section.layeredExhibit?.infographicSpec ||
        section.figureRef ||
        (section.layeredExhibit?.callouts && section.layeredExhibit.callouts.length > 0))
  );
  const hasChartData = Boolean(section.chartSpec && section.chartSpec.series.length >= 2);
  const hasQuizData = Boolean(section.quizSpec);

  const hasCues = Array.isArray(section.teachingCues) && section.teachingCues.length > 0;
  const hasTrack = Array.isArray(section.directorTrack) && section.directorTrack.length > 0;

  if (!hasCues && !hasTrack) {
    return {
      showExhibit: hasLegacyExhibitData,
      showChart: hasChartData,
      showQuiz: hasQuizData,
    };
  }

  const referenced = new Set<string>();
  for (const cue of section.teachingCues || []) {
    if (cue.focusTarget) referenced.add(cue.focusTarget);
    if (cue.socraticCheckIn) referenced.add(`quiz-${sectionIndex}`);
  }
  for (const kf of section.directorTrack || []) {
    if (kf.focusTarget) referenced.add(kf.focusTarget);
    if (kf.shot === "exhibit_spotlight") referenced.add(`exhibit-${sectionIndex}`);
    if (kf.shot === "checkpoint_stage") referenced.add(`quiz-${sectionIndex}`);
  }
  if (isActive && activeFocusTarget) {
    referenced.add(activeFocusTarget);
  }

  return {
    showExhibit: hasExhibitData && referenced.has(`exhibit-${sectionIndex}`),
    showChart: hasChartData && referenced.has(`chart-${sectionIndex}`),
    showQuiz:
      hasQuizData &&
      (referenced.has(`quiz-${sectionIndex}`) || section.clinicalPhase === "recall_check"),
  };
}

export function buildSpatialStageGraph(params: {
  outline: LectureOutlineItem[];
  sections: Array<LectureSectionSpec | undefined>;
  detourNodes: DetourNodeRecord[];
  activeSectionIndex: number;
  activeFraction: number;
  activeCueProgress?: number;
  activeFocusTarget?: string | null;
  isOverview?: boolean;
  pruneUnreferencedAssets?: boolean;
  activeRevealedOpCount?: number | null;
  activeRevealedOpIndices?: number[] | null;
  activeOpIndex?: number | null;
  activeMarkIdsByOpIndex?: Record<number, string[]>;
  hideFutureAnswers?: boolean;
  embeddedTeachingMode?: boolean;
  isPlaying: boolean;
  sessionId?: string | null;
  allowAiAnnotations?: boolean;
  topicTitle?: string;
  onExpandBoard?: (sectionIndex: number) => void;
  onJumpToSection?: (sectionIndex: number) => void;
  onAnswerSectionQuiz?: (payload: QuizAnswerPayload) => void;
}): { nodes: Node[]; edges: Edge[] } {
  const {
    outline,
    sections,
    detourNodes,
    activeSectionIndex,
    activeFraction,
    activeCueProgress = 1,
    activeFocusTarget = null,
    isOverview = false,
    pruneUnreferencedAssets = true,
    activeRevealedOpCount = null,
    activeRevealedOpIndices = null,
    activeOpIndex = null,
    activeMarkIdsByOpIndex,
    hideFutureAnswers = false,
    embeddedTeachingMode = false,
    isPlaying,
    sessionId = null,
    allowAiAnnotations = true,
    topicTitle,
    onExpandBoard,
    onJumpToSection,
    onAnswerSectionQuiz,
  } = params;

  const nodes: Node[] = [];
  const edges: Edge[] = [];

  for (let i = 0; i < outline.length; i++) {
    const item = outline[i];
    const sec = sections[i];
    const x = i * STAGE_BEAT_STRIDE_X;
    const isActive = i === activeSectionIndex;
    const stationState: "past" | "active" | "upcoming" =
      i < activeSectionIndex ? "past" : isActive ? "active" : "upcoming";
    const beatFraction =
      i < activeSectionIndex ? 1 : isActive ? Math.max(0, Math.min(1, activeFraction)) : 0;

    // Station banner header node connecting the environmental journey left -> right
    const headerId = `station-${i}`;
    nodes.push({
      id: headerId,
      type: "stationHeader",
      position: { x, y: STAGE_STATION_HEADER_Y },
      style: isOverview
        ? { opacity: 1, transition: "opacity 320ms ease" }
        : stationFocusStyle(isActive ? "active_target" : "inactive_station"),
      data: {
        sectionIndex: i,
        totalBeats: outline.length,
        outlineItem: item,
        stationState,
        onJumpToSection,
      },
    });

    if (i < outline.length - 1) {
      edges.push({
        id: `edge-journey-${i}-${i + 1}`,
        source: headerId,
        target: `station-${i + 1}`,
        animated: isActive,
        style: {
          stroke:
            i < activeSectionIndex
              ? "#10B981"
              : isActive
                ? "#FF4C00"
                : "rgba(148,163,184,0.35)",
          strokeWidth: isActive ? 3.5 : 2,
          strokeDasharray: i < activeSectionIndex ? undefined : "8 6",
        },
      });
    }

    const boardId = `board-${i}`;
    const boardFocus = resolveFocusRole({
      nodeId: boardId,
      stationIndex: i,
      activeSectionIndex,
      activeFocusTarget,
      isOverview,
    });
    nodes.push({
      id: boardId,
      type: "whiteboard",
      position: { x, y: STAGE_BOARD_Y },
      style: stationFocusStyle(boardFocus),
      data: {
        sectionIndex: i,
        section: sec,
        isActive: isActive && boardFocus === "active_target",
        stationActive: isActive,
        focusRole: boardFocus,
        fraction: beatFraction,
        activeCueProgress: isActive ? activeCueProgress : 1,
        revealedOpCount: isActive ? activeRevealedOpCount : null,
        revealedOpIndices: isActive ? activeRevealedOpIndices : null,
        activeOpIndex: isActive ? activeOpIndex : null,
        markIdsByOpIndex: isActive ? activeMarkIdsByOpIndex : undefined,
        embeddedTeachingMode,
        isPlaying: isActive && isPlaying,
        onExpandFocusStage: onExpandBoard ? () => onExpandBoard(i) : undefined,
      },
    });

    const cardId = `card-${i}`;
    const cardFocus = resolveFocusRole({
      nodeId: cardId,
      stationIndex: i,
      activeSectionIndex,
      activeFocusTarget,
      isOverview,
    });
    nodes.push({
      id: cardId,
      type: "explanationCard",
      position: { x, y: STAGE_CARD_Y },
      style: stationFocusStyle(cardFocus),
      data: {
        sectionIndex: i,
        outlineItem: item,
        section: sec,
        isActive: isActive && cardFocus === "active_target",
        focusRole: cardFocus,
        allowAiAnnotations,
        sessionId,
        onJumpToSection,
      },
    });
    edges.push({
      id: `edge-${boardId}-${cardId}`,
      source: boardId,
      sourceHandle: "bottom",
      target: cardId,
      style: { stroke: isActive ? "rgba(255,76,0,0.45)" : "rgba(148,163,184,0.28)" },
    });

    const referencedAssets = pruneUnreferencedAssets
      ? getReferencedBeatAssets({
          section: sec,
          sectionIndex: i,
          activeFocusTarget,
          isActive,
        })
      : {
          showExhibit: Boolean(sec?.layeredExhibit && sec.layeredExhibit.kind !== "whiteboard"),
          showChart: Boolean(sec?.chartSpec && sec.chartSpec.series.length > 0),
          showQuiz: Boolean(sec?.quizSpec),
        };
    const hasExhibit = referencedAssets.showExhibit;
    if (hasExhibit && sec?.layeredExhibit) {
      const exhibitId = `exhibit-${i}`;
      const exhibitFocus = resolveFocusRole({
        nodeId: exhibitId,
        stationIndex: i,
        activeSectionIndex,
        activeFocusTarget,
        isOverview,
      });
      nodes.push({
        id: exhibitId,
        type: "layeredExhibit",
        position: { x: x + STAGE_EXHIBIT_OFFSET_X, y: STAGE_EXHIBIT_Y },
        style: stationFocusStyle(exhibitFocus),
        data: {
          sectionIndex: i,
          exhibit: sec.layeredExhibit,
          figureRef: sec.figureRef,
          pageAnchor: sec.pageAnchor,
          isActive: isActive && exhibitFocus === "active_target",
          fraction: beatFraction,
        },
      });
      edges.push({
        id: `edge-${boardId}-${exhibitId}`,
        source: boardId,
        target: exhibitId,
        style: {
          stroke: isActive ? "rgba(255,76,0,0.5)" : "rgba(148,163,184,0.28)",
          strokeDasharray: "4 4",
        },
      });
    }

    const hasChart = referencedAssets.showChart;
    const hasQuiz = referencedAssets.showQuiz;
    if (hasChart && sec?.chartSpec) {
      const chartId = `chart-${i}`;
      const chartFocus = resolveFocusRole({
        nodeId: chartId,
        stationIndex: i,
        activeSectionIndex,
        activeFocusTarget,
        isOverview,
      });
      nodes.push({
        id: chartId,
        type: "infographicChart",
        position: {
          x: x + STAGE_CHART_OFFSET_X,
          y: hasExhibit ? STAGE_CHART_Y : STAGE_EXHIBIT_Y,
        },
        style: stationFocusStyle(chartFocus),
        data: {
          sectionIndex: i,
          isActive: isActive && chartFocus === "active_target",
          artifact: {
            id: chartId,
            kind: "infographic_chart",
            title: sec.title,
            pageAnchor: sec.pageAnchor,
            createdAt: "",
            chartSpec: sec.chartSpec,
          },
        },
      });
      edges.push({
        id: `edge-${boardId}-${chartId}`,
        source: boardId,
        target: chartId,
        style: { stroke: isActive ? "rgba(255,76,0,0.4)" : "rgba(148,163,184,0.25)", strokeDasharray: "4 4" },
      });
    }

    if (hasQuiz && sec?.quizSpec) {
      const quizId = `quiz-${i}`;
      const quizFocus = resolveFocusRole({
        nodeId: quizId,
        stationIndex: i,
        activeSectionIndex,
        activeFocusTarget,
        isOverview,
      });
      const quizY = hasChart && hasExhibit ? STAGE_QUIZ_Y + 335 : STAGE_QUIZ_Y;
      nodes.push({
        id: quizId,
        type: "quiz",
        position: { x: x + STAGE_QUIZ_OFFSET_X, y: quizY },
        style: stationFocusStyle(quizFocus),
        data: {
          sectionIndex: i,
          section: sec,
          sessionId,
          topicTitle: topicTitle || item.title,
          isActive: isActive && quizFocus === "active_target",
          hideFutureAnswers: isActive ? hideFutureAnswers : false,
          onAnswerSectionQuiz,
        },
      });
      edges.push({
        id: `edge-${boardId}-${quizId}`,
        source: boardId,
        target: quizId,
        style: { stroke: isActive ? "rgba(255,76,0,0.45)" : "rgba(148,163,184,0.25)", strokeDasharray: "4 4" },
      });
    }
  }

  const stackCounts = new Map<number, number>();
  for (const detour of detourNodes) {
    const parentIdx = Math.max(0, detour.parentSectionIndex);
    const stackIdx = stackCounts.get(parentIdx) || 0;
    stackCounts.set(parentIdx, stackIdx + 1);

    const detourId = `detour-${detour.id}`;
    const isParentActive = parentIdx === activeSectionIndex;
    nodes.push({
      id: detourId,
      type: "detour",
      position: {
        x: parentIdx * STAGE_BEAT_STRIDE_X,
        y: STAGE_DETOUR_BASE_Y + stackIdx * STAGE_DETOUR_STEP_Y,
      },
      style: stationFocusStyle(isParentActive ? "active_sibling" : "inactive_station"),
      data: { detour },
    });
    edges.push({
      id: `edge-card-${parentIdx}-${detourId}`,
      source: `card-${parentIdx}`,
      sourceHandle: "bottom",
      target: detourId,
      style: { stroke: "rgba(217,70,239,0.55)", strokeDasharray: "5 4" },
    });
  }

  return { nodes, edges };
}

export function computeCameraTargetForShot(params: {
  shot: CameraShotKind;
  sectionIndex: number;
  totalBeats: number;
  hasThought?: boolean;
  hasQuiz?: boolean;
  hasExhibit?: boolean;
}): { x: number; y: number; zoom: number } {
  const {
    shot,
    sectionIndex,
    totalBeats,
    hasQuiz = false,
    hasExhibit = false,
  } = params;
  const safeIndex = Math.max(0, sectionIndex);
  const baseX = safeIndex * STAGE_BEAT_STRIDE_X;

  switch (shot) {
    case "doctor_closeup":
    case "thought_idea":
    case "board_focus":
      return { x: baseX + 230, y: 145, zoom: 1.05 };
    case "exhibit_spotlight":
      return hasExhibit
        ? { x: baseX + 700, y: 145, zoom: 1.02 }
        : { x: baseX + 230, y: 495, zoom: 1.0 };
    case "checkpoint_stage":
      return { x: baseX + (hasQuiz ? 700 : 230), y: hasQuiz ? 520 : 270, zoom: 1.0 };
    case "journey_overview": {
      const count = Math.max(1, totalBeats);
      const centerX = ((count - 1) * STAGE_BEAT_STRIDE_X) / 2 + 450;
      return { x: centerX, y: 200, zoom: Math.max(0.32, Math.min(0.62, 1.35 / count)) };
    }
  }
}
