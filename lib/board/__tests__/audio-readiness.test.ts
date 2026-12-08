import { describe, expect, it } from "vitest";
import {
  computeAudioPrepProgress,
  computeLaunchThreshold,
  getAudioPlaybackReadiness,
  isSectionAudioSettled,
} from "@/lib/board/audio-readiness";
import { LessonVoiceSectionTrack } from "@/types/lesson-board";

describe("computeLaunchThreshold", () => {
  it("requires 100% of sections for 1–2 sections and N-1 for 3+ sections", () => {
    expect(computeLaunchThreshold(0)).toBe(0);
    expect(computeLaunchThreshold(1)).toBe(1);
    expect(computeLaunchThreshold(2)).toBe(2);
    expect(computeLaunchThreshold(3)).toBe(2);
    expect(computeLaunchThreshold(4)).toBe(3);
    expect(computeLaunchThreshold(5)).toBe(4);
    expect(computeLaunchThreshold(6)).toBe(5);
  });
});

describe("isSectionAudioSettled & computeAudioPrepProgress", () => {
  it("treats ready-with-url and failed as settled, ignoring planned/generating", () => {
    const sections: LessonVoiceSectionTrack[] = [
      { status: "ready", audioUrl: "/api/audio/0.wav", cues: [] },
      { status: "ready", cues: [] },
      { status: "failed", cues: [] },
      { status: "generating", cues: [] },
      { status: "planned", cues: [] },
    ];

    expect(isSectionAudioSettled(sections[0])).toBe(true);
    expect(isSectionAudioSettled(sections[1])).toBe(false);
    expect(isSectionAudioSettled(sections[2])).toBe(true);
    expect(isSectionAudioSettled(sections[3])).toBe(false);
    expect(isSectionAudioSettled(sections[4])).toBe(false);
    expect(isSectionAudioSettled(undefined)).toBe(false);

    expect(computeAudioPrepProgress(sections, 5)).toEqual({
      ready: 1,
      failed: 1,
      total: 5,
    });
  });
});

describe("getAudioPlaybackReadiness", () => {
  const readyTrack: LessonVoiceSectionTrack = {
    status: "ready",
    audioUrl: "/api/whiteboard/audio/sec-0.wav",
    audioDurationMs: 14_000,
    cues: [],
  };

  it("buffers when server audio status is planned or generating", () => {
    expect(
      getAudioPlaybackReadiness(
        { status: "planned", cues: [] },
        {
          hasDecodedBuffer: false,
          isUrlFailed: false,
          isBufferTooShort: false,
          audioContextState: "running",
        }
      )
    ).toBe("buffer");

    expect(
      getAudioPlaybackReadiness(
        { status: "generating", cues: [] },
        {
          hasDecodedBuffer: false,
          isUrlFailed: false,
          isBufferTooShort: false,
          audioContextState: "running",
        }
      )
    ).toBe("buffer");
  });

  it("buffers when status is ready with an audioUrl that is not decoded yet", () => {
    expect(
      getAudioPlaybackReadiness(readyTrack, {
        hasDecodedBuffer: false,
        isUrlFailed: false,
        isBufferTooShort: false,
        audioContextState: "running",
      })
    ).toBe("buffer");
  });

  it("prompts for 1-tap audio unlock when buffer is ready but AudioContext is suspended", () => {
    expect(
      getAudioPlaybackReadiness(readyTrack, {
        hasDecodedBuffer: true,
        isUrlFailed: false,
        isBufferTooShort: false,
        audioContextState: "suspended",
      })
    ).toBe("unlock-audio");
  });

  it("plays real audio when buffer is healthy and AudioContext is running", () => {
    expect(
      getAudioPlaybackReadiness(readyTrack, {
        hasDecodedBuffer: true,
        isUrlFailed: false,
        isBufferTooShort: false,
        audioContextState: "running",
      })
    ).toBe("play-audio");
  });

  it("falls back to virtual clock for offline showcase presets (ready without audioUrl)", () => {
    expect(
      getAudioPlaybackReadiness(
        { status: "ready", audioDurationMs: 11_000, cues: [] },
        {
          hasDecodedBuffer: false,
          isUrlFailed: false,
          isBufferTooShort: false,
          audioContextState: "running",
        }
      )
    ).toBe("virtual-clock");
  });

  it("falls back to virtual clock on failed status, failed fetch/decode, or corrupt short buffer", () => {
    expect(
      getAudioPlaybackReadiness(
        { status: "failed", cues: [] },
        {
          hasDecodedBuffer: false,
          isUrlFailed: false,
          isBufferTooShort: false,
          audioContextState: "running",
        }
      )
    ).toBe("virtual-clock");

    expect(
      getAudioPlaybackReadiness(readyTrack, {
        hasDecodedBuffer: false,
        isUrlFailed: true,
        isBufferTooShort: false,
        audioContextState: "running",
      })
    ).toBe("virtual-clock");

    expect(
      getAudioPlaybackReadiness(readyTrack, {
        hasDecodedBuffer: true,
        isUrlFailed: false,
        isBufferTooShort: true,
        audioContextState: "running",
      })
    ).toBe("virtual-clock");
  });
});
