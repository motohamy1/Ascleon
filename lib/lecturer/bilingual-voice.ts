import type { StudyLanguage } from "@/lib/language";
import { uploadWhiteboardAsset } from "@/lib/whiteboard/blob";
import {
  getProfessorSpeechStyle,
  normalizeLecturerNarrationForSpeech,
  resolveProfessorVoiceId,
  type ProfessorVoiceId,
} from "./professor-voices";
import {
  concatWavBuffers,
  getLecturerVoiceProvider,
} from "./voice-provider";

export * from "./professor-voices";

export async function synthesizeLecturerBeatAudio(params: {
  lessonId: string;
  sectionIndex: number;
  narration: string;
  language: StudyLanguage;
  voiceId?: string;
  preferredModel?: string;
  strictPin?: boolean;
  timeoutMs?: number;
}): Promise<{
  audioUrl: string;
  audioDurationMs: number;
  model: string;
  voiceId: ProfessorVoiceId;
}> {
  const {
    lessonId,
    sectionIndex,
    narration,
    language,
    voiceId,
    preferredModel,
    strictPin = false,
    timeoutMs,
  } = params;

  const resolvedVoice = resolveProfessorVoiceId(voiceId);
  const style = getProfessorSpeechStyle(language, resolvedVoice);
  const spokenText = normalizeLecturerNarrationForSpeech(narration, language);

  const provider = getLecturerVoiceProvider();
  const result = await provider.synthesizeSpeech({
    text: spokenText,
    style,
    voiceId: resolvedVoice,
    preferredModel,
    strictPin,
    allowFallbackOnPinFailure: true,
    timeoutMs: timeoutMs ?? 30_000,
  });

  const uploaded = await uploadWhiteboardAsset(
    `lecturer/lessons/${lessonId}/audio/${resolvedVoice}/beat-${sectionIndex}-${Date.now()}.wav`,
    result.wavBuffer,
    "audio/wav"
  );

  return {
    audioUrl: uploaded.url,
    audioDurationMs: result.durationMs,
    model: result.model,
    voiceId: resolvedVoice,
  };
}

export async function synthesizeLecturerCueAudioSequence(params: {
  lessonId: string;
  sectionIndex: number;
  cueTexts: string[];
  language: StudyLanguage;
  voiceId?: string;
  preferredModel?: string;
}): Promise<{
  audioUrl: string;
  audioDurationMs: number;
  model: string;
  voiceId: ProfessorVoiceId;
  cueTimings: Array<{ startMs: number; endMs: number }>;
}> {
  const {
    lessonId,
    sectionIndex,
    cueTexts,
    language,
    voiceId,
    preferredModel,
  } = params;

  const resolvedVoice = resolveProfessorVoiceId(voiceId);
  const style = getProfessorSpeechStyle(language, resolvedVoice);
  const provider = getLecturerVoiceProvider();

  const cleanedTexts = cueTexts.map((t) =>
    normalizeLecturerNarrationForSpeech(t, language)
  );

  const results: Array<{ wavBuffer: Buffer; model: string }> = new Array(
    cleanedTexts.length
  );
  let activeModel = preferredModel;

  const concurrency = Math.min(3, Math.max(1, cleanedTexts.length));
  let cursor = 0;

  const worker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= cleanedTexts.length) return;
      const text = cleanedTexts[idx];
      if (!text.trim()) {
        throw new Error(`Empty cue text at index ${idx}`);
      }
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await provider.synthesizeSpeech({
            text,
            style,
            voiceId: resolvedVoice,
            preferredModel: activeModel,
            strictPin: false,
            allowFallbackOnPinFailure: true,
            timeoutMs: 36_000,
          });
          results[idx] = { wavBuffer: res.wavBuffer, model: res.model };
          if (!activeModel && res.model) activeModel = res.model;
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 800));
          }
        }
      }
      if (lastErr) throw lastErr;
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const merged = concatWavBuffers(
    results.map((r) => r.wavBuffer),
    150
  );
  const chosenModel = results[0]?.model || activeModel || "gemini-2.5-flash-preview-tts";

  const uploaded = await uploadWhiteboardAsset(
    `lecturer/lessons/${lessonId}/audio/${resolvedVoice}/beat-${sectionIndex}-${Date.now()}.wav`,
    merged.wavBuffer,
    "audio/wav"
  );

  return {
    audioUrl: uploaded.url,
    audioDurationMs: merged.totalDurationMs,
    model: chosenModel,
    voiceId: resolvedVoice,
    cueTimings: merged.segments,
  };
}
