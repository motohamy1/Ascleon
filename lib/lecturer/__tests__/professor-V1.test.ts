import { afterEach, describe, expect, it, vi } from "vitest";
import {
  normalizeSpeechWithProvenance,
  resolveProfessorVoiceProfile,
  SPEECH_NORMALIZATION_VERSION,
  stripLecturerBoilerplate,
} from "@/lib/lecturer/professor/speech";
import {
  ElevenLabsVoiceProvider,
  normalizeWavLoudness,
  resetElevenLabsVoiceRestrictionCache,
  validateWavBuffer,
} from "@/lib/lecturer/voice-provider";

function makeSineWav(params: {
  durationMs: number;
  amplitude: number;
  freqHz?: number;
  sampleRate?: number;
}): Buffer {
  const sampleRate = params.sampleRate ?? 24_000;
  const freqHz = params.freqHz ?? 220;
  const numSamples = Math.round((params.durationMs / 1000) * sampleRate);
  const dataSize = numSamples * 2;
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
  for (let i = 0; i < numSamples; i++) {
    const val = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * params.amplitude;
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(val * 32767))), 44 + i * 2);
  }
  return buf;
}

describe("V1: Natural Professor Speech, Pronunciation, Loudness & ElevenLabs Timestamps", () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };

  afterEach(() => {
    resetElevenLabsVoiceRestrictionCache();
    globalThis.fetch = originalFetch;
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("normalizes medical acronyms, units, decimals, negations & strips Markdown/tags with monotonic index map", () => {
    const raw =
      "[LECTURE_INTERRUPT] **K+ >= 3.3 mEq/L** -> avoid MRSA cover; SpO2 < 92% on 20–100 mg/L CRP | check CXR";
    const enRes = normalizeSpeechWithProvenance(raw, "en");

    expect(enRes.normalizationVersion).toBe(SPEECH_NORMALIZATION_VERSION);
    expect(enRes.displayText).toBe(raw);
    expect(enRes.spokenText).not.toContain("[LECTURE_INTERRUPT]");
    expect(enRes.spokenText).not.toContain("**");
    expect(enRes.spokenText).not.toContain("|");
    expect(enRes.spokenText).toContain("greater than or equal to");
    expect(enRes.spokenText).toContain("milliequivalents per liter");
    expect(enRes.spokenText).toContain("M R S A");
    expect(enRes.spokenText).toContain("chest X-ray");
    expect(enRes.preservedNumbers).toEqual(expect.arrayContaining(["3.3", "92", "20–100"]));
    expect(enRes.preservedNegations).toContain("avoid");
    expect(enRes.spokenToDisplayIndex.length).toBe(enRes.spokenText.length);
    for (let i = 1; i < enRes.spokenToDisplayIndex.length; i++) {
      expect(enRes.spokenToDisplayIndex[i]).toBeGreaterThanOrEqual(enRes.spokenToDisplayIndex[i - 1]);
      expect(enRes.spokenToDisplayIndex[i]).toBeLessThan(raw.length);
    }

    const mixedRaw = "أوعى تبدأ insulin لو K+ < 3.3 mEq/L، واستنى الـ ABG.";
    const mixedRes = normalizeSpeechWithProvenance(mixedRaw, "mixed");
    expect(mixedRes.spokenText).toContain("أقل من");
    expect(mixedRes.spokenText).toContain("A B G");
    expect(mixedRes.spokenText).toContain("أوعى");
    expect(mixedRes.preservedNegations).toContain("أوعى");

    // Ambiguous short abbreviations are not blindly expanded
    const ambigRes = normalizeSpeechWithProvenance("Evaluate MS and CA history.", "en");
    expect(ambigRes.spokenText).toContain("MS");
    expect(ambigRes.spokenText).toContain("CA");
  });

  it("strips Beat 2+ greetings, heading announcements, fake praise & premature outros", () => {
    expect(
      stripLecturerBoilerplate("Beat 2: أهلاً بيكم! هنا بنشوف الـ mechanism الأساسي في اللنج.", {
        sectionIndex: 1,
        isFinalBeat: false,
      })
    ).toBe("هنا بنشوف الـ mechanism الأساسي في اللنج.");

    expect(
      stripLecturerBoilerplate("Great job! Here is why potassium drops after insulin starts.", {
        sectionIndex: 1,
        isFinalBeat: false,
        afterCheckIn: true,
      })
    ).toBe("Here is why potassium drops after insulin starts.");

    expect(
      stripLecturerBoilerplate("Focus on the lower zone infiltrate. Now you're ready to handle any case!", {
        sectionIndex: 1,
        isFinalBeat: false,
      })
    ).toBe("Focus on the lower zone infiltrate.");
  });

  it("validates WAV buffers and rejects corrupt/truncated inputs", () => {
    const valid = makeSineWav({ durationMs: 500, amplitude: 0.2 });
    const report = validateWavBuffer(valid);
    expect(report.valid).toBe(true);
    expect(report.sampleRate).toBe(24_000);
    expect(report.channels).toBe(1);
    expect(report.durationMs).toBe(500);

    expect(validateWavBuffer(Buffer.alloc(10)).valid).toBe(false);
    expect(validateWavBuffer(Buffer.alloc(200)).valid).toBe(false);
  });

  it("normalizes quiet and loud speech WAVs within 3 LU without clipping or trimming onset consonants", () => {
    const quiet = makeSineWav({ durationMs: 800, amplitude: 0.04 });
    const loud = makeSineWav({ durationMs: 800, amplitude: 0.72 });

    const normQuiet = normalizeWavLoudness(quiet);
    const normLoud = normalizeWavLoudness(loud);
    const qRep = validateWavBuffer(normQuiet);
    const lRep = validateWavBuffer(normLoud);

    expect(Math.abs(qRep.rmsDb - lRep.rmsDb)).toBeLessThanOrEqual(3.0);
    expect(qRep.peak).toBeLessThanOrEqual(0.96);
    expect(lRep.peak).toBeLessThanOrEqual(0.96);

    // Ensure initial 10ms consonant energy isn't crushed (4ms ramp preserves most of first 10ms)
    let first10msPeak = 0;
    for (let i = 0; i < 240; i++) {
      first10msPeak = Math.max(first10msPeak, Math.abs(normQuiet.readInt16LE(44 + i * 2) / 32768));
    }
    expect(first10msPeak).toBeGreaterThan(0.08);
  });

  it("parses ElevenLabs /with-timestamps PCM + character alignment and discloses fallbacks", async () => {
    process.env.ELEVENLABS_API_KEY = "test-key";
    process.env.ELEVENLABS_VOICE_KAREEM = "voice-kareem-1";

    const wav = makeSineWav({ durationMs: 400, amplitude: 0.2 });
    const rawPcmBase64 = wav.subarray(44).toString("base64");
    const chars = ["H", "i", " ", "d", "o", "c"];
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          audio_base64: rawPcmBase64,
          alignment: {
            characters: chars,
            character_start_times_seconds: [0.0, 0.05, 0.1, 0.15, 0.22, 0.3],
            character_end_times_seconds: [0.05, 0.1, 0.15, 0.22, 0.3, 0.39],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    ) as typeof fetch;

    const provider = new ElevenLabsVoiceProvider();
    const res = await provider.synthesizeSpeech({
      text: "Hi doc",
      style: "calm professor",
      voiceId: "Charon",
    });

    expect(res.provider).toBe("elevenlabs");
    expect(res.voiceId).toBe("Charon");
    expect(res.durationMs).toBe(400);
    expect(res.characterAlignment?.characters).toEqual(chars);
    expect(res.fallbackReason).toBeUndefined();

    // When /with-timestamps fails (404/500), falls back to plain PCM with explicit fallbackReason
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("error", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(new Uint8Array(wav.subarray(44)), { status: 200 })
      ) as typeof fetch;

    const fallbackRes = await provider.synthesizeSpeech({
      text: "Hi doc",
      style: "calm professor",
      voiceId: "Sulafat",
    });
    expect(fallbackRes.provider).toBe("elevenlabs");
    expect(fallbackRes.voiceId).toBe("Sulafat");
    expect(fallbackRes.fallbackReason).toBe("elevenlabs_timestamps_http_503");
    expect(fallbackRes.characterAlignment).toBeUndefined();
  });

  it("falls back directly from 402 library voice to premade ElevenLabs /with-timestamps and caches restriction", async () => {
    process.env.ELEVENLABS_API_KEY = "test-key";
    process.env.ELEVENLABS_VOICE_KAREEM = "library-voice-kareem-free-blocked";

    const wav = makeSineWav({ durationMs: 400, amplitude: 0.2 });
    const rawPcmBase64 = wav.subarray(44).toString("base64");
    const chars = ["H", "i"];
    const alignmentPayload = {
      audio_base64: rawPcmBase64,
      alignment: {
        characters: chars,
        character_start_times_seconds: [0.0, 0.1],
        character_end_times_seconds: [0.1, 0.25],
      },
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ detail: { message: "Free users cannot use library voices via the API" } }),
          { status: 402, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(alignmentPayload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(alignmentPayload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );
    globalThis.fetch = fetchMock as typeof fetch;

    const provider = new ElevenLabsVoiceProvider();
    const first = await provider.synthesizeSpeech({
      text: "Hi",
      style: "calm",
      voiceId: "Charon",
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      "library-voice-kareem-free-blocked/with-timestamps?output_format=pcm_24000"
    );
    expect(String(fetchMock.mock.calls[1][0])).toContain(
      "JBFqnCBsd6RMkjVDRZzb/with-timestamps?output_format=pcm_24000"
    );
    expect(first.provider).toBe("elevenlabs");
    expect(first.characterAlignment?.characters).toEqual(chars);
    expect(first.fallbackReason).toBe("elevenlabs_library_voice_paid_only_using_premade");

    // Second call skips restricted library voice straight to premade (only 1 fetch call)
    const second = await provider.synthesizeSpeech({
      text: "Hi",
      style: "calm",
      voiceId: "Charon",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2][0])).toContain(
      "JBFqnCBsd6RMkjVDRZzb/with-timestamps?output_format=pcm_24000"
    );
    expect(second.provider).toBe("elevenlabs");
    expect(second.fallbackReason).toBe("elevenlabs_library_voice_paid_only_using_premade");
  });

  it("pins both Charon and Sulafat deterministically without defaulting to Puck", () => {
    const male = resolveProfessorVoiceProfile({
      voiceId: "Charon",
      language: "mixed",
      configuredProvider: "elevenlabs",
      hasElevenLabsKey: true,
    });
    const female = resolveProfessorVoiceProfile({
      voiceId: "Sulafat",
      language: "en",
      configuredProvider: "gemini",
      hasElevenLabsKey: false,
    });
    const legacyFallback = resolveProfessorVoiceProfile({
      voiceId: "Puck",
      language: "ar",
      configuredProvider: "elevenlabs",
      hasElevenLabsKey: true,
    });

    expect(male.voiceId).toBe("Charon");
    expect(male.liveVoiceName).toBe("Charon");
    expect(male.ttsProvider).toBe("elevenlabs");
    expect(female.voiceId).toBe("Sulafat");
    expect(female.liveVoiceName).toBe("Sulafat");
    expect(female.ttsProvider).toBe("gemini");
    expect(legacyFallback.voiceId).toBe("Charon");
    expect(legacyFallback.liveVoiceName).not.toBe("Puck");
  });
});
