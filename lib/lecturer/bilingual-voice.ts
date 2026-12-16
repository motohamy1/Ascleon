import type { StudyLanguage } from "@/lib/language";
import { callGeminiTtsAudioWithMeta } from "@/lib/whiteboard/ai-client";
import { uploadWhiteboardAsset } from "@/lib/whiteboard/blob";
import { parseWavDurationMs } from "@/lib/whiteboard/voice";
import {
  getProfessorSpeechStyle,
  normalizeLecturerNarrationForSpeech,
  resolveProfessorVoiceId,
  type ProfessorVoiceId,
} from "./professor-voices";

export * from "./professor-voices";

export async function synthesizeLecturerBeatAudio(params: {
  lessonId: string;
  sectionIndex: number;
  narration: string;
  language: StudyLanguage;
  voiceId?: string;
  preferredModel?: string;
  strictPin?: boolean;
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
  } = params;

  const resolvedVoice = resolveProfessorVoiceId(voiceId);
  const style = getProfessorSpeechStyle(language, resolvedVoice);
  const spokenText = normalizeLecturerNarrationForSpeech(narration, language);

  // Bypass OpenAI gpt-4o-mini-tts completely; use Gemini Native Audio TTS exclusively
  // so Egyptian-Arabic + English medical code-switching preserves natural professor prosody.
  const { buffer: wavBuffer, model } = await callGeminiTtsAudioWithMeta({
    text: spokenText,
    style,
    voiceId: resolvedVoice,
    preferredModel,
    strictPin,
  });

  const audioDurationMs = parseWavDurationMs(wavBuffer);
  const uploaded = await uploadWhiteboardAsset(
    `lecturer/lessons/${lessonId}/audio/${resolvedVoice}/beat-${sectionIndex}.wav`,
    wavBuffer,
    "audio/wav"
  );

  return {
    audioUrl: uploaded.url,
    audioDurationMs,
    model,
    voiceId: resolvedVoice,
  };
}
