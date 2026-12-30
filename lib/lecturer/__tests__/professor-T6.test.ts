import { describe, expect, it } from "vitest";
import { reduceCheckInInteraction } from "@/components/lecturer/stage/ProfessorQuestion";
import { projectProfessorStageState } from "../professor/project";
import { isStalePlaybackEvent } from "../professor/turns";

describe("Professor T6 — Question Flow, Retry Accounting & Interruption Recovery", () => {
  it("records exactly one graded attempt across wrong -> retry -> correct, and skips without recording", () => {
    const start = reduceCheckInInteraction(
      {
        cueKey: "0:q1",
        selectedIndex: null,
        outcome: "idle",
        attemptCount: 0,
        recordedAttempt: false,
      },
      { type: "select", optionIndex: 0, correctIndex: 1 }
    );
    expect(start.next.outcome).toBe("incorrect");
    expect(start.shouldRecordAttempt).toBe(true);

    // Duplicate click on same incorrect choice is ignored
    const dup = reduceCheckInInteraction(start.next, {
      type: "select",
      optionIndex: 0,
      correctIndex: 1,
    });
    expect(dup.shouldRecordAttempt).toBe(false);
    expect(dup.next.attemptCount).toBe(1);

    // Retry resets view without erasing recordedAttempt flag
    const retried = reduceCheckInInteraction(dup.next, { type: "retry" });
    expect(retried.next.outcome).toBe("idle");
    expect(retried.next.recordedAttempt).toBe(true);

    // Correct answer after retry does not double-record
    const solved = reduceCheckInInteraction(retried.next, {
      type: "select",
      optionIndex: 1,
      correctIndex: 1,
    });
    expect(solved.next.outcome).toBe("correct");
    expect(solved.shouldRecordAttempt).toBe(false);

    // Skip emits zero attempt records
    const skipped = reduceCheckInInteraction(
      {
        cueKey: "0:q2",
        selectedIndex: null,
        outcome: "idle",
        attemptCount: 0,
        recordedAttempt: false,
      },
      { type: "skip" }
    );
    expect(skipped.next.outcome).toBe("skipped");
    expect(skipped.shouldRecordAttempt).toBe(false);
  });

  it("restores pendingQuestionCueKey from detourSnapshot and gates future quiz answers", () => {
    const projected = projectProfessorStageState({
      sessionId: "sess-1",
      playbackGeneration: 2,
      outline: [
        {
          sectionIndex: 0,
          title: "Differentiating Options",
          clinicalPhase: "mechanism",
          pageAnchor: 4,
        },
      ],
      sections: [
        {
          sectionIndex: 0,
          title: "Differentiating Options",
          status: "ready",
          pageAnchor: 4,
          boardOps: [{ t: "title", text: "Compare A vs B" }],
          teachingCues: [
            {
              id: "q-cue",
              startMs: 0,
              endMs: 5000,
              spokenText: "Which clue separates Option A from Option B?",
              revealOpIndices: [0],
              socraticCheckIn: {
                prompt: "Which clue matters most?",
                options: ["Clue 1", "Clue 2"],
                correctIndex: 1,
              },
            },
          ],
          audioDurationMs: 6000,
        } as unknown as Parameters<typeof projectProfessorStageState>[0]["sections"][number],
      ],
      activeSectionIndex: 0,
      sectionElapsedMs: 1200,
      sectionDurationMs: 6000,
      playbackStatus: "paused",
      timingConfidence: "aligned",
      isPlaying: false,
      isLiveActive: false,
      isOverview: false,
      isFreeRoam: false,
      activeCheckInCueKey: null,
      handledCheckInKeys: new Set<string>(),
      detourSnapshot: {
        id: "snap-1",
        sessionId: "sess-1",
        playbackGeneration: 2,
        sectionIndex: 0,
        cueId: "q-cue",
        cueIndex: 0,
        lastHeardOffsetMs: 1200,
        clauseResumeOffsetMs: 0,
        lastHeardText: "Which clue separates Option A from Option B?",
        revealedMarkIds: ["sec-0-op-0"],
        activeTargetId: "sec-0-op-0",
        pendingQuestionCueKey: "0:q-cue",
        cameraOwnedByUser: false,
        sourcePage: 4,
        sourceQuote: null,
        createdAtMs: 100,
      },
      scopedPages: [],
      scope: { type: "range", startPage: 1, endPage: 10 },
      syncPdfPages: true,
      currentPdfPage: 4,
      lastAutoSyncedPdfPage: 4,
      pdfOwnedByUser: false,
    });

    expect(projected.pendingCheckIn?.cueKey).toBe("0:q-cue");
    expect(projected.mode).toBe("checking");
    expect(projected.hideFutureAnswers).toBe(true);
  });

  it("fences stale playback events across double interrupts and newer generations", () => {
    const active = { sessionId: "sess-1", playbackGeneration: 4, lastSeq: 12 };
    expect(
      isStalePlaybackEvent({ sessionId: "sess-1", playbackGeneration: 3, seq: 99 }, active)
    ).toBe(true);
    expect(
      isStalePlaybackEvent({ sessionId: "sess-1", playbackGeneration: 4, seq: 11 }, active)
    ).toBe(true);
    expect(
      isStalePlaybackEvent({ sessionId: "sess-1", playbackGeneration: 5, seq: 1 }, active)
    ).toBe(false);
  });
});
