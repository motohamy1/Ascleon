import { LessonVoiceSectionTrack } from "@/types/lesson-board";

export type AudioPlaybackReadiness =
  | "play-audio"
  | "buffer"
  | "unlock-audio"
  | "virtual-clock";

export interface AudioPrepProgress {
  ready: number;
  failed: number;
  total: number;
}

/**
 * Number of settled audio sections required before opening the Living Board player:
 * - 1–2 sections: wait for all sections
 * - 3+ sections: wait for N - 1 sections (nearly generated) so playback starts without gaps
 */
export function computeLaunchThreshold(totalSections: number): number {
  if (totalSections <= 0) return 0;
  if (totalSections <= 2) return totalSections;
  return totalSections - 1;
}

export function isSectionAudioReady(sec?: LessonVoiceSectionTrack): boolean {
  return Boolean(sec && sec.status === "ready" && sec.audioUrl);
}

export function isSectionAudioSettled(sec?: LessonVoiceSectionTrack): boolean {
  if (!sec) return false;
  return isSectionAudioReady(sec) || sec.status === "failed";
}

export function computeAudioPrepProgress(
  sections?: LessonVoiceSectionTrack[],
  totalCount?: number
): AudioPrepProgress {
  const list = sections || [];
  const total = Math.max(totalCount ?? list.length, list.length);
  let ready = 0;
  let failed = 0;
  for (let i = 0; i < total; i++) {
    const sec = list[i];
    if (!sec) continue;
    if (isSectionAudioReady(sec)) {
      ready += 1;
    } else if (sec.status === "failed") {
      failed += 1;
    }
  }
  return { ready, failed, total };
}

export interface AudioReadinessOptions {
  hasDecodedBuffer: boolean;
  isUrlFailed: boolean;
  isBufferTooShort: boolean;
  audioContextState: AudioContextState | "none";
}

/**
 * Determines whether the LessonBoard audio engine should play real Web Audio,
 * pause & buffer while audio generates/decodes, prompt for a 1-tap AudioContext unlock,
 * or intentionally run on the silent Virtual Reading Clock.
 */
export function getAudioPlaybackReadiness(
  sec: LessonVoiceSectionTrack | undefined,
  opts: AudioReadinessOptions
): AudioPlaybackReadiness {
  if (!sec) return "virtual-clock";

  // Genuine fallback cases: explicit failure or corrupt/failed audio URL
  if (sec.status === "failed") {
    return "virtual-clock";
  }

  // Offline / showcase presets mark status="ready" without an audioUrl
  if (sec.status === "ready" && !sec.audioUrl) {
    return "virtual-clock";
  }

  // Server still synthesizing audio for this section -> wait/buffer instead of silent playback
  if (sec.status === "planned" || sec.status === "generating") {
    return "buffer";
  }

  // Ready with an audioUrl
  if (opts.isUrlFailed || opts.isBufferTooShort) {
    return "virtual-clock";
  }

  if (!opts.hasDecodedBuffer) {
    return "buffer";
  }

  if (opts.audioContextState !== "running") {
    return "unlock-audio";
  }

  return "play-audio";
}
