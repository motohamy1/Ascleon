"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CameraCue,
  CueTimelineV2,
  ExhibitCue,
  GestureCue,
  InteractiveCue,
  InterludeSnapshot,
  LecturerViewport,
  OculusViseme,
  VisemeCue,
} from "@/types/lecturer";

const EMPTY_TIMELINE: CueTimelineV2 = {
  visemeTrack: [],
  gestureTrack: [],
  exhibitTrack: [],
  cameraTrack: [],
  interactiveTrack: [],
  sentenceBoundariesMs: [0],
};

/**
 * Returns the start millisecond of the sentence containing `offsetMs` so
 * resuming after a Live Interlude replays cleanly from the interrupted sentence.
 */
export function findSentenceStartMs(
  offsetMs: number,
  sentenceBoundariesMs: ReadonlyArray<number>
): number {
  if (!sentenceBoundariesMs || sentenceBoundariesMs.length === 0) return 0;
  let candidate = 0;
  for (const boundary of sentenceBoundariesMs) {
    if (boundary <= offsetMs && boundary >= candidate) {
      candidate = boundary;
    }
  }
  return candidate;
}

/** Binary-style scan for the active Oculus viseme at `offsetMs`. */
export function findActiveViseme(
  offsetMs: number,
  visemeTrack: ReadonlyArray<VisemeCue>
): VisemeCue | null {
  for (let i = 0; i < visemeTrack.length; i++) {
    const cue = visemeTrack[i];
    if (offsetMs >= cue.startMs && offsetMs <= cue.endMs) {
      return cue;
    }
  }
  return null;
}

export interface UsePlaybackClockCallbacks {
  onVisemeChange?: (viseme: OculusViseme, weight: number) => void;
  onGestureCue?: (cue: GestureCue) => void;
  onExhibitCue?: (cue: ExhibitCue) => void;
  onCameraCue?: (cue: CameraCue) => void;
  onInteractiveCue?: (cue: InteractiveCue) => void;
  onBeatEnded?: (beatIndex: number) => void;
}

/**
 * Single monotonic `AudioContext.currentTime` clock synchronizing 5 CueTimelineV2 tracks
 * with zero `setTimeout` drift and non-fighting student viewport override.
 */
export function usePlaybackClock(callbacks: UsePlaybackClockCallbacks = {}) {
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const [isPlaying, setIsPlaying] = useState(false);
  const [beatIndex, setBeatIndex] = useState(0);
  const [offsetMs, setOffsetMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [isFollowingProfessor, setIsFollowingProfessor] = useState(true);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const timelineRef = useRef<CueTimelineV2>(EMPTY_TIMELINE);
  const beatIndexRef = useRef(0);
  const durationMsRef = useRef(0);

  const isPlayingRef = useRef(false);
  const isFollowingRef = useRef(true);
  const ctxStartSecRef = useRef(0);
  const beatAnchorMsRef = useRef(0);
  const currentOffsetMsRef = useRef(0);
  const manualStopRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const userViewportRef = useRef<LecturerViewport>({ x: 0, y: 0, zoom: 1 });

  const lastVisemeRef = useRef<OculusViseme>("viseme_sil");
  const nextGestureIdxRef = useRef(0);
  const nextExhibitIdxRef = useRef(0);
  const nextCameraIdxRef = useRef(0);
  const nextInteractiveIdxRef = useRef(0);
  const lastAppliedCameraCueRef = useRef<CameraCue | null>(null);

  const stopRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const stopSourceNode = useCallback(() => {
    if (sourceNodeRef.current) {
      manualStopRef.current = true;
      try {
        sourceNodeRef.current.onended = null;
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore already-stopped AudioBufferSourceNode
      }
      sourceNodeRef.current = null;
    }
  }, []);

  const syncTrackCursorsToOffset = useCallback((ms: number) => {
    const tl = timelineRef.current;
    const countBefore = <T extends { atMs: number }>(track: ReadonlyArray<T>) => {
      let i = 0;
      while (i < track.length && track[i].atMs < ms) i++;
      return i;
    };
    nextGestureIdxRef.current = countBefore(tl.gestureTrack);
    nextExhibitIdxRef.current = countBefore(tl.exhibitTrack);
    nextCameraIdxRef.current = countBefore(tl.cameraTrack);
    nextInteractiveIdxRef.current = countBefore(tl.interactiveTrack);

    lastAppliedCameraCueRef.current =
      nextCameraIdxRef.current > 0 ? tl.cameraTrack[nextCameraIdxRef.current - 1] : null;
  }, []);

  const getOrCreateAudioContext = useCallback(() => {
    if (!audioCtxRef.current && typeof window !== "undefined") {
      const AudioCtx =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtxRef.current = new AudioCtx();
      }
    }
    return audioCtxRef.current;
  }, []);

  const loadBeatAudio = useCallback(
    (buffer: AudioBuffer, timeline: CueTimelineV2, nextBeatIndex: number) => {
      stopRaf();
      stopSourceNode();
      isPlayingRef.current = false;
      setIsPlaying(false);

      audioBufferRef.current = buffer;
      timelineRef.current = timeline;
      beatIndexRef.current = nextBeatIndex;
      const ms = Math.round(buffer.duration * 1000);
      durationMsRef.current = ms;
      currentOffsetMsRef.current = 0;
      beatAnchorMsRef.current = 0;

      setBeatIndex(nextBeatIndex);
      setDurationMs(ms);
      setOffsetMs(0);
      lastVisemeRef.current = "viseme_sil";
      syncTrackCursorsToOffset(0);
    },
    [stopRaf, stopSourceNode, syncTrackCursorsToOffset]
  );

  const tick = useCallback(() => {
    if (!isPlayingRef.current || !audioCtxRef.current) return;

    const elapsedMs =
      beatAnchorMsRef.current +
      (audioCtxRef.current.currentTime - ctxStartSecRef.current) * 1000;
    const clampedMs = Math.min(elapsedMs, durationMsRef.current);
    currentOffsetMsRef.current = clampedMs;
    setOffsetMs(clampedMs);

    const tl = timelineRef.current;
    const cb = callbacksRef.current;

    const activeViseme = findActiveViseme(clampedMs, tl.visemeTrack);
    const nextViseme: OculusViseme = activeViseme?.viseme ?? "viseme_sil";
    if (nextViseme !== lastVisemeRef.current) {
      lastVisemeRef.current = nextViseme;
      cb.onVisemeChange?.(nextViseme, activeViseme?.weight ?? (nextViseme === "viseme_sil" ? 0 : 0.85));
    }

    while (
      nextGestureIdxRef.current < tl.gestureTrack.length &&
      tl.gestureTrack[nextGestureIdxRef.current].atMs <= clampedMs
    ) {
      cb.onGestureCue?.(tl.gestureTrack[nextGestureIdxRef.current]);
      nextGestureIdxRef.current++;
    }

    while (
      nextExhibitIdxRef.current < tl.exhibitTrack.length &&
      tl.exhibitTrack[nextExhibitIdxRef.current].atMs <= clampedMs
    ) {
      cb.onExhibitCue?.(tl.exhibitTrack[nextExhibitIdxRef.current]);
      nextExhibitIdxRef.current++;
    }

    while (
      nextCameraIdxRef.current < tl.cameraTrack.length &&
      tl.cameraTrack[nextCameraIdxRef.current].atMs <= clampedMs
    ) {
      const cue = tl.cameraTrack[nextCameraIdxRef.current];
      lastAppliedCameraCueRef.current = cue;
      if (isFollowingRef.current) {
        cb.onCameraCue?.(cue);
      }
      nextCameraIdxRef.current++;
    }

    while (
      nextInteractiveIdxRef.current < tl.interactiveTrack.length &&
      tl.interactiveTrack[nextInteractiveIdxRef.current].atMs <= clampedMs
    ) {
      cb.onInteractiveCue?.(tl.interactiveTrack[nextInteractiveIdxRef.current]);
      nextInteractiveIdxRef.current++;
    }

    if (clampedMs >= durationMsRef.current) {
      isPlayingRef.current = false;
      setIsPlaying(false);
      stopRaf();
      cb.onVisemeChange?.("viseme_sil", 0);
      cb.onBeatEnded?.(beatIndexRef.current);
      return;
    }

    rafIdRef.current = requestAnimationFrame(tick);
  }, [stopRaf]);

  const play = useCallback(
    async (fromMs?: number) => {
      const buffer = audioBufferRef.current;
      const ctx = getOrCreateAudioContext();
      if (!buffer || !ctx) return;

      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      stopRaf();
      stopSourceNode();

      const startMs = Math.max(
        0,
        Math.min(fromMs ?? currentOffsetMsRef.current, Math.max(0, durationMsRef.current - 50))
      );
      syncTrackCursorsToOffset(startMs);
      beatAnchorMsRef.current = startMs;
      currentOffsetMsRef.current = startMs;

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      manualStopRef.current = false;
      source.onended = () => {
        if (manualStopRef.current || !isPlayingRef.current) return;
        isPlayingRef.current = false;
        setIsPlaying(false);
        stopRaf();
        currentOffsetMsRef.current = durationMsRef.current;
        setOffsetMs(durationMsRef.current);
        callbacksRef.current.onVisemeChange?.("viseme_sil", 0);
        callbacksRef.current.onBeatEnded?.(beatIndexRef.current);
      };

      ctxStartSecRef.current = ctx.currentTime;
      source.start(0, startMs / 1000);
      sourceNodeRef.current = source;
      isPlayingRef.current = true;
      setIsPlaying(true);
      rafIdRef.current = requestAnimationFrame(tick);
    },
    [getOrCreateAudioContext, stopRaf, stopSourceNode, syncTrackCursorsToOffset, tick]
  );

  const pause = useCallback(() => {
    if (isPlayingRef.current && audioCtxRef.current) {
      const elapsed =
        beatAnchorMsRef.current +
        (audioCtxRef.current.currentTime - ctxStartSecRef.current) * 1000;
      currentOffsetMsRef.current = Math.min(elapsed, durationMsRef.current);
      setOffsetMs(currentOffsetMsRef.current);
    }
    stopRaf();
    stopSourceNode();
    isPlayingRef.current = false;
    setIsPlaying(false);
    lastVisemeRef.current = "viseme_sil";
    callbacksRef.current.onVisemeChange?.("viseme_sil", 0);
  }, [stopRaf, stopSourceNode]);

  const snapshotForInterlude = useCallback(
    (cameraState?: LecturerViewport): InterludeSnapshot => {
      pause();
      const sentenceStartMs = findSentenceStartMs(
        currentOffsetMsRef.current,
        timelineRef.current.sentenceBoundariesMs
      );
      return {
        beatIndex: beatIndexRef.current,
        sentenceStartMs,
        cameraState: cameraState ?? userViewportRef.current,
        exhibitProgressIndex: nextExhibitIdxRef.current,
      };
    },
    [pause]
  );

  const resumeFromSnapshot = useCallback(
    async (snapshot: InterludeSnapshot) => {
      await play(snapshot.sentenceStartMs);
    },
    [play]
  );

  const notifyUserViewportGesture = useCallback((viewport?: LecturerViewport) => {
    if (viewport) userViewportRef.current = viewport;
    if (isFollowingRef.current) {
      isFollowingRef.current = false;
      setIsFollowingProfessor(false);
    }
  }, []);

  const followProfessor = useCallback(() => {
    isFollowingRef.current = true;
    setIsFollowingProfessor(true);
    if (lastAppliedCameraCueRef.current) {
      callbacksRef.current.onCameraCue?.(lastAppliedCameraCueRef.current);
    }
  }, []);

  useEffect(() => {
    return () => {
      stopRaf();
      stopSourceNode();
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [stopRaf, stopSourceNode]);

  return {
    isPlaying,
    beatIndex,
    offsetMs,
    durationMs,
    isFollowingProfessor,
    loadBeatAudio,
    play,
    pause,
    snapshotForInterlude,
    resumeFromSnapshot,
    notifyUserViewportGesture,
    followProfessor,
  };
}
