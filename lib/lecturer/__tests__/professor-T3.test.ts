import { describe, expect, it } from "vitest";
import { layoutBoardOps, revealAt } from "@/lib/board/ops-layout";
import { projectProfessorStageState } from "@/lib/lecturer/professor/project";
import type { LessonSection } from "@/types/lesson-board";
import type { LectureSectionSpec } from "@/types/lecturer";

function baseInput(overrides: Partial<Parameters<typeof projectProfessorStageState>[0]> = {}) {
  const section: LectureSectionSpec = {
    sectionIndex: 0,
    title: "Potassium Check Before Insulin",
    clinicalPhase: "clinical_pearl",
    pageAnchor: 14,
    narrationScript: "Check potassium first. Compare both pathways. What comes next?",
    explanationCard: { summary: "Check K+ >= 3.3", bullets: ["Hold if < 3.3"] },
    boardOps: [
      { t: "title", text: "Potassium Threshold" },
      { t: "write", text: "Step 1: baseline K+" },
      { t: "write", text: "Step 2: hidden intermediate" },
      { t: "write", text: "Step 3: insulin decision" },
    ],
    audioDurationMs: 12_000,
    teachingCues: [
      {
        id: "c0",
        spokenText: "Check potassium first.",
        stageMode: "direct_talk",
        gesture: "podium_talk",
        revealOpIndices: [0, 3],
        thoughtBubble: { label: "Pearl", insight: "Check potassium first.", tone: "pearl" },
        startMs: 0,
        endMs: 4000,
      },
      {
        id: "c1",
        spokenText: "Now compare both pathways carefully.",
        stageMode: "board_mode",
        gesture: "point_board",
        revealOpIndices: [0, 1, 3],
        startMs: 4000,
        endMs: 8000,
      },
      {
        id: "c2",
        spokenText: "What would you give first when potassium is 2.9?",
        stageMode: "direct_talk",
        gesture: "ask_student",
        focusTarget: "quiz-0",
        socraticCheckIn: {
          prompt: "K+ is 2.9 mEq/L — what comes first?",
          options: ["Give potassium", "Start insulin"],
          correctIndex: 0,
        },
        thoughtBubble: {
          label: "Hint",
          insight: "Always give potassium first here",
          tone: "trap",
        },
        startMs: 8000,
        endMs: 12_000,
      },
    ],
    highYieldSuggestions: [],
  };

  return {
    sessionId: "sess-1",
    playbackGeneration: 1,
    outline: [{ sectionIndex: 0, title: section.title, clinicalPhase: section.clinicalPhase, pageAnchor: 14 }],
    sections: [section],
    activeSectionIndex: 0,
    sectionElapsedMs: 1000,
    sectionDurationMs: 12_000,
    playbackStatus: "playing" as const,
    timingConfidence: "measured" as const,
    isPlaying: true,
    isLiveActive: false,
    isOverview: false,
    isFreeRoam: false,
    activeCheckInCueKey: null,
    handledCheckInKeys: new Set<string>(),
    detourSnapshot: null,
    scopedPages: [],
    scope: { type: "topic" as const, startPage: 10, endPage: 20, topicTitle: "DKA" },
    syncPdfPages: true,
    currentPdfPage: 14,
    lastAutoSyncedPdfPage: 14,
    pdfOwnedByUser: false,
    ...overrides,
  };
}

describe("T3: Pure Stage Projection & Exact Reveal Membership", () => {
  it("projects sparse revealOpIndices [0, 3] with ZERO prefix leakage in both projection and revealAt", () => {
    const proj = projectProfessorStageState(baseInput({ sectionElapsedMs: 500 }));
    expect(proj.revealedOpIndices).toEqual([0, 3]);
    expect(proj.revealedOpIndices).not.toContain(1);
    expect(proj.revealedOpIndices).not.toContain(2);
    expect(proj.legacyFallback).toBe(false);

    const lessonSec: LessonSection = {
      id: "s0",
      title: "Potassium Threshold",
      kind: "mechanism",
      nodes: [],
      script: [],
      ops: [
        { t: "title", text: "Potassium Threshold" },
        { t: "write", text: "Op 1" },
        { t: "write", text: "Op 2" },
        { t: "write", text: "Op 3" },
      ],
    };
    const layout = layoutBoardOps({ lessonId: "t3", section: lessonSec, sectionIndex: 0, links: [] });
    const frame = revealAt(layout, 0.5, { revealedOpIndices: [0, 3], activeOpIndex: 3 });

    const op1Prims = layout.primitives.filter((p) => p.opIndex === 1);
    const op2Prims = layout.primitives.filter((p) => p.opIndex === 2);
    const op0Prims = layout.primitives.filter((p) => p.opIndex === 0);
    const op3Prims = layout.primitives.filter((p) => p.opIndex === 3);

    expect(op0Prims.length).toBeGreaterThan(0);
    expect(op3Prims.length).toBeGreaterThan(0);
    expect(op1Prims.every((p) => frame.progressById[p.id] === 0)).toBe(true);
    expect(op2Prims.every((p) => frame.progressById[p.id] === 0)).toBe(true);
    expect(op0Prims.every((p) => frame.progressById[p.id] === 1)).toBe(true);
    expect(op3Prims.every((p) => frame.progressById[p.id] > 0)).toBe(true);
  });

  it("never hides the board during direct_talk or live aside", () => {
    const directTalk = projectProfessorStageState(baseInput({ sectionElapsedMs: 500, isLiveActive: false }));
    expect(directTalk.confirmedCue?.stageMode).toBe("direct_talk");
    expect(directTalk.boardVisible).toBe(true);

    const liveAside = projectProfessorStageState(baseInput({ sectionElapsedMs: 5000, isLiveActive: true }));
    expect(liveAside.mode).toBe("listening_aside");
    expect(liveAside.boardVisible).toBe(true);
    expect(liveAside.revealedOpIndices).toEqual([0, 1, 3]);
  });

  it("keeps frame 0 oriented with zero future answers leaked and suppresses duplicate/spoiling thoughts", () => {
    const frame0 = projectProfessorStageState(baseInput({ sectionElapsedMs: 0, isPlaying: false }));
    expect(frame0.mode).toBe("orient");
    expect(frame0.boardVisible).toBe(true);
    expect(frame0.openingQuestion).toContain("Potassium Check Before Insulin");
    expect(frame0.quizActionable).toBe(false);
    expect(frame0.hideFutureAnswers).toBe(true);
    // Duplicate of spokenText is suppressed
    expect(frame0.thoughtAnnotation).toBeNull();

    // Spoiler thought during unsubmitted check-in (before quiz is actionable) is suppressed
    const spoilerCheck = projectProfessorStageState(
      baseInput({ sectionElapsedMs: 8200, activeCheckInCueKey: "0:c2" })
    );
    expect(spoilerCheck.pendingCheckIn?.cueKey).toBe("0:c2");
    expect(spoilerCheck.thoughtAnnotation?.insight ?? "").not.toContain("Give potassium");
  });

  it("drops future marks on backwards seek and holds camera when paused or user-roaming", () => {
    const forward = projectProfessorStageState(baseInput({ sectionElapsedMs: 5000 }));
    expect(forward.revealedOpIndices).toEqual([0, 1, 3]);

    const rewound = projectProfessorStageState(
      baseInput({ sectionElapsedMs: 500, playbackGeneration: 2 })
    );
    expect(rewound.revealedOpIndices).toEqual([0, 3]);

    const paused = projectProfessorStageState(baseInput({ sectionElapsedMs: 5000, isPlaying: false }));
    expect(paused.cameraIntent.action).toBe("hold");

    const roaming = projectProfessorStageState(baseInput({ sectionElapsedMs: 5000, isFreeRoam: true }));
    expect(roaming.cameraIntent.authority).toBe("user");
  });

  it("stays visible with unobtrusive status during buffering/degraded timing and handles legacy sections", () => {
    const buffering = projectProfessorStageState(
      baseInput({ playbackStatus: "buffering", timingConfidence: "degraded" })
    );
    expect(buffering.boardVisible).toBe(true);
    expect(buffering.precisionGesturesAllowed).toBe(false);
    expect(buffering.statusNotice).not.toBeNull();

    const legacySec: LectureSectionSpec = {
      sectionIndex: 0,
      title: "Legacy Beat",
      clinicalPhase: "mechanism",
      pageAnchor: 1,
      narrationScript: "Legacy",
      explanationCard: { summary: "S", bullets: [] },
      boardOps: [
        { t: "title", text: "Legacy Beat" },
        { t: "write", text: "Point 1" },
        { t: "write", text: "Point 2" },
      ],
      highYieldSuggestions: [],
    };
    const legacyProj = projectProfessorStageState(
      baseInput({ sections: [legacySec], sectionElapsedMs: 6000, sectionDurationMs: 12_000 })
    );
    expect(legacyProj.legacyFallback).toBe(true);
    expect(legacyProj.revealedOpIndices.length).toBeGreaterThanOrEqual(1);
    expect(legacyProj.boardVisible).toBe(true);
  });
});
