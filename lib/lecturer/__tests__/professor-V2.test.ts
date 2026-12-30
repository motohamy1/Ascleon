import { describe, expect, it } from "vitest";
import {
  buildSilentLecturerContextPayload,
  classifyDetourOutcome,
  computeClauseResumeOffsetMs,
  isStalePlaybackEvent,
} from "@/lib/lecturer/professor/turns";
import { resolveProfessorVoiceProfile } from "@/lib/lecturer/professor/speech";
import type { CueAnchorMap, TeachingCue } from "@/types/lecturer";

describe("V2: Unified Delivery Envelope, Clause Resume & Silent Context Transfer", () => {
  it("fences stale session/generation/sequence events while allowing backwards seek via bumped generation", () => {
    const active = { sessionId: "sess-1", playbackGeneration: 2, lastSeq: 10 };

    // Older session rejected
    expect(
      isStalePlaybackEvent(
        { sessionId: "sess-0", playbackGeneration: 99, seq: 999 },
        active
      )
    ).toBe(true);

    // Older generation rejected
    expect(
      isStalePlaybackEvent(
        { sessionId: "sess-1", playbackGeneration: 1, seq: 999 },
        active
      )
    ).toBe(true);

    // Duplicate or older sequence within same generation rejected
    expect(
      isStalePlaybackEvent(
        { sessionId: "sess-1", playbackGeneration: 2, seq: 10 },
        active
      )
    ).toBe(true);
    expect(
      isStalePlaybackEvent(
        { sessionId: "sess-1", playbackGeneration: 2, seq: 9 },
        active
      )
    ).toBe(true);

    // Forward sequence accepted
    expect(
      isStalePlaybackEvent(
        { sessionId: "sess-1", playbackGeneration: 2, seq: 11 },
        active
      )
    ).toBe(false);

    // Backwards seek bumps playbackGeneration and resets seq -> accepted
    expect(
      isStalePlaybackEvent(
        { sessionId: "sess-1", playbackGeneration: 3, seq: 0 },
        active
      )
    ).toBe(false);
  });

  it("resumes at nearest prior clause/cue boundary, never mid-word and never resetting to beat start", () => {
    const cues: TeachingCue[] = [
      {
        id: "c0",
        spokenText: "First sentence.",
        stageMode: "board_mode",
        gesture: "point_board",
        startMs: 0,
        endMs: 3000,
      },
      {
        id: "c1",
        spokenText: "Notice the left lobe infiltrate. Now compare the right side.",
        stageMode: "board_mode",
        gesture: "point_board",
        startMs: 3000,
        endMs: 9000,
      },
    ];
    const anchorMap: CueAnchorMap = {
      version: 1,
      audioHash: "abcd1234abcd1234",
      normalizationVersion: 2,
      provenance: "provider_timestamps",
      confidence: "measured",
      totalDurationMs: 9000,
      cues: [
        { cueId: "c0", startMs: 0, endMs: 3000 },
        {
          cueId: "c1",
          startMs: 3000,
          endMs: 9000,
          phrases: [
            { text: "Notice the left lobe infiltrate.", startMs: 3000, endMs: 5800 },
            { text: "Now compare the right side.", startMs: 5900, endMs: 9000 },
          ],
        },
      ],
    };

    // Mid-second phrase -> resumes at 5900ms (start of that clause), NOT 0 and NOT 6750
    expect(computeClauseResumeOffsetMs(cues, 6750, anchorMap)).toBe(5900);

    // Without anchorMap -> resumes at nearest cue start (3000ms), NOT 0
    expect(computeClauseResumeOffsetMs(cues, 6750, null)).toBe(3000);
  });

  it("classifies detour outcomes and flags redundant next cue if already answered", () => {
    expect(
      classifyDetourOutcome({
        question: "Can you explain slower?",
        reply: "Sure, let's slow down.",
      }).kind
    ).toBe("pace_change");

    expect(
      classifyDetourOutcome({
        question: "ممكن بالراحة شوية؟",
        reply: "أكيد.",
      }).kind
    ).toBe("pace_change");

    const covered = classifyDetourOutcome({
      question: "Why check serum potassium first?",
      reply:
        "Because insulin drives potassium inside cells rapidly, causing dangerous hypokalemia and cardiac arrhythmia if serum potassium starts below 3.3.",
      nextCueText: "Insulin drives potassium inside cells causing dangerous hypokalemia.",
    });
    expect(covered.skipNextCueIfAlreadyAnswered).toBe(true);

    expect(
      classifyDetourOutcome({
        question: "Walk me through an example case.",
        reply: "Suppose a patient arrives with tachypnea.",
      }).kind
    ).toBe("worked_example");
  });

  it("builds structured silent context payload without greeting resets or user-turn phrasing", () => {
    const payload = buildSilentLecturerContextPayload({
      sectionIndex: 2,
      beatTitle: "Potassium Threshold",
      scope: { type: "topic", startPage: 10, endPage: 18, topicTitle: "DKA" },
      anchorPage: 14,
      lastHeardClaim: "Hold insulin when K+ < 3.3 mEq/L.",
      openQuestion: "What do you give first if K+ is 2.9?",
      activeTargetId: "board-2",
      verifiedSourceIds: ["ev-14"],
      language: "mixed",
    });

    expect(payload).toContain("SILENT CONTEXT UPDATE");
    expect(payload).toContain("Do not read aloud");
    expect(payload).toContain("Potassium Threshold");
    expect(payload).toContain("pages 10-18");
    expect(payload).toContain("Hold insulin when K+ < 3.3 mEq/L.");
    expect(payload).toContain("What do you give first if K+ is 2.9?");
    expect(payload).toContain("ev-14");
    expect(payload).not.toContain("[LECTURE_INTERRUPT]");
  });

  it("keeps live professor voice identity pinned across Charon/Sulafat and rejects Puck default", () => {
    const charon = resolveProfessorVoiceProfile({ voiceId: "Charon", language: "mixed" });
    const sulafat = resolveProfessorVoiceProfile({ voiceId: "Sulafat", language: "mixed" });
    expect(charon.liveVoiceName).toBe("Charon");
    expect(sulafat.liveVoiceName).toBe("Sulafat");
    expect(resolveProfessorVoiceProfile({ voiceId: undefined, language: "en" }).liveVoiceName).toBe(
      "Charon"
    );
  });
});
