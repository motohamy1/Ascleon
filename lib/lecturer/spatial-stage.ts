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

export const STAGE_BEAT_STRIDE_X = 860;
export const STAGE_BOARD_Y = 0;
export const STAGE_THOUGHT_Y = -220;
export const STAGE_CARD_Y = 390;
export const STAGE_EXHIBIT_OFFSET_X = 415;
export const STAGE_EXHIBIT_Y = 0;
export const STAGE_QUIZ_OFFSET_X = 415;
export const STAGE_QUIZ_Y = 390;
export const STAGE_DETOUR_BASE_Y = 740;
export const STAGE_DETOUR_STEP_Y = 300;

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

    const shot: CameraShotKind = activeCue.socraticCheckIn
      ? "checkpoint_stage"
      : stageMode === "direct_talk"
        ? activeCue.thoughtBubble
          ? "thought_idea"
          : "doctor_closeup"
        : activeCue.focusTarget?.startsWith("exhibit-")
          ? "exhibit_spotlight"
          : activeCue.focusTarget?.startsWith("quiz-")
            ? "checkpoint_stage"
            : "board_focus";

    return {
      stageMode,
      shot,
      gesture: activeCue.gesture,
      focusTarget: activeCue.focusTarget || `board-${sectionIndex}`,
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
    const showThought = Boolean(section?.thoughtWidget) && f >= 0.14;
    return {
      stageMode: "direct_talk",
      shot: "doctor_closeup",
      gesture: "podium_talk",
      focusTarget: `board-${sectionIndex}`,
      thoughtVisible: showThought,
      activeCueIndex: 0,
      activeTeachingCue: null,
      activeThoughtBubble: showThought && section?.thoughtWidget ? section.thoughtWidget : null,
      revealedOpCount: null,
      socraticCheckIn: null,
    };
  }

  if (f < 0.8) {
    return {
      stageMode: "board_mode",
      shot: "board_focus",
      gesture: "point_board",
      focusTarget: `board-${sectionIndex}`,
      thoughtVisible: Boolean(section?.thoughtWidget),
      activeCueIndex: 0,
      activeTeachingCue: null,
      activeThoughtBubble: null,
      revealedOpCount: null,
      socraticCheckIn: null,
    };
  }

  return {
    stageMode: "board_mode",
    shot: "exhibit_spotlight",
    gesture: "perch_card",
    focusTarget: `card-${sectionIndex}`,
    thoughtVisible: Boolean(section?.thoughtWidget),
    activeCueIndex: 0,
    activeTeachingCue: null,
    activeThoughtBubble: null,
    revealedOpCount: null,
    socraticCheckIn: null,
  };
}

export interface QuizAnswerPayload {
  sectionIndex: number;
  isCorrect: boolean;
  selectedOption: string;
  question: string;
}

export function buildSpatialStageGraph(params: {
  outline: LectureOutlineItem[];
  sections: Array<LectureSectionSpec | undefined>;
  detourNodes: DetourNodeRecord[];
  activeSectionIndex: number;
  activeFraction: number;
  activeRevealedOpCount?: number | null;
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
    activeRevealedOpCount = null,
    isPlaying,
    sessionId,
    allowAiAnnotations,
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
    const beatFraction =
      i < activeSectionIndex ? 1 : isActive ? Math.max(0, Math.min(1, activeFraction)) : 0;

    const boardId = `board-${i}`;
    nodes.push({
      id: boardId,
      type: "whiteboard",
      position: { x, y: STAGE_BOARD_Y },
      data: {
        sectionIndex: i,
        section: sec,
        isActive,
        fraction: beatFraction,
        revealedOpCount: isActive ? activeRevealedOpCount : null,
        isPlaying: isActive && isPlaying,
        onExpandFocusStage: onExpandBoard ? () => onExpandBoard(i) : undefined,
      },
    });

    if (sec?.thoughtWidget) {
      const thoughtId = `thought-${i}`;
      nodes.push({
        id: thoughtId,
        type: "thoughtBubble",
        position: { x: x + 20, y: STAGE_THOUGHT_Y },
        data: {
          sectionIndex: i,
          thought: sec.thoughtWidget,
          isActive: isActive && beatFraction >= 0.14,
        },
      });
      edges.push({
        id: `edge-${boardId}-${thoughtId}`,
        source: boardId,
        sourceHandle: "top",
        target: thoughtId,
        style: { stroke: "rgba(249,115,22,0.45)", strokeDasharray: "4 4" },
      });
    }

    const cardId = `card-${i}`;
    nodes.push({
      id: cardId,
      type: "explanationCard",
      position: { x, y: STAGE_CARD_Y },
      data: {
        sectionIndex: i,
        outlineItem: item,
        section: sec,
        isActive,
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
      style: { stroke: "rgba(148,163,184,0.45)" },
    });

    if (sec?.layeredExhibit) {
      const exhibitId = `exhibit-${i}`;
      if (sec.layeredExhibit.kind === "anatomy_3d" && sec.layeredExhibit.organKey) {
        nodes.push({
          id: exhibitId,
          type: "anatomy3d",
          position: { x: x + STAGE_EXHIBIT_OFFSET_X, y: STAGE_EXHIBIT_Y },
          data: {
            isActive,
            artifact: {
              id: exhibitId,
              kind: "anatomy_3d",
              title: sec.layeredExhibit.title,
              pageAnchor: sec.pageAnchor,
              createdAt: "",
              caption: sec.layeredExhibit.caption,
              anatomy3dSpec: {
                organKey: sec.layeredExhibit.organKey,
                subtitle: sec.layeredExhibit.caption,
              },
            },
          },
        });
      } else {
        nodes.push({
          id: exhibitId,
          type: "layeredExhibit",
          position: { x: x + STAGE_EXHIBIT_OFFSET_X, y: STAGE_EXHIBIT_Y },
          data: {
            sectionIndex: i,
            exhibit: sec.layeredExhibit,
            figureRef: sec.figureRef,
            pageAnchor: sec.pageAnchor,
            isActive,
            fraction: beatFraction,
          },
        });
      }
      edges.push({
        id: `edge-${boardId}-${exhibitId}`,
        source: boardId,
        target: exhibitId,
        style: { stroke: "rgba(249,115,22,0.5)", strokeDasharray: "4 4" },
      });
    }

    if (sec?.quizSpec) {
      const quizId = `quiz-${i}`;
      nodes.push({
        id: quizId,
        type: "quiz",
        position: { x: x + STAGE_QUIZ_OFFSET_X, y: STAGE_QUIZ_Y },
        data: {
          sectionIndex: i,
          section: sec,
          sessionId,
          topicTitle: topicTitle || item.title,
          isActive,
          onAnswerSectionQuiz,
        },
      });
      edges.push({
        id: `edge-${boardId}-${quizId}`,
        source: boardId,
        target: quizId,
        style: { stroke: "rgba(249,115,22,0.45)", strokeDasharray: "4 4" },
      });
    }

    if (i < outline.length - 1) {
      edges.push({
        id: `edge-rail-${i}-${i + 1}`,
        source: boardId,
        target: `board-${i + 1}`,
        animated: isActive,
        style: {
          stroke: isActive ? "#F97316" : "rgba(148,163,184,0.5)",
          strokeWidth: isActive ? 2.5 : 1.5,
        },
      });
    }
  }

  const stackCounts = new Map<number, number>();
  for (const detour of detourNodes) {
    const parentIdx = Math.max(0, detour.parentSectionIndex);
    const stackIdx = stackCounts.get(parentIdx) || 0;
    stackCounts.set(parentIdx, stackIdx + 1);

    const detourId = `detour-${detour.id}`;
    nodes.push({
      id: detourId,
      type: "detour",
      position: {
        x: parentIdx * STAGE_BEAT_STRIDE_X,
        y: STAGE_DETOUR_BASE_Y + stackIdx * STAGE_DETOUR_STEP_Y,
      },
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
    hasThought = false,
    hasQuiz = false,
    hasExhibit = false,
  } = params;
  const safeIndex = Math.max(0, sectionIndex);
  const baseX = safeIndex * STAGE_BEAT_STRIDE_X;

  switch (shot) {
    case "doctor_closeup":
      return { x: baseX + 190, y: 120, zoom: 0.92 };
    case "thought_idea":
      return { x: baseX + 200, y: hasThought ? -90 : 80, zoom: 1.04 };
    case "board_focus":
      return { x: baseX + 190, y: 145, zoom: 1.12 };
    case "exhibit_spotlight":
      return hasExhibit
        ? { x: baseX + 605, y: 155, zoom: 1.08 }
        : { x: baseX + 190, y: 490, zoom: 1.04 };
    case "checkpoint_stage":
      return { x: baseX + (hasQuiz ? 585 : 190), y: hasQuiz ? 490 : 270, zoom: 1.06 };
    case "journey_overview": {
      const count = Math.max(1, totalBeats);
      const centerX = ((count - 1) * STAGE_BEAT_STRIDE_X) / 2 + 190;
      return { x: centerX, y: 210, zoom: 0.56 };
    }
  }
}
