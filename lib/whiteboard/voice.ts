import { StudyLanguage } from "@/lib/language";
import { callGeminiTtsAudioWithMeta } from "./ai-client";
import { uploadWhiteboardAsset } from "./blob";
import {
  DEFAULT_WHITEBOARD_VOICE,
  getLessonTeachingStyle,
  isValidWhiteboardVoice,
} from "./voices";

/**
 * Parses exact playback duration in milliseconds from a RIFF WAV buffer.
 */
export function parseWavDurationMs(wavBuffer: Buffer): number {
  if (wavBuffer.length < 44 || wavBuffer.toString("ascii", 0, 4) !== "RIFF") {
    return Math.max(1000, Math.round((Math.max(0, wavBuffer.length - 44) / 48000) * 1000));
  }

  let byteRate = wavBuffer.readUInt32LE(28);
  if (!byteRate || byteRate < 8000) {
    byteRate = 48000;
  }

  let offset = 12;
  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString("ascii", offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    if (chunkId === "data") {
      const actualBytes = Math.min(chunkSize, wavBuffer.length - (offset + 8));
      return Math.max(800, Math.round((actualBytes / byteRate) * 1000));
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  return Math.max(800, Math.round(((wavBuffer.length - 44) / byteRate) * 1000));
}

/**
 * Legacy per-beat narration synthesizer, now using the unified lesson teaching style
 * and supporting a pinned TTS model so voice timbre never shifts mid-video.
 */
export async function synthesizeBeatNarration(params: {
  videoId: string;
  beatIndex: number;
  narration: string;
  spokenStyleHint?: string;
  language: StudyLanguage;
  voiceId: string;
  preferredModel?: string;
  strictPin?: boolean;
}): Promise<{ audioUrl: string; audioDurationMs: number; model: string }> {
  const {
    videoId,
    beatIndex,
    narration,
    language,
    voiceId,
    preferredModel,
    strictPin = false,
  } = params;
  const safeVoice = isValidWhiteboardVoice(voiceId) ? voiceId : DEFAULT_WHITEBOARD_VOICE;
  const style = getLessonTeachingStyle(language);

  const { buffer: wavBuffer, model } = await callGeminiTtsAudioWithMeta({
    text: narration,
    style,
    voiceId: safeVoice,
    preferredModel,
    strictPin,
  });
  const audioDurationMs = parseWavDurationMs(wavBuffer);

  const uploaded = await uploadWhiteboardAsset(
    `whiteboard/${videoId}/audio/${safeVoice}/beat-${beatIndex}.wav`,
    wavBuffer,
    "audio/wav"
  );

  return {
    audioUrl: uploaded.url,
    audioDurationMs,
    model,
  };
}

export function normalizeNarrationForSpeech(raw: string): string {
  return raw
    .replace(/[*_`#]+/g, "")
    .replace(/\s*->\s*/g, ", leading to ")
    .replace(/\s*>=\s*/g, " greater than or equal to ")
    .replace(/\s*<=\s*/g, " less than or equal to ")
    .replace(/\s*>\s*/g, " greater than ")
    .replace(/\s*<\s*/g, " less than ")
    .replace(/\bmg\/dL\b/gi, "milligrams per deciliter")
    .replace(/\bmmol\/L\b/gi, "millimoles per liter")
    .replace(/\bmEq\/L\b/gi, "milliequivalents per liter")
    .replace(/\bmmHg\b/gi, "millimeters of mercury")
    .replace(/\bHbA1c\b/g, "hemoglobin A 1 C")
    .replace(/\s+/g, " ")
    .trim();
}

const OPENAI_VOICE_MAP: Record<string, string> = {
  Puck: "ash",
  Charon: "onyx",
  Iapetus: "echo",
  Sadaltager: "sage",
  Kore: "coral",
  Aoede: "nova",
  Sulafat: "shimmer",
  Zephyr: "alloy",
};

async function tryOpenAiExpressiveTts(params: {
  text: string;
  style: string;
  voiceId: string;
}): Promise<{ buffer: Buffer; model: string } | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  const voice = OPENAI_VOICE_MAP[params.voiceId] || "coral";
  try {
    const resp = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice,
        input: params.text,
        instructions: `Speak as a ${params.style}. Use natural human breathing, warm emphasis on key clinical concepts, and zero robotic cadence.`,
        response_format: "wav",
      }),
      signal: AbortSignal.timeout(24_000),
    });
    if (!resp.ok) return null;
    const arrayBuf = await resp.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    if (buffer.length <= 44) return null;
    return { buffer, model: "gpt-4o-mini-tts" };
  } catch {
    return null;
  }
}

/**
 * Synthesizes one full section's narration in a single natural TTS call,
 * enforcing a pinned model and consistent teaching style across all sections.
 */
export async function synthesizeLessonSectionNarration(params: {
  lessonId: string;
  sectionIndex: number;
  narration: string;
  language: StudyLanguage;
  voiceId: string;
  style?: string;
  preferredModel?: string;
  strictPin?: boolean;
}): Promise<{ audioUrl: string; audioDurationMs: number; model: string }> {
  const {
    lessonId,
    sectionIndex,
    narration,
    language,
    voiceId,
    style,
    preferredModel,
    strictPin = false,
  } = params;
  const safeVoice = isValidWhiteboardVoice(voiceId) ? voiceId : DEFAULT_WHITEBOARD_VOICE;
  const resolvedStyle = style?.trim() || getLessonTeachingStyle(language);
  const spokenText = normalizeNarrationForSpeech(narration);

  let wavBuffer: Buffer;
  let model: string;

  const openAiAttempt =
    !preferredModel || preferredModel === "gpt-4o-mini-tts"
      ? await tryOpenAiExpressiveTts({
          text: spokenText,
          style: resolvedStyle,
          voiceId: safeVoice,
        })
      : null;

  if (openAiAttempt) {
    wavBuffer = openAiAttempt.buffer;
    model = openAiAttempt.model;
  } else {
    const geminiResult = await callGeminiTtsAudioWithMeta({
      text: spokenText,
      style: resolvedStyle,
      voiceId: safeVoice,
      preferredModel: preferredModel === "gpt-4o-mini-tts" ? undefined : preferredModel,
      strictPin: preferredModel === "gpt-4o-mini-tts" ? false : strictPin,
    });
    wavBuffer = geminiResult.buffer;
    model = geminiResult.model;
  }
  const audioDurationMs = parseWavDurationMs(wavBuffer);

  const uploaded = await uploadWhiteboardAsset(
    `whiteboard/lessons/${lessonId}/audio/${safeVoice}/section-${sectionIndex}.wav`,
    wavBuffer,
    "audio/wav"
  );

  return {
    audioUrl: uploaded.url,
    audioDurationMs,
    model,
  };
}
