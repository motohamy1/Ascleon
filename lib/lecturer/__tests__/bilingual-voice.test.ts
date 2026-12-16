import { describe, expect, it, vi } from "vitest";
import {
  buildBilingualLanguageDirective,
  getProfessorSpeechStyle,
  LECTURER_PROFESSOR_VOICES,
  measureArabicScriptRatio,
  needsBilingualRewrite,
  normalizeLecturerNarrationForSpeech,
  resolveProfessorVoiceId,
  synthesizeLecturerBeatAudio,
} from "@/lib/lecturer/bilingual-voice";
import {
  clampPageToScope,
  computeAdaptiveBeatCount,
  isPageWithinScope,
  MAX_LECTURER_PAGE_SPAN,
} from "@/lib/lecturer/scope";

const { mockCallGeminiTtsAudioWithMeta, mockUploadWhiteboardAsset } = vi.hoisted(() => ({
  mockCallGeminiTtsAudioWithMeta: vi.fn(),
  mockUploadWhiteboardAsset: vi.fn(),
}));

vi.mock("@/lib/whiteboard/ai-client", () => ({
  callStructuredJson: vi.fn(),
  callGeminiTtsAudioWithMeta: mockCallGeminiTtsAudioWithMeta,
}));

vi.mock("@/lib/whiteboard/blob", () => ({
  uploadWhiteboardAsset: mockUploadWhiteboardAsset,
}));

describe("Phase 1: Bilingual Professor Voice & Hard Scope Lock", () => {
  it("curates strictly 2 professor personas (Charon male & Sulafat female) and maps legacy IDs", () => {
    expect(LECTURER_PROFESSOR_VOICES).toHaveLength(2);
    expect(LECTURER_PROFESSOR_VOICES.map((v) => v.id)).toEqual(["Charon", "Sulafat"]);
    expect(resolveProfessorVoiceId(undefined)).toBe("Charon");
    expect(resolveProfessorVoiceId("Puck")).toBe("Charon");
    expect(resolveProfessorVoiceId("Kore")).toBe("Sulafat");
    expect(resolveProfessorVoiceId("Aoede")).toBe("Sulafat");
    expect(resolveProfessorVoiceId("Sulafat")).toBe("Sulafat");
  });

  it("flags token Arabic greeting + English body drift and accepts authentic Egyptian code-switching", () => {
    const drifted =
      "أهلاً بيكم في محاضرتنا! Today we are going to discuss diabetic ketoacidosis and how insulin deficiency triggers lipolysis and ketone body formation.";
    expect(needsBilingualRewrite(drifted, "mixed")).toBe(true);
    expect(needsBilingualRewrite(drifted, "en")).toBe(false);

    const authentic =
      "ركز معايا بقى في الـ pathophysiology ده. لما الـ insulin يقل، الجسم مش قادر يدخّل الـ glucose جوه الـ cells، فبيبدأ يكسر الـ fatty acids ويطلع ketone bodies ترفع الـ acidosis.";
    const ratio = measureArabicScriptRatio(authentic);
    expect(ratio.arabicRatio).toBeGreaterThan(0.5);
    expect(needsBilingualRewrite(authentic, "mixed")).toBe(false);
  });

  it("normalizes symbols in Arabic for mixed/ar mode and in English for en mode", () => {
    const raw = "K+ >= 3.3 mEq/L -> start insulin";
    const mixedSpoken = normalizeLecturerNarrationForSpeech(raw, "mixed");
    expect(mixedSpoken).toContain("أكبر من أو يساوي");
    expect(mixedSpoken).toContain("وده بيؤدي لـ");
    expect(mixedSpoken).not.toContain("leading to");
    expect(mixedSpoken).not.toContain("greater than");

    const enSpoken = normalizeLecturerNarrationForSpeech(raw, "en");
    expect(enSpoken).toContain("greater than or equal to");
    expect(enSpoken).toContain("leading to");
  });

  it("synthesizes audio exclusively via Gemini Native TTS (never OpenAI) with Egyptian style", async () => {
    const fakeWav = Buffer.alloc(44 + 48000, 0);
    fakeWav.write("RIFF", 0);
    fakeWav.write("WAVE", 8);
    fakeWav.write("fmt ", 12);
    fakeWav.writeUInt32LE(16, 16);
    fakeWav.writeUInt16LE(1, 20);
    fakeWav.writeUInt16LE(1, 22);
    fakeWav.writeUInt32LE(24000, 24);
    fakeWav.writeUInt32LE(48000, 28);
    fakeWav.write("data", 36);
    fakeWav.writeUInt32LE(48000, 40);

    mockCallGeminiTtsAudioWithMeta.mockResolvedValueOnce({
      buffer: fakeWav,
      model: "gemini-3.8-flash-tts",
    });
    mockUploadWhiteboardAsset.mockResolvedValueOnce({
      url: "https://cdn.example.com/beat-0.wav",
      rawUrl: "https://cdn.example.com/beat-0.wav",
    });

    const result = await synthesizeLecturerBeatAudio({
      lessonId: "board-1",
      sectionIndex: 0,
      narration: "خد بالك من الـ serum potassium لو أقل من 3.3",
      language: "mixed",
      voiceId: "Sulafat",
    });

    expect(result.voiceId).toBe("Sulafat");
    expect(result.model).toBe("gemini-3.8-flash-tts");
    expect(result.audioDurationMs).toBe(1000);
    expect(mockCallGeminiTtsAudioWithMeta).toHaveBeenCalledWith(
      expect.objectContaining({
        voiceId: "Sulafat",
        style: getProfessorSpeechStyle("mixed", "Sulafat"),
      })
    );
    expect(buildBilingualLanguageDirective("mixed")).toContain("60%");
  });

  it("enforces Hard Scope Lock (max 25 pages) and adaptive beat counts", () => {
    expect(MAX_LECTURER_PAGE_SPAN).toBe(25);
    expect(computeAdaptiveBeatCount(1)).toBe(3);
    expect(computeAdaptiveBeatCount(3)).toBe(4);
    expect(computeAdaptiveBeatCount(6)).toBe(5);
    expect(computeAdaptiveBeatCount(10)).toBe(7);

    const scope = { startPage: 12, endPage: 18 };
    expect(clampPageToScope(5, scope)).toBe(12);
    expect(clampPageToScope(25, scope)).toBe(18);
    expect(isPageWithinScope(15, scope)).toBe(true);
    expect(isPageWithinScope(19, scope)).toBe(false);
  });
});
