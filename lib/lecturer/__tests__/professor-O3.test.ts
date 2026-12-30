import { describe, expect, it } from "vitest";
import {
  computeProfessorMouthDrive,
  resolveProfessorPerformance,
} from "../professor/performance";

describe("Professor O3 — Book, Stick, Gaze & Lip-Sync Performance", () => {
  it("never hides the pointer stick on pause and performs zero extra page flips on repeated same page", () => {
    const paused = resolveProfessorPerformance({
      stageMode: "teaching",
      cue: null,
      activeMarkId: "sec-0-op-1",
      sourcePage: 12,
      prevSourcePage: 12,
      prevFlipCount: 1,
      timingConfidence: "aligned",
      isPaused: true,
      isLiveActive: false,
    });
    expect(paused.stickVisible).toBe(true);
    expect(paused.stickPose).toBe("rest_ready");
    expect(paused.pageFlipCount).toBe(1);
    expect(paused.bookPose).not.toBe("turn_page");

    const turned = resolveProfessorPerformance({
      stageMode: "teaching",
      cue: null,
      activeMarkId: "sec-0-op-1",
      sourcePage: 14,
      prevSourcePage: 12,
      prevFlipCount: 1,
      timingConfidence: "aligned",
      isPaused: false,
      isLiveActive: false,
    });
    expect(turned.stickVisible).toBe(true);
    expect(turned.bookPose).toBe("turn_page");
    expect(turned.gazeTarget).toBe("book");
    expect(turned.pageFlipCount).toBe(2);
    expect(turned.pageFlipToken).toBe(2);
  });

  it("refuses precision pointing when timing confidence is estimated or degraded", () => {
    const degraded = resolveProfessorPerformance({
      stageMode: "teaching",
      cue: null,
      activeMarkId: "sec-0-op-2",
      sourcePage: 12,
      prevSourcePage: 12,
      prevFlipCount: 0,
      timingConfidence: "estimated",
      isPaused: false,
      isLiveActive: false,
    });
    expect(degraded.precisionAllowed).toBe(false);
    expect(degraded.stickPose).toBe("rest_ready");
  });

  it("looks at the student and tucks the stick while listening or checking understanding", () => {
    const listening = resolveProfessorPerformance({
      stageMode: "listening_aside",
      cue: null,
      activeMarkId: "sec-0-op-1",
      sourcePage: 12,
      prevSourcePage: 12,
      prevFlipCount: 0,
      timingConfidence: "measured",
      isPaused: false,
      isLiveActive: true,
      liveVoiceStatus: "listening",
    });
    expect(listening.intent).toBe("listen_student");
    expect(listening.gazeTarget).toBe("student");
    expect(listening.stickPose).toBe("tuck_for_question");
    expect(listening.stickVisible).toBe(true);
  });

  it("keeps mouth strictly closed during student speech, pause, mute, or interrupt, and opens swiftly for professor speech", () => {
    const levels = { outputRms: 0.45, mouthOpen: 0.85, f1Low: 0.8, f2Mid: 0.3, sibilantHigh: 0.05 };

    const openStep = computeProfessorMouthDrive({
      prevOpen: 0,
      dtSec: 0.045,
      levels,
      professorIsSpeaking: true,
      studentIsSpeaking: false,
      isPaused: false,
      isMuted: false,
      isInterrupted: false,
    });
    expect(openStep.mouthOpen).toBeGreaterThan(0.45);

    for (const gate of [
      { studentIsSpeaking: true, isPaused: false, isMuted: false, isInterrupted: false },
      { studentIsSpeaking: false, isPaused: true, isMuted: false, isInterrupted: false },
      { studentIsSpeaking: false, isPaused: false, isMuted: true, isInterrupted: false },
      { studentIsSpeaking: false, isPaused: false, isMuted: false, isInterrupted: true },
    ]) {
      const closed = computeProfessorMouthDrive({
        prevOpen: 0.6,
        dtSec: 0.06,
        levels,
        professorIsSpeaking: true,
        ...gate,
      });
      expect(closed.mouthOpen).toBeLessThan(0.15);
      expect(closed.funnelAmount).toBe(0);
    }
  });
});
