import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildAnchorMapFromPcmEnergy,
  buildAnchorMapFromProviderAlignment,
  computeAudioHash,
  CUE_ANCHOR_MAP_VERSION,
  validateAnchorMap,
} from "@/lib/lecturer/professor/alignment";
import { getAudioPlaybackReadiness } from "@/lib/board/audio-readiness";
import { compileLectureSection } from "@/lib/lecturer/compiler";

const { mockCallStructuredJson, mockSynthesizeLecturerBeatAudio } = vi.hoisted(() => ({
  mockCallStructuredJson: vi.fn(),
  mockSynthesizeLecturerBeatAudio: vi.fn(),
}));

vi.mock("@/lib/whiteboard/ai-client", () => ({
  callStructuredJson: mockCallStructuredJson,
  callGeminiTtsAudioWithMeta: vi.fn(),
}));

vi.mock("@/lib/lecturer/bilingual-voice", async () => {
  const actual = await vi.importActual<typeof import("@/lib/lecturer/bilingual-voice")>(
    "@/lib/lecturer/bilingual-voice"
  );
  return {
    ...actual,
    synthesizeLecturerBeatAudio: mockSynthesizeLecturerBeatAudio,
  };
});

function makeBurstWav(segments: Array<{ durationMs: number; amplitude: number }>, sampleRate = 24_000): Buffer {
  const totalSamples = segments.reduce(
    (sum, s) => sum + Math.round((s.durationMs / 1000) * sampleRate),
    0
  );
  const dataSize = totalSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);

  let sampleIdx = 0;
  for (const seg of segments) {
    const count = Math.round((seg.durationMs / 1000) * sampleRate);
    for (let i = 0; i < count; i++) {
      const val =
        seg.amplitude > 0
          ? Math.sin((2 * Math.PI * 260 * i) / sampleRate) * seg.amplitude
          : 0;
      buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(val * 32767))), 44 + sampleIdx * 2);
      sampleIdx++;
    }
  }
  return buf;
}

describe("V3: Cue Alignment Provenance, PCM Pause Snapping & Audio Engine Contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("computes deterministic audio hashes that change when bytes change", () => {
    const a = makeBurstWav([{ durationMs: 200, amplitude: 0.2 }]);
    const b = makeBurstWav([{ durationMs: 200, amplitude: 0.3 }]);
    expect(computeAudioHash(a)).toBe(computeAudioHash(a));
    expect(computeAudioHash(a)).not.toBe(computeAudioHash(b));
  });

  it("builds measured CueAnchorMap from ElevenLabs character-level alignment across EN and MIX cues", () => {
    const cue1 = "Look at the chest X-ray.";
    const cue2 = "بص على الجزء اللي على الشمال، وخد بالك من الـ consolidation.";
    const spoken = `${cue1} ${cue2}`;
    const chars = Array.from(spoken);
    const stepSec = 0.08;
    const starts = chars.map((_, i) => Number((i * stepSec).toFixed(3)));
    const ends = chars.map((_, i) => Number(((i + 1) * stepSec).toFixed(3)));
    const totalMs = Math.round(chars.length * stepSec * 1000);

    const map = buildAnchorMapFromProviderAlignment({
      cueIds: ["cue-0", "cue-1"],
      cueTexts: [cue1, cue2],
      spokenText: spoken,
      characterAlignment: {
        characters: chars,
        characterStartTimesSeconds: starts,
        characterEndTimesSeconds: ends,
      },
      audioHash: "hash1234hash1234",
      normalizationVersion: 2,
      totalDurationMs: totalMs,
    });

    expect(map.version).toBe(CUE_ANCHOR_MAP_VERSION);
    expect(map.provenance).toBe("provider_timestamps");
    expect(map.confidence).toBe("measured");
    expect(map.cues).toHaveLength(2);
    expect(map.cues[0].endMs).toBeLessThanOrEqual(map.cues[1].startMs);
    expect(map.cues[1].phrases?.length).toBeGreaterThanOrEqual(2);
    expect(
      validateAnchorMap(map, {
        audioHash: "hash1234hash1234",
        normalizationVersion: 2,
        actualDurationMs: totalMs,
        cueCount: 2,
      }).valid
    ).toBe(true);
  });

  it("snaps interior cue boundaries to real PCM silence pauses within ±40ms", () => {
    // True pauses centered at 1200ms (1100..1300) and 2900ms (2800..3000)
    const wav = makeBurstWav([
      { durationMs: 1100, amplitude: 0.35 },
      { durationMs: 200, amplitude: 0 },
      { durationMs: 1500, amplitude: 0.35 },
      { durationMs: 200, amplitude: 0 },
      { durationMs: 1000, amplitude: 0.35 },
    ]);
    const totalMs = 4000;
    const map = buildAnchorMapFromPcmEnergy({
      wavBuffer: wav,
      cueIds: ["c0", "c1", "c2"],
      cueTexts: [
        "one two three four",
        "one two three four five six",
        "one two three four",
      ],
      audioHash: computeAudioHash(wav),
      normalizationVersion: 2,
      totalDurationMs: totalMs,
    });

    expect(map.provenance).toBe("energy_aligned");
    expect(map.confidence).toBe("aligned");
    expect(Math.abs(map.cues[0].endMs - 1200)).toBeLessThanOrEqual(40);
    expect(Math.abs(map.cues[1].endMs - 2900)).toBeLessThanOrEqual(40);
  });

  it("rejects stale, non-monotonic, mismatched-hash, or drifted anchor maps", () => {
    const valid = {
      version: 1 as const,
      audioHash: "aaaa1111aaaa1111",
      normalizationVersion: 2,
      provenance: "provider_timestamps" as const,
      confidence: "measured" as const,
      totalDurationMs: 4000,
      cues: [
        { cueId: "c0", startMs: 0, endMs: 2000 },
        { cueId: "c1", startMs: 2000, endMs: 4000 },
      ],
    };

    expect(
      validateAnchorMap(valid, {
        audioHash: "bbbb2222bbbb2222",
        normalizationVersion: 2,
        actualDurationMs: 4000,
        cueCount: 2,
      })
    ).toEqual({ valid: false, reason: "audio_hash_mismatch" });

    expect(
      validateAnchorMap(valid, {
        audioHash: "aaaa1111aaaa1111",
        normalizationVersion: 3,
        actualDurationMs: 4000,
        cueCount: 2,
      })
    ).toEqual({ valid: false, reason: "normalization_version_mismatch" });

    expect(
      validateAnchorMap(
        {
          ...valid,
          cues: [
            { cueId: "c0", startMs: 0, endMs: 2400 },
            { cueId: "c1", startMs: 2100, endMs: 4000 },
          ],
        },
        { actualDurationMs: 4000, cueCount: 2 }
      )
    ).toEqual({ valid: false, reason: "non_monotonic_cues" });

    expect(
      validateAnchorMap(valid, { actualDurationMs: 6000, cueCount: 2 })
    ).toEqual({ valid: false, reason: "duration_drift" });
  });

  it("propagates provider cueAnchorMap & voiceProfileMeta through compileLectureSection", async () => {
    mockCallStructuredJson.mockImplementation(async ({ validate }) => {
      const raw = {
        narrationScript: "First cue here. Second cue here.",
        explanationCard: { summary: "S", bullets: ["B1"] },
        boardOps: [{ t: "title", text: "Test Beat" }],
        teachingCues: [
          {
            id: "cue-0",
            spokenText: "First cue here.",
            stageMode: "direct_talk",
            gesture: "podium_talk",
          },
          {
            id: "cue-1",
            spokenText: "Second cue here.",
            stageMode: "board_mode",
            gesture: "point_board",
            revealOpIndices: [0],
          },
        ],
        highYieldSuggestions: [],
      };
      return { data: validate(raw), model: "gemini-4-hydrogen" };
    });

    const anchorMap = {
      version: 1 as const,
      audioHash: "1234567812345678",
      normalizationVersion: 2,
      provenance: "provider_timestamps" as const,
      confidence: "measured" as const,
      totalDurationMs: 5200,
      cues: [
        { cueId: "cue-0", startMs: 0, endMs: 1850 },
        { cueId: "cue-1", startMs: 1850, endMs: 5200 },
      ],
    };

    mockSynthesizeLecturerBeatAudio.mockResolvedValueOnce({
      audioUrl: "https://cdn.example.com/aligned.wav",
      audioDurationMs: 5200,
      model: "eleven_multilingual_v2",
      voiceId: "Charon",
      provider: "elevenlabs",
      cueAnchorMap: anchorMap,
      timingProvenance: "provider_timestamps",
    });

    const { section } = await compileLectureSection({
      lessonBoardId: "b1",
      sectionIndex: 0,
      outlineItem: {
        sectionIndex: 0,
        title: "Test Beat",
        clinicalPhase: "mechanism",
        pageAnchor: 1,
      },
      bookTitle: "Book",
      scope: { type: "topic", topicTitle: "T", startPage: 1, endPage: 2 },
      language: "en",
      voiceId: "Charon",
      segments: [{ pageNumber: 1, content: "Test content" }],
    });

    expect(section.timingProvenance).toBe("provider_timestamps");
    expect(section.cueAnchorMap).toEqual(anchorMap);
    expect(section.teachingCues?.[0].endMs).toBe(1850);
    expect(section.teachingCues?.[0].timingConfidence).toBe("measured");
    expect(section.voiceProfileMeta?.provider).toBe("elevenlabs");
  });

  it("keeps autoplay refusal in unlock-audio instead of virtual clock progression", () => {
    expect(
      getAudioPlaybackReadiness(
        {
          status: "ready",
          audioUrl: "https://cdn.example.com/beat.wav",
          audioDurationMs: 8000,
          cues: [],
        },
        {
          hasDecodedBuffer: true,
          isUrlFailed: false,
          isBufferTooShort: false,
          audioContextState: "suspended",
        }
      )
    ).toBe("unlock-audio");
  });
});
