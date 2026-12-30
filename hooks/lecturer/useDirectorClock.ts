"use client";

import { useCallback, useMemo, useState } from "react";
import { useLessonAudioEngine } from "@/hooks/useLessonAudioEngine";
import { validateAnchorMap } from "@/lib/lecturer/professor/alignment";
import {
  resolveDirectorKeyframe,
  type ActiveDirectorState,
} from "@/lib/lecturer/spatial-stage";
import type { LessonVoiceSectionTrack } from "@/types/lesson-board";
import type {
  LectureCue,
  LectureSectionSpec,
  TimingConfidence,
} from "@/types/lecturer";

export interface UseDirectorClockOptions {
  sections: Array<LectureSectionSpec | undefined>;
  autoOverviewOnEnd?: boolean;
  enablePreciseTiming?: boolean;
  onReachEnd?: () => void;
}

function toAudioTrack(sec: LectureSectionSpec | undefined): LessonVoiceSectionTrack {
  if (!sec) {
    return {
      status: "planned",
      cues: [],
    };
  }
  return {
    status: sec.status === "ready" ? "ready" : "planned",
    audioUrl: sec.audioUrl,
    audioDurationMs: sec.audioDurationMs,
    cues: sec.cues || [],
  };
}

function findActiveCue(
  cues: LectureCue[] | undefined,
  elapsedMs: number
): LectureCue | null {
  if (!cues || cues.length === 0) return null;
  for (const cue of cues) {
    if (elapsedMs >= cue.startMs && elapsedMs <= cue.endMs) {
      return cue;
    }
  }
  let latest: LectureCue | null = null;
  for (const cue of cues) {
    if (cue.startMs <= elapsedMs) {
      latest = cue;
    }
  }
  return latest || cues[0];
}

export function useDirectorClock({
  sections,
  autoOverviewOnEnd = true,
  enablePreciseTiming = true,
  onReachEnd,
}: UseDirectorClockOptions) {
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [isOverview, setIsOverview] = useState<boolean>(false);

  const tracks = useMemo<LessonVoiceSectionTrack[]>(
    () => sections.map((sec) => toAudioTrack(sec)),
    [sections]
  );

  const handleReachEnd = useCallback(() => {
    if (autoOverviewOnEnd) {
      setIsOverview(true);
    }
    onReachEnd?.();
  }, [autoOverviewOnEnd, onReachEnd]);

  const engine = useLessonAudioEngine({
    sections: tracks,
    playbackSpeed,
    isOverview,
    allowSilentFallback: false,
    onReachEnd: handleReachEnd,
  });

  const activeSection = sections[engine.activeSectionIndex];

  const sectionDurationMs = useMemo(() => {
    if (activeSection?.audioDurationMs && activeSection.audioDurationMs > 500) {
      return activeSection.audioDurationMs;
    }
    const lastCue = activeSection?.cues?.[activeSection.cues.length - 1];
    if (lastCue && lastCue.endMs > 500) return lastCue.endMs;
    return 10_000;
  }, [activeSection]);

  const fraction = useMemo(() => {
    if (sectionDurationMs <= 0) return 0;
    return Math.max(0, Math.min(1, engine.sectionElapsedMs / sectionDurationMs));
  }, [engine.sectionElapsedMs, sectionDurationMs]);

  const activeCue = useMemo(
    () => findActiveCue(activeSection?.cues, engine.sectionElapsedMs),
    [activeSection?.cues, engine.sectionElapsedMs]
  );

  const directorState: ActiveDirectorState = useMemo(
    () =>
      resolveDirectorKeyframe(
        activeSection,
        fraction,
        engine.activeSectionIndex,
        engine.sectionElapsedMs
      ),
    [activeSection, fraction, engine.activeSectionIndex, engine.sectionElapsedMs]
  );

  const toggleOverview = useCallback(() => {
    setIsOverview((prev) => !prev);
  }, []);

  const engineSelectSection = engine.selectSection;
  const selectSection = useCallback(
    (index: number) => {
      setIsOverview(false);
      engineSelectSection(index);
    },
    [engineSelectSection]
  );

  const timingConfidence = useMemo<TimingConfidence>(() => {
    if (!enablePreciseTiming) return "estimated";
    if (!activeSection?.cueAnchorMap) return "estimated";
    const cueCount = activeSection.teachingCues?.length ?? activeSection.cues?.length ?? 0;
    const check = validateAnchorMap(activeSection.cueAnchorMap, {
      actualDurationMs: sectionDurationMs,
      cueCount,
    });
    if (!check.valid) return "degraded";
    return activeSection.cueAnchorMap.confidence;
  }, [enablePreciseTiming, activeSection, sectionDurationMs]);

  return {
    activeSectionIndex: engine.activeSectionIndex,
    activeSection,
    sectionElapsedMs: engine.sectionElapsedMs,
    sectionDurationMs,
    fraction,
    isPlaying: engine.isPlaying,
    isBuffering: engine.isBuffering,
    needsAudioUnlock: engine.needsAudioUnlock,
    isVirtualClock: engine.isVirtualClock,
    audioError: engine.audioError,
    decodedReadyCount: engine.decodedReadyCount,
    playbackGeneration: engine.playbackGeneration,
    playbackStatus: engine.playbackStatus,
    preservesPitch: engine.preservesPitch,
    timingConfidence,
    hasCompletedLecture: engine.playbackStatus === "completed",
    getLiveAudioLevels: engine.getLiveAudioLevels,
    clearFailedUrl: engine.clearFailedUrl,
    retryPlayback: engine.retryPlayback,
    enableSilentMode: engine.enableSilentMode,
    activeCue,
    directorState,
    playbackSpeed,
    setPlaybackSpeed,
    isOverview,
    setIsOverview,
    toggleOverview,
    togglePlay: engine.togglePlay,
    pause: engine.pause,
    selectSection,
    seekTo: engine.seekTo,
    restart: engine.restart,
  };
}
