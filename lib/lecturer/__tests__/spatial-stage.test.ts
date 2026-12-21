import { describe, expect, it } from "vitest";
import {
  buildSpatialStageGraph,
  computeCameraTargetForShot,
  resolveDirectorKeyframe,
  STAGE_BEAT_STRIDE_X,
  STAGE_BOARD_Y,
  STAGE_CARD_Y,
  STAGE_DETOUR_BASE_Y,
  STAGE_DETOUR_STEP_Y,
  STAGE_EXHIBIT_OFFSET_X,
  STAGE_EXHIBIT_Y,
  STAGE_QUIZ_OFFSET_X,
  STAGE_QUIZ_Y,
  STAGE_THOUGHT_Y,
} from "@/lib/lecturer/spatial-stage";
import type {
  DetourNodeRecord,
  LectureOutlineItem,
  LectureSectionSpec,
} from "@/types/lecturer";

describe("Phase 2: Spatial Stage Layout, Director Keyframes & Camera Math", () => {
  it("resolves directorTrack keyframes by fraction and falls back cleanly when absent", () => {
    const withTrack: LectureSectionSpec = {
      sectionIndex: 0,
      title: "Insulin Shift",
      clinicalPhase: "mechanism",
      pageAnchor: 314,
      narrationScript: "Narration",
      explanationCard: { summary: "Summary", bullets: ["B1"] },
      boardOps: [{ t: "title", text: "Insulin Shift" }],
      thoughtWidget: { label: "Trap", insight: "Check K+ first", tone: "trap" },
      directorTrack: [
        { atFraction: 0, shot: "doctor_closeup", gesture: "podium_talk", focusTarget: "board-0" },
        { atFraction: 0.2, shot: "thought_idea", gesture: "thinking_bubble", focusTarget: "thought-0" },
        { atFraction: 0.45, shot: "board_focus", gesture: "point_board", focusTarget: "board-0" },
        { atFraction: 0.85, shot: "checkpoint_stage", gesture: "ask_student", focusTarget: "quiz-0" },
      ],
      highYieldSuggestions: [],
    };

    expect(resolveDirectorKeyframe(withTrack, 0.05, 0)).toEqual({
      stageMode: "direct_talk",
      shot: "doctor_closeup",
      gesture: "podium_talk",
      focusTarget: "board-0",
      thoughtVisible: false,
      activeCueIndex: 0,
      activeTeachingCue: null,
      activeThoughtBubble: null,
      revealedOpCount: null,
      socraticCheckIn: null,
    });
    expect(resolveDirectorKeyframe(withTrack, 0.25, 0)).toEqual({
      stageMode: "direct_talk",
      shot: "thought_idea",
      gesture: "thinking_bubble",
      focusTarget: "thought-0",
      thoughtVisible: true,
      activeCueIndex: 0,
      activeTeachingCue: null,
      activeThoughtBubble: { label: "Trap", insight: "Check K+ first", tone: "trap" },
      revealedOpCount: null,
      socraticCheckIn: null,
    });
    expect(resolveDirectorKeyframe(withTrack, 0.6, 0)).toEqual({
      stageMode: "board_mode",
      shot: "board_focus",
      gesture: "point_board",
      focusTarget: "board-0",
      thoughtVisible: true,
      activeCueIndex: 0,
      activeTeachingCue: null,
      activeThoughtBubble: { label: "Trap", insight: "Check K+ first", tone: "trap" },
      revealedOpCount: null,
      socraticCheckIn: null,
    });
    expect(resolveDirectorKeyframe(withTrack, 0.9, 0)).toEqual({
      stageMode: "board_mode",
      shot: "checkpoint_stage",
      gesture: "ask_student",
      focusTarget: "quiz-0",
      thoughtVisible: true,
      activeCueIndex: 0,
      activeTeachingCue: null,
      activeThoughtBubble: { label: "Trap", insight: "Check K+ first", tone: "trap" },
      revealedOpCount: null,
      socraticCheckIn: null,
    });

    // Fallback without directorTrack
    expect(resolveDirectorKeyframe(undefined, 0.1, 2).shot).toBe("doctor_closeup");
    expect(resolveDirectorKeyframe(undefined, 0.5, 2).shot).toBe("board_focus");
    expect(resolveDirectorKeyframe(undefined, 0.9, 2).shot).toBe("exhibit_spotlight");
  });

  it("resolves exact millisecond teachingCues switching between direct_talk and board_mode", () => {
    const withTeachingCues: LectureSectionSpec = {
      sectionIndex: 0,
      title: "DKA Potassium Trap",
      clinicalPhase: "clinical_pearl",
      pageAnchor: 146,
      narrationScript: "Full script",
      explanationCard: { summary: "S", bullets: ["B1"] },
      boardOps: [
        { t: "title", text: "DKA K+ Management" },
        { t: "bullets", items: ["Check K+", "Hold insulin if K+ < 3.3"] },
      ],
      audioDurationMs: 12000,
      teachingCues: [
        {
          id: "cue-0",
          spokenText: "Wait before pushing insulin.",
          stageMode: "direct_talk",
          gesture: "thinking_bubble",
          thoughtBubble: { label: "Exam Trap", insight: "Check serum K+ first", tone: "trap" },
          startMs: 0,
          endMs: 3500,
        },
        {
          id: "cue-1",
          spokenText: "Look at the board rule.",
          stageMode: "board_mode",
          gesture: "point_board",
          focusTarget: "board-0",
          revealOpIndices: [0, 1],
          startMs: 3500,
          endMs: 8000,
        },
        {
          id: "cue-2",
          spokenText: "What would you order first?",
          stageMode: "direct_talk",
          gesture: "ask_student",
          socraticCheckIn: { prompt: "K+ is 2.9 — what do you give first?" },
          startMs: 8000,
          endMs: 12000,
        },
      ],
      highYieldSuggestions: [],
    };

    const atStart = resolveDirectorKeyframe(withTeachingCues, 0.1, 0, 1200);
    expect(atStart.stageMode).toBe("direct_talk");
    expect(atStart.activeCueIndex).toBe(0);
    expect(atStart.activeThoughtBubble?.label).toBe("Exam Trap");
    expect(atStart.revealedOpCount).toBeNull();

    const onBoard = resolveDirectorKeyframe(withTeachingCues, 0.4, 0, 4800);
    expect(onBoard.stageMode).toBe("board_mode");
    expect(onBoard.activeCueIndex).toBe(1);
    expect(onBoard.activeThoughtBubble).toBeNull();
    expect(onBoard.revealedOpCount).toBe(2);

    const atCheckIn = resolveDirectorKeyframe(withTeachingCues, 0.8, 0, 9500);
    expect(atCheckIn.stageMode).toBe("direct_talk");
    expect(atCheckIn.shot).toBe("checkpoint_stage");
    expect(atCheckIn.socraticCheckIn?.prompt).toContain("2.9");
  });

  it("builds collision-free spatial graph for boards, thoughts, cards, quizzes, and stacked detours", () => {
    const outline: LectureOutlineItem[] = [
      { sectionIndex: 0, title: "Beat 1", clinicalPhase: "case_hook", pageAnchor: 10 },
      { sectionIndex: 1, title: "Beat 2", clinicalPhase: "mechanism", pageAnchor: 12 },
    ];
    const sections: Array<LectureSectionSpec | undefined> = [
      {
        sectionIndex: 0,
        title: "Beat 1",
        clinicalPhase: "case_hook",
        pageAnchor: 10,
        narrationScript: "Hook",
        explanationCard: { summary: "S1", bullets: ["B1"] },
        boardOps: [{ t: "title", text: "Beat 1" }],
        thoughtWidget: { label: "Intuition", insight: "Key insight", tone: "intuition" },
        layeredExhibit: {
          kind: "layered_illustration",
          title: "DKA Cascade",
          callouts: [{ id: "p1", xPct: 40, yPct: 50, label: "Ketones", tone: "pathology" }],
        },
        quizSpec: {
          question: "Q1?",
          options: ["A", "B"],
          correctIndex: 0,
          rationale: "Because A",
        },
        highYieldSuggestions: [],
      },
      undefined,
    ];
    const detours: DetourNodeRecord[] = [
      {
        id: "d1",
        parentSectionIndex: 0,
        question: "Why?",
        title: "Detour 1",
        summary: "Answer 1",
        createdAt: "2026-12-16T00:00:00Z",
      },
      {
        id: "d2",
        parentSectionIndex: 0,
        question: "And then?",
        title: "Detour 2",
        summary: "Answer 2",
        createdAt: "2026-12-16T00:01:00Z",
      },
    ];

    const { nodes, edges } = buildSpatialStageGraph({
      outline,
      sections,
      detourNodes: detours,
      activeSectionIndex: 0,
      activeFraction: 0.5,
      isPlaying: true,
    });

    expect(nodes.find((n) => n.id === "board-0")?.position).toEqual({ x: 0, y: STAGE_BOARD_Y });
    expect(nodes.find((n) => n.id === "board-1")?.position).toEqual({
      x: STAGE_BEAT_STRIDE_X,
      y: STAGE_BOARD_Y,
    });
    expect(nodes.find((n) => n.id === "thought-0")?.position).toEqual({ x: 20, y: STAGE_THOUGHT_Y });
    expect(nodes.find((n) => n.id === "card-0")?.position).toEqual({ x: 0, y: STAGE_CARD_Y });
    expect(nodes.find((n) => n.id === "exhibit-0")?.position).toEqual({
      x: STAGE_EXHIBIT_OFFSET_X,
      y: STAGE_EXHIBIT_Y,
    });
    expect(nodes.find((n) => n.id === "exhibit-0")?.type).toBe("layeredExhibit");
    expect(nodes.find((n) => n.id === "quiz-0")?.position).toEqual({
      x: STAGE_QUIZ_OFFSET_X,
      y: STAGE_QUIZ_Y,
    });
    expect(nodes.find((n) => n.id === "detour-d1")?.position).toEqual({
      x: 0,
      y: STAGE_DETOUR_BASE_Y,
    });
    expect(nodes.find((n) => n.id === "detour-d2")?.position).toEqual({
      x: 0,
      y: STAGE_DETOUR_BASE_Y + STAGE_DETOUR_STEP_Y,
    });

    expect(edges.some((e) => e.source === "board-0" && e.target === "board-1")).toBe(true);
    expect(edges.some((e) => e.source === "board-0" && e.target === "thought-0")).toBe(true);
    expect(edges.some((e) => e.source === "card-0" && e.target === "detour-d2")).toBe(true);
  });

  it("computes deterministic camera framing for all 6 shot types", () => {
    const closeup = computeCameraTargetForShot({
      shot: "doctor_closeup",
      sectionIndex: 1,
      totalBeats: 4,
    });
    expect(closeup.x).toBe(STAGE_BEAT_STRIDE_X + 190);
    expect(closeup.zoom).toBe(0.92);

    const thought = computeCameraTargetForShot({
      shot: "thought_idea",
      sectionIndex: 1,
      totalBeats: 4,
      hasThought: true,
    });
    expect(thought.y).toBe(-90);

    const board = computeCameraTargetForShot({
      shot: "board_focus",
      sectionIndex: 2,
      totalBeats: 4,
    });
    expect(board.zoom).toBe(1.12);

    const exhibit = computeCameraTargetForShot({
      shot: "exhibit_spotlight",
      sectionIndex: 0,
      totalBeats: 4,
      hasExhibit: true,
    });
    expect(exhibit.x).toBe(605);
    expect(exhibit.y).toBe(155);

    const checkpoint = computeCameraTargetForShot({
      shot: "checkpoint_stage",
      sectionIndex: 0,
      totalBeats: 4,
      hasQuiz: true,
    });
    expect(checkpoint.x).toBe(585);
    expect(checkpoint.y).toBe(490);

    const overview = computeCameraTargetForShot({
      shot: "journey_overview",
      sectionIndex: 0,
      totalBeats: 3,
    });
    expect(overview.x).toBe(STAGE_BEAT_STRIDE_X + 190);
    expect(overview.zoom).toBe(0.56);
  });
});
