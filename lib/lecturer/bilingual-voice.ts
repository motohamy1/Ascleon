import type { ArabicDialect, StudyLanguage } from "@/lib/language";
import type { CueAnchorMap, TimingProvenance } from "@/types/lecturer";
import { uploadWhiteboardAsset } from "@/lib/whiteboard/blob";
import {
  getProfessorSpeechStyle,
  normalizeLecturerNarrationForSpeech,
  resolveProfessorVoiceId,
  SPEECH_NORMALIZATION_VERSION,
  type ProfessorVoiceId,
} from "./professor-voices";
import { normalizeSpeechWithProvenance } from "./professor/speech";
import {
  buildAnchorMapFromPcmEnergy,
  buildAnchorMapFromProviderAlignment,
  computeAudioHash,
} from "./professor/alignment";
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
  arabicDialect?: ArabicDialect;
  voiceId?: string;
  preferredModel?: string;
  strictPin?: boolean;
  timeoutMs?: number;
  cueIds?: string[];
  cueTexts?: string[];
  useVoiceV2?: boolean;
}): Promise<{
  audioUrl: string;
  audioDurationMs: number;
  model: string;
  voiceId: ProfessorVoiceId;
  provider?: "elevenlabs" | "gemini";
  fallbackReason?: string;
  cueAnchorMap?: CueAnchorMap;
  timingProvenance?: TimingProvenance;
}> {
  const {
    lessonId,
    sectionIndex,
    narration,
    language,
    arabicDialect = "egyptian",
    voiceId,
    preferredModel,
    strictPin = false,
    timeoutMs,
    cueIds,
    cueTexts,
    useVoiceV2 = true,
  } = params;

  const resolvedVoice = resolveProfessorVoiceId(voiceId);
  const style = getProfessorSpeechStyle(language, resolvedVoice, arabicDialect);

  const plainClean = (raw: string) =>
    raw.replace(/\[[^\]]*\]/g, " ").replace(/[*_`#]+/g, "").replace(/\s+/g, " ").trim();

  const normalizedCues =
    Array.isArray(cueTexts) && cueTexts.length > 0
      ? cueTexts.map((t) =>
          useVoiceV2
            ? normalizeSpeechWithProvenance(t, language, arabicDialect).spokenText
            : plainClean(t)
        )
      : null;
  const normalizedVersion = useVoiceV2 ? SPEECH_NORMALIZATION_VERSION : 1;
  // Separate cues with breathing paragraph breaks so TTS pauses naturally between ideas
  // and PCM energy-based anchor alignment lands precisely on cue boundaries.
  const fullNormalized = normalizedCues
    ? {
        spokenText: normalizedCues.join("\n\n").trim(),
        normalizationVersion: normalizedVersion,
        spokenToDisplayIndex: undefined as number[] | undefined,
      }
    : useVoiceV2
      ? normalizeSpeechWithProvenance(narration, language, arabicDialect)
      : {
          spokenText: plainClean(narration),
          normalizationVersion: 1,
          spokenToDisplayIndex: undefined as number[] | undefined,
        };

  const provider = getLecturerVoiceProvider();
  const result = await provider.synthesizeSpeech({
    text: fullNormalized.spokenText,
    style,
    voiceId: resolvedVoice,
    preferredModel,
    strictPin,
    allowFallbackOnPinFailure: true,
    timeoutMs: timeoutMs ?? 30_000,
  });

  let cueAnchorMap: CueAnchorMap | undefined;
  let timingProvenance: TimingProvenance | undefined;
  if (normalizedCues && normalizedCues.length > 0) {
    const resolvedCueIds =
      Array.isArray(cueIds) && cueIds.length === normalizedCues.length
        ? cueIds
        : normalizedCues.map((_, idx) => `cue-${sectionIndex}-${idx}`);
    const audioHash = computeAudioHash(result.wavBuffer);
    cueAnchorMap = result.characterAlignment
      ? buildAnchorMapFromProviderAlignment({
          cueIds: resolvedCueIds,
          cueTexts: normalizedCues,
          spokenText: fullNormalized.spokenText,
          spokenToDisplayIndex: fullNormalized.spokenToDisplayIndex,
          characterAlignment: result.characterAlignment,
          audioHash,
          normalizationVersion: fullNormalized.normalizationVersion,
          totalDurationMs: result.durationMs,
          fallbackWavBuffer: result.wavBuffer,
        })
      : buildAnchorMapFromPcmEnergy({
          wavBuffer: result.wavBuffer,
          cueIds: resolvedCueIds,
          cueTexts: normalizedCues,
          audioHash,
          normalizationVersion: fullNormalized.normalizationVersion,
          totalDurationMs: result.durationMs,
        });
    timingProvenance = cueAnchorMap.provenance;
  }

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
    ...(result.provider ? { provider: result.provider } : {}),
    ...(result.fallbackReason ? { fallbackReason: result.fallbackReason } : {}),
    ...(cueAnchorMap ? { cueAnchorMap } : {}),
    ...(timingProvenance ? { timingProvenance } : {}),
  };
}

export async function synthesizeLecturerCueAudioSequence(params: {
  lessonId: string;
  sectionIndex: number;
  cueTexts: string[];
  language: StudyLanguage;
  arabicDialect?: ArabicDialect;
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
    arabicDialect = "egyptian",
    voiceId,
    preferredModel,
  } = params;

  const resolvedVoice = resolveProfessorVoiceId(voiceId);
  const style = getProfessorSpeechStyle(language, resolvedVoice, arabicDialect);
  const provider = getLecturerVoiceProvider();

  const cleanedTexts = cueTexts.map((t) =>
    normalizeLecturerNarrationForSpeech(t, language, arabicDialect)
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
