"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LessonVoiceSectionTrack } from "@/types/lesson-board";
import {
  getAudioPlaybackReadiness,
  type AudioPlaybackReadiness,
} from "@/lib/board/audio-readiness";

export { getAudioPlaybackReadiness } from "@/lib/board/audio-readiness";

function configureMediaElementPitch(el: HTMLAudioElement): boolean {
  const pitchEl = el as HTMLAudioElement & {
    preservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  const supportsPreserve =
    "preservesPitch" in pitchEl || "webkitPreservesPitch" in pitchEl;
  if ("preservesPitch" in pitchEl) pitchEl.preservesPitch = true;
  if ("webkitPreservesPitch" in pitchEl) pitchEl.webkitPreservesPitch = true;
  return supportsPreserve;
}

function startMediaElementPlayback(opts: {
  mediaEl: HTMLAudioElement;
  blobUrl: string;
  shouldUpdateSrc: boolean;
  safeOffset: number;
  playbackRate: number;
  onEnded: () => void;
  onError: () => void;
}): boolean {
  const supportsPreserve = configureMediaElementPitch(opts.mediaEl);
  if (opts.shouldUpdateSrc) {
    opts.mediaEl.src = opts.blobUrl;
  }
  opts.mediaEl.currentTime = opts.safeOffset;
  opts.mediaEl.playbackRate = opts.playbackRate;
  opts.mediaEl.onended = opts.onEnded;
  const playPromise = opts.mediaEl.play();
  if (playPromise && typeof playPromise.catch === "function") {
    playPromise.catch(opts.onError);
  }
  return supportsPreserve;
}

let prewarmedAudioCtx: AudioContext | null = null;

/**
 * Call inside a synchronous user click/tap handler before async fetch/planning
 * so Chrome/Safari unlock AudioContext autoplay permissions before the Living Board opens.
 */
export function warmLessonAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!prewarmedAudioCtx || prewarmedAudioCtx.state === "closed") {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx) {
      try {
        prewarmedAudioCtx = new AudioCtx();
      } catch {
        prewarmedAudioCtx = null;
      }
    }
  }
  if (prewarmedAudioCtx && prewarmedAudioCtx.state === "suspended") {
    prewarmedAudioCtx.resume().catch(() => {});
  }
  return prewarmedAudioCtx;
}

interface UseLessonAudioEngineOptions {
  sections: LessonVoiceSectionTrack[];
  playbackSpeed: number;
  isOverview: boolean;
  allowSilentFallback?: boolean;
  onReachEnd: () => void;
}

export interface LiveAudioLevels {
  inputRms: number;
  outputRms: number;
  mouthOpen: number;
  f1Low?: number;
  f2Mid?: number;
  sibilantHigh?: number;
}

export type LessonPlaybackStatus =
  | "idle"
  | "buffering"
  | "needs_unlock"
  | "playing"
  | "paused"
  | "stalled"
  | "error"
  | "completed";

export interface LessonAudioEngineState {
  activeSectionIndex: number;
  sectionElapsedMs: number;
  isPlaying: boolean;
  isBuffering: boolean;
  needsAudioUnlock: boolean;
  isVirtualClock: boolean;
  audioError: boolean;
  decodedReadyCount: number;
  playbackGeneration: number;
  playbackStatus: LessonPlaybackStatus;
  preservesPitch: boolean;
  getLiveAudioLevels: () => LiveAudioLevels;
  clearFailedUrl: (url?: string) => void;
  retryPlayback: () => void;
  enableSilentMode: () => void;
  togglePlay: () => void;
  restart: () => void;
  selectSection: (index: number) => void;
  seekTo: (offsetMs: number) => void;
  pause: () => void;
}

function computeWordDurationMs(cues?: LessonVoiceSectionTrack["cues"]): number {
  if (!cues || cues.length === 0) return 0;
  const words = cues
    .map((c) => c.text || "")
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return words > 0 ? Math.max(3000, Math.round((words / 2.3) * 1000)) : 0;
}

function getSectionDurationMs(sec?: LessonVoiceSectionTrack): number {
  if (!sec) return 10_000;
  const wordFallbackMs = computeWordDurationMs(sec.cues);
  if (sec.audioDurationMs && sec.audioDurationMs > 1200) {
    return sec.audioDurationMs;
  }
  if (sec.cues && sec.cues.length > 0) {
    const last = sec.cues[sec.cues.length - 1];
    if (last.endMs > 1200) {
      return Math.max(last.endMs, wordFallbackMs);
    }
  }
  if (wordFallbackMs > 0) return wordFallbackMs;
  if (sec.audioDurationMs && sec.audioDurationMs > 500) return sec.audioDurationMs;
  return 10_000;
}

/**
 * Gapless Web Audio API engine for LessonBoard sections with a resilient
 * virtual reading-cadence clock fallback so playback NEVER hangs or freezes
 * if TTS audio is still generating or failed due to rate limits.
 */
export function useLessonAudioEngine({
  sections,
  playbackSpeed,
  isOverview,
  allowSilentFallback = true,
  onReachEnd,
}: UseLessonAudioEngineOptions): LessonAudioEngineState {
  const [activeSectionIndex, setActiveSectionIndex] = useState(0);
  const [sectionElapsedMs, setSectionElapsedMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isVirtualClock, setIsVirtualClock] = useState(false);
  const [silentOptIn, setSilentOptIn] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [wantAutoPlay, setWantAutoPlay] = useState(true);
  const [decodedReadyCount, setDecodedReadyCount] = useState(0);
  const [failedUrlCount, setFailedUrlCount] = useState(0);
  const [ctxStateSeq, setCtxStateSeq] = useState(0);
  const [playbackGeneration, setPlaybackGeneration] = useState(0);
  const [hasCompletedLecture, setHasCompletedLecture] = useState(false);
  const [preservesPitchSupported, setPreservesPitchSupported] = useState(false);
  const [activeReadiness, setActiveReadiness] = useState<AudioPlaybackReadiness>("buffer");

  const ctxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const timeDomainRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const freqDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const buffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  const blobUrlsRef = useRef<Map<string, string>>(new Map());
  const mediaElRef = useRef<HTMLAudioElement | null>(null);
  const mediaSourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const mediaSourceActiveRef = useRef<boolean>(false);
  const mediaUrlActiveRef = useRef<string | null>(null);
  const mediaDurationSecRef = useRef<number>(0);
  const failedUrlsRef = useRef<Set<string>>(new Set());
  const fetchingRef = useRef<Set<string>>(new Set());
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playbackGenRef = useRef<number>(0);
  const sectionStartCtxTimeRef = useRef<number>(0);
  const offsetAtStartSecRef = useRef<number>(0);
  const virtualLastTickMsRef = useRef<number>(0);
  const virtualElapsedMsRef = useRef<number>(0);
  const isVirtualClockRef = useRef<boolean>(false);
  const allowSilentFallbackRef = useRef<boolean>(allowSilentFallback);
  const silentOptInRef = useRef<boolean>(false);
  const activeIndexRef = useRef<number>(0);
  const speedRef = useRef<number>(playbackSpeed);
  const isPlayingRef = useRef<boolean>(false);
  const rafRef = useRef<number | null>(null);
  const sectionsRef = useRef(sections);
  const onReachEndRef = useRef(onReachEnd);
  const startSectionPlaybackRef = useRef<
    (index: number, startOffsetSec?: number) => boolean
  >(() => false);

  useEffect(() => {
    sectionsRef.current = sections;
    onReachEndRef.current = onReachEnd;
    speedRef.current = playbackSpeed;
    allowSilentFallbackRef.current = allowSilentFallback;
    silentOptInRef.current = silentOptIn;
  }, [sections, onReachEnd, playbackSpeed, allowSilentFallback, silentOptIn]);

  const bumpGeneration = useCallback(() => {
    playbackGenRef.current += 1;
    setPlaybackGeneration(playbackGenRef.current);
    return playbackGenRef.current;
  }, []);

  const ensureOutputChain = useCallback((ctx: AudioContext) => {
    if (!analyserRef.current || analyserRef.current.context !== ctx) {
      const gain = ctx.createGain();
      gain.gain.value = 1;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.65;
      gain.connect(analyser);
      analyser.connect(ctx.destination);
      masterGainRef.current = gain;
      analyserRef.current = analyser;
      timeDomainRef.current = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      freqDataRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }
    return {
      gain: masterGainRef.current!,
      analyser: analyserRef.current!,
    };
  }, []);

  const getLiveAudioLevels = useCallback((): LiveAudioLevels => {
    const analyser = analyserRef.current;
    const timeBuf = timeDomainRef.current;
    const freqBuf = freqDataRef.current;
    if (!analyser || !timeBuf || !freqBuf || !isPlayingRef.current || isVirtualClockRef.current) {
      return { inputRms: 0, outputRms: 0, mouthOpen: 0 };
    }
    analyser.getByteTimeDomainData(timeBuf);
    let sumSq = 0;
    for (let i = 0; i < timeBuf.length; i++) {
      const normalized = (timeBuf[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / timeBuf.length);

    analyser.getByteFrequencyData(freqBuf);
    const binMean = (start: number, end: number) => {
      const s = Math.max(0, Math.min(freqBuf.length, start));
      const e = Math.max(s, Math.min(freqBuf.length, end));
      if (e <= s) return 0;
      let sum = 0;
      for (let i = s; i < e; i++) sum += freqBuf[i];
      return sum / ((e - s) * 255);
    };
    // 256 FFT at ~48kHz => ~187Hz/bin (24kHz => ~94Hz/bin)
    const f1Low = binMean(2, 10);
    const f2Mid = binMean(10, 28);
    const sibilantHigh = binMean(32, Math.min(freqBuf.length, 64));
    const speechEnergy = binMean(2, 32);
    const mouthOpen = Math.max(
      0,
      Math.min(1, speechEnergy * 1.9 + rms * 1.6 - sibilantHigh * 0.35)
    );

    return {
      inputRms: 0,
      outputRms: Math.max(0, Math.min(1, rms * 2.4)),
      mouthOpen,
      f1Low: Math.max(0, Math.min(1, f1Low * 2.2)),
      f2Mid: Math.max(0, Math.min(1, f2Mid * 2.4)),
      sibilantHigh: Math.max(0, Math.min(1, sibilantHigh * 2.6)),
    };
  }, []);

  const ensureContext = useCallback(() => {
    if (typeof window === "undefined") return null;
    let createdNew = false;
    if (!ctxRef.current || ctxRef.current.state === "closed") {
      if (prewarmedAudioCtx && prewarmedAudioCtx.state !== "closed") {
        ctxRef.current = prewarmedAudioCtx;
        prewarmedAudioCtx = null;
      } else {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          ctxRef.current = new AudioCtx();
        }
      }
      createdNew = Boolean(ctxRef.current);
    }
    if (createdNew && ctxRef.current) {
      const ctx = ctxRef.current;
      ctx.onstatechange = () => {
        setCtxStateSeq((n) => n + 1);
      };
    }
    if (ctxRef.current && ctxRef.current.state === "suspended") {
      ctxRef.current
        .resume()
        .then(() => setCtxStateSeq((n) => n + 1))
        .catch(() => {});
    }
    return ctxRef.current;
  }, []);

  const stopCurrentSource = useCallback(() => {
    const ctx = ctxRef.current;
    const gain = masterGainRef.current;
    if (ctx && gain) {
      try {
        gain.gain.cancelScheduledValues(ctx.currentTime);
        // 5ms click-free fade to silence for immediate Stop/interruption drain
        gain.gain.setTargetAtTime(0, ctx.currentTime, 0.005);
      } catch {}
    }
    const src = activeSourceRef.current;
    if (src) {
      src.onended = null;
      try {
        src.stop();
      } catch {}
      try {
        src.disconnect();
      } catch {}
      activeSourceRef.current = null;
    }
    const mediaEl = mediaElRef.current;
    if (mediaEl) {
      mediaEl.onended = null;
      try {
        mediaEl.pause();
      } catch {}
    }
    mediaSourceActiveRef.current = false;
  }, []);

  // Pre-fetch & decode ready section WAVs in priority order starting from activeSectionIndex
  useEffect(() => {
    let cancelled = false;
    const abortController = new AbortController();
    const order: number[] = [];
    for (let i = activeSectionIndex; i < sections.length; i++) order.push(i);
    for (let i = 0; i < activeSectionIndex; i++) order.push(i);

    const urls = order
      .map((i) => sections[i]?.audioUrl)
      .filter(
        (u): u is string =>
          Boolean(u && !buffersRef.current.has(u) && !fetchingRef.current.has(u))
      );

    if (urls.length === 0) return;

    (async () => {
      const ctx = ensureContext();
      if (!ctx) return;

      for (const url of urls) {
        if (cancelled) return;
        if (buffersRef.current.has(url) || fetchingRef.current.has(url)) continue;
        fetchingRef.current.add(url);
        try {
          const resp = await fetch(url, { signal: abortController.signal });
          if (cancelled) return;
          if (!resp.ok) {
            failedUrlsRef.current.add(url);
            setFailedUrlCount(failedUrlsRef.current.size);
            continue;
          }
          const arrayBuf = await resp.arrayBuffer();
          if (cancelled) return;
          const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
          if (cancelled) return;
          buffersRef.current.set(url, decoded);
          if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
            if (!blobUrlsRef.current.has(url)) {
              const blobUrl = URL.createObjectURL(
                new Blob([arrayBuf], { type: "audio/wav" })
              );
              blobUrlsRef.current.set(url, blobUrl);
            }
          }
          setDecodedReadyCount(buffersRef.current.size);
        } catch {
          if (cancelled) return;
          failedUrlsRef.current.add(url);
          setFailedUrlCount(failedUrlsRef.current.size);
        } finally {
          fetchingRef.current.delete(url);
        }
      }
    })();

    return () => {
      cancelled = true;
      abortController.abort();
    };
  }, [sections, activeSectionIndex, ensureContext]);

  const startSectionPlayback = useCallback(
    (index: number, startOffsetSec = 0) => {
      const sec = sectionsRef.current[index];
      if (!sec) {
        stopCurrentSource();
        isPlayingRef.current = false;
        isVirtualClockRef.current = false;
        setIsPlaying(false);
        setIsVirtualClock(false);
        return false;
      }

      const url = sec.audioUrl;
      const buf = url ? buffersRef.current.get(url) : undefined;
      const ctx = ensureContext();

      stopCurrentSource();

      const expectedMs = getSectionDurationMs(sec);
      const isBufferTooShort = Boolean(
        buf && buf.duration < 0.6 && expectedMs >= 2500
      );
      if (isBufferTooShort && url && !failedUrlsRef.current.has(url)) {
        failedUrlsRef.current.add(url);
        setFailedUrlCount(failedUrlsRef.current.size);
      }

      const readiness = getAudioPlaybackReadiness(sec, {
        hasDecodedBuffer: Boolean(buf),
        isUrlFailed: Boolean(url && failedUrlsRef.current.has(url)),
        isBufferTooShort,
        audioContextState: ctx?.state ?? "none",
      });

      // Path A: Decoded real WAV audio available, healthy, and AudioContext is running
      if (readiness === "play-audio" && buf && ctx) {
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("ascleon:audio-exclusive", {
              detail: { source: "living-board" },
            })
          );
        }
        const safeOffset = Math.max(0, Math.min(buf.duration - 0.05, startOffsetSec));
        const myGen = playbackGenRef.current;
        const { gain } = ensureOutputChain(ctx);
        try {
          gain.gain.cancelScheduledValues(ctx.currentTime);
          gain.gain.setValueAtTime(0.01, ctx.currentTime);
          gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.018);
        } catch {}

        const finishSection = () => {
          if (playbackGenRef.current !== myGen) return;
          activeSourceRef.current = null;
          mediaSourceActiveRef.current = false;
          const nextIdx = index + 1;
          if (nextIdx < sectionsRef.current.length) {
            activeIndexRef.current = nextIdx;
            setActiveSectionIndex(nextIdx);
            setSectionElapsedMs(0);
            offsetAtStartSecRef.current = 0;
            virtualElapsedMsRef.current = 0;
            startSectionPlaybackRef.current(nextIdx, 0);
          } else {
            isPlayingRef.current = false;
            isVirtualClockRef.current = false;
            setIsPlaying(false);
            setIsVirtualClock(false);
            setWantAutoPlay(false);
            setHasCompletedLecture(true);
            setSectionElapsedMs(Math.round(buf.duration * 1000));
            onReachEndRef.current();
          }
        };

        // Prefer pitch-preserving HTMLAudioElement backed by Blob URL when supported
        const blobUrl = url ? blobUrlsRef.current.get(url) : undefined;
        let startedViaMediaEl = false;
        if (
          blobUrl &&
          typeof document !== "undefined" &&
          typeof ctx.createMediaElementSource === "function"
        ) {
          try {
            let mediaEl = mediaElRef.current;
            if (!mediaEl) {
              mediaEl = document.createElement("audio");
              mediaEl.preload = "auto";
              mediaEl.crossOrigin = "anonymous";
              mediaElRef.current = mediaEl;
            }
            if (!mediaSourceNodeRef.current) {
              const srcNode = ctx.createMediaElementSource(mediaEl);
              srcNode.connect(gain);
              mediaSourceNodeRef.current = srcNode;
            }
            const shouldUpdateSrc = mediaUrlActiveRef.current !== blobUrl;
            if (shouldUpdateSrc) {
              mediaUrlActiveRef.current = blobUrl;
            }
            mediaDurationSecRef.current = buf.duration;
            mediaSourceActiveRef.current = true;
            const supportsPreserve = startMediaElementPlayback({
              mediaEl,
              blobUrl,
              shouldUpdateSrc,
              safeOffset,
              playbackRate: speedRef.current,
              onEnded: finishSection,
              onError: () => {
                if (playbackGenRef.current === myGen) {
                  mediaSourceActiveRef.current = false;
                  setAudioError(true);
                  isPlayingRef.current = false;
                  setIsPlaying(false);
                }
              },
            });
            setPreservesPitchSupported(supportsPreserve);
            startedViaMediaEl = true;
          } catch {
            mediaSourceActiveRef.current = false;
            setPreservesPitchSupported(false);
          }
        }

        if (!startedViaMediaEl) {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.playbackRate.value = speedRef.current;
          src.connect(gain);

          const when = ctx.currentTime;
          sectionStartCtxTimeRef.current = when;
          offsetAtStartSecRef.current = safeOffset;
          activeSourceRef.current = src;
          src.onended = () => {
            if (activeSourceRef.current !== src) return;
            finishSection();
          };
          src.start(when, safeOffset);
          setPreservesPitchSupported(false);
        }

        activeIndexRef.current = index;
        isVirtualClockRef.current = false;
        isPlayingRef.current = true;
        setHasCompletedLecture(false);
        setActiveSectionIndex(index);
        setSectionElapsedMs(Math.round(safeOffset * 1000));
        setIsVirtualClock(false);
        setAudioError(false);
        setIsPlaying(true);
        return true;
      }

      // Case 1 & 2 ("buffer") & Case 3 ("unlock-audio"):
      // Never hijack audio with silent Virtual Clock while audio is still generating/decoding
      // or when browser autoplay policy suspended the AudioContext.
      if (readiness === "buffer" || readiness === "unlock-audio") {
        activeIndexRef.current = index;
        offsetAtStartSecRef.current = startOffsetSec;
        isVirtualClockRef.current = false;
        isPlayingRef.current = false;
        setActiveSectionIndex(index);
        setSectionElapsedMs(Math.round(startOffsetSec * 1000));
        setIsVirtualClock(false);
        setIsPlaying(false);
        return false;
      }

      // Path B ("virtual-clock"): Never auto-drop into silent mode when allowSilentFallback is false
      // unless the user explicitly opted into silent mode.
      if (!allowSilentFallbackRef.current && !silentOptInRef.current) {
        activeIndexRef.current = index;
        offsetAtStartSecRef.current = startOffsetSec;
        isVirtualClockRef.current = false;
        isPlayingRef.current = false;
        setActiveSectionIndex(index);
        setSectionElapsedMs(Math.round(startOffsetSec * 1000));
        setIsVirtualClock(false);
        setAudioError(true);
        setIsPlaying(false);
        return false;
      }

      activeIndexRef.current = index;
      virtualElapsedMsRef.current = Math.round(startOffsetSec * 1000);
      virtualLastTickMsRef.current = performance.now();
      isVirtualClockRef.current = true;
      isPlayingRef.current = true;
      setActiveSectionIndex(index);
      setSectionElapsedMs(virtualElapsedMsRef.current);
      setIsVirtualClock(true);
      setAudioError(false);
      setIsPlaying(true);
      return true;
    },
    [ensureOutputChain, ensureContext, stopCurrentSource]
  );

  useEffect(() => {
    startSectionPlaybackRef.current = startSectionPlayback;
  }, [startSectionPlayback]);

  // Auto-start active section when its decoded AudioBuffer / AudioContext becomes ready
  useEffect(() => {
    if (!wantAutoPlay || isOverview) return;
    const sec = sections[activeSectionIndex];
    if (!sec) return;
    const url = sec.audioUrl;
    const buf = url ? buffersRef.current.get(url) : undefined;
    const expectedMs = getSectionDurationMs(sec);
    const ctx = ensureContext();
    const isBufferTooShort = Boolean(
      buf && buf.duration < 0.6 && expectedMs >= 2500
    );
    const readiness = getAudioPlaybackReadiness(sec, {
      hasDecodedBuffer: Boolean(buf),
      isUrlFailed: Boolean(url && failedUrlsRef.current.has(url)),
      isBufferTooShort,
      audioContextState: ctx?.state ?? "none",
    });

    if (
      readiness === "play-audio" &&
      (!isPlayingRef.current || isVirtualClockRef.current)
    ) {
      const resumeSec = isVirtualClockRef.current
        ? virtualElapsedMsRef.current / 1000
        : offsetAtStartSecRef.current;
      startSectionPlayback(activeSectionIndex, resumeSec);
    } else if (!isPlayingRef.current && readiness === "virtual-clock") {
      startSectionPlayback(activeSectionIndex, offsetAtStartSecRef.current);
    }
  }, [
    wantAutoPlay,
    isOverview,
    activeSectionIndex,
    sections,
    decodedReadyCount,
    failedUrlCount,
    ctxStateSeq,
    ensureContext,
    startSectionPlayback,
  ]);

  // Coordinate exclusive audio so Live Voice & Living Board never talk over each other
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleExclusive = (e: Event) => {
      const detail = (e as CustomEvent<{ source?: string }>).detail;
      if (detail?.source === "live-voice" && isPlayingRef.current) {
        bumpGeneration();
        stopCurrentSource();
        isPlayingRef.current = false;
        isVirtualClockRef.current = false;
        setIsPlaying(false);
        setIsVirtualClock(false);
        setWantAutoPlay(false);
      }
    };
    window.addEventListener("ascleon:audio-exclusive", handleExclusive);
    return () => window.removeEventListener("ascleon:audio-exclusive", handleExclusive);
  }, [bumpGeneration, stopCurrentSource]);

  // Keep live playbackRate updated without stopping playback
  useEffect(() => {
    const mediaEl = mediaElRef.current;
    if (mediaEl && mediaSourceActiveRef.current && isPlayingRef.current && !isVirtualClockRef.current) {
      mediaEl.playbackRate = playbackSpeed;
      return;
    }
    const src = activeSourceRef.current;
    const ctx = ctxRef.current;
    if (src && ctx && isPlayingRef.current && !isVirtualClockRef.current) {
      const elapsedSec =
        offsetAtStartSecRef.current +
        (ctx.currentTime - sectionStartCtxTimeRef.current) * src.playbackRate.value;
      offsetAtStartSecRef.current = elapsedSec;
      sectionStartCtxTimeRef.current = ctx.currentTime;
      src.playbackRate.value = playbackSpeed;
    }
  }, [playbackSpeed]);

  // 60fps master clock loop (AudioContext / MediaElement clock compensated for output latency, OR Virtual Reading Clock)
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const tick = (now: number) => {
      if (isVirtualClockRef.current && isPlayingRef.current) {
        const dt = Math.max(0, Math.min(100, now - virtualLastTickMsRef.current));
        virtualLastTickMsRef.current = now;
        const sec = sectionsRef.current[activeIndexRef.current];
        const totalMs = getSectionDurationMs(sec);
        virtualElapsedMsRef.current += dt * speedRef.current;

        if (virtualElapsedMsRef.current >= totalMs) {
          const nextIdx = activeIndexRef.current + 1;
          if (nextIdx < sectionsRef.current.length) {
            activeIndexRef.current = nextIdx;
            virtualElapsedMsRef.current = 0;
            offsetAtStartSecRef.current = 0;
            setActiveSectionIndex(nextIdx);
            setSectionElapsedMs(0);
            startSectionPlaybackRef.current(nextIdx, 0);
          } else {
            isPlayingRef.current = false;
            isVirtualClockRef.current = false;
            setIsPlaying(false);
            setIsVirtualClock(false);
            setWantAutoPlay(false);
            setHasCompletedLecture(true);
            setSectionElapsedMs(totalMs);
            onReachEndRef.current();
            return;
          }
        } else {
          setSectionElapsedMs(Math.round(virtualElapsedMsRef.current));
        }
      } else {
        const ctx = ctxRef.current;
        const mediaEl = mediaElRef.current;
        const outputLatencySec = ctx
          ? Math.min(
              0.25,
              Math.max(
                0,
                (ctx as AudioContext & { outputLatency?: number }).outputLatency ||
                  ctx.baseLatency ||
                  0
              )
            )
          : 0;
        if (mediaEl && mediaSourceActiveRef.current && isPlayingRef.current) {
          const rawSec = mediaEl.currentTime - outputLatencySec * speedRef.current;
          const durMs = (mediaDurationSecRef.current || mediaEl.duration || 10) * 1000;
          setSectionElapsedMs(Math.max(0, Math.min(durMs, Math.round(rawSec * 1000))));
        } else {
          const src = activeSourceRef.current;
          if (ctx && src && isPlayingRef.current) {
            const elapsedSec =
              offsetAtStartSecRef.current +
              (ctx.currentTime - sectionStartCtxTimeRef.current) * speedRef.current -
              outputLatencySec * speedRef.current;
            const durMs = (src.buffer?.duration || 10) * 1000;
            setSectionElapsedMs(Math.max(0, Math.min(durMs, Math.round(elapsedSec * 1000))));
          }
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    virtualLastTickMsRef.current = performance.now();
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isPlaying, startSectionPlayback]);

  // Cleanup on unmount
  useEffect(() => {
    const blobUrls = blobUrlsRef.current;
    return () => {
      stopCurrentSource();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (mediaSourceNodeRef.current) {
        try {
          mediaSourceNodeRef.current.disconnect();
        } catch {}
        mediaSourceNodeRef.current = null;
      }
      if (mediaElRef.current) {
        mediaElRef.current.src = "";
        mediaElRef.current = null;
      }
      for (const blobUrl of blobUrls.values()) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {}
      }
      blobUrls.clear();
      if (ctxRef.current) {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, [stopCurrentSource]);

  const pause = useCallback(() => {
    bumpGeneration();
    setWantAutoPlay(false);
    if (isVirtualClockRef.current && isPlayingRef.current) {
      offsetAtStartSecRef.current = virtualElapsedMsRef.current / 1000;
      setSectionElapsedMs(Math.round(virtualElapsedMsRef.current));
    } else if (mediaElRef.current && mediaSourceActiveRef.current && isPlayingRef.current) {
      offsetAtStartSecRef.current = Math.max(0, mediaElRef.current.currentTime);
      setSectionElapsedMs(Math.round(offsetAtStartSecRef.current * 1000));
    } else if (ctxRef.current && isPlayingRef.current) {
      const elapsedSec =
        offsetAtStartSecRef.current +
        (ctxRef.current.currentTime - sectionStartCtxTimeRef.current) * speedRef.current;
      offsetAtStartSecRef.current = Math.max(0, elapsedSec);
      setSectionElapsedMs(Math.round(offsetAtStartSecRef.current * 1000));
    }
    stopCurrentSource();
    isPlayingRef.current = false;
    isVirtualClockRef.current = false;
    setIsPlaying(false);
    setIsVirtualClock(false);
  }, [bumpGeneration, stopCurrentSource]);

  const togglePlay = useCallback(() => {
    const ctx = ensureContext();
    if (
      isPlayingRef.current &&
      isVirtualClockRef.current &&
      ctx?.state === "suspended"
    ) {
      // First click while suspended unlocks AudioContext and seamlessly promotes into real audio
      ctx
        .resume()
        .then(() => {
          setCtxStateSeq((n) => n + 1);
          const resumeSec = virtualElapsedMsRef.current / 1000;
          startSectionPlayback(activeIndexRef.current, resumeSec);
        })
        .catch(() => {});
      return;
    }
    if (isPlayingRef.current) {
      pause();
      return;
    }
    setWantAutoPlay(true);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("ascleon:audio-exclusive", {
          detail: { source: "living-board" },
        })
      );
    }
    if (ctx && ctx.state === "suspended") {
      ctx
        .resume()
        .then(() => {
          setCtxStateSeq((n) => n + 1);
          startSectionPlayback(
            activeIndexRef.current,
            offsetAtStartSecRef.current
          );
        })
        .catch(() => {});
      return;
    }
    startSectionPlayback(activeIndexRef.current, offsetAtStartSecRef.current);
  }, [ensureContext, pause, startSectionPlayback]);

  const restart = useCallback(() => {
    bumpGeneration();
    setHasCompletedLecture(false);
    const ctx = ensureContext();
    stopCurrentSource();
    isPlayingRef.current = false;
    isVirtualClockRef.current = false;
    setIsPlaying(false);
    setIsVirtualClock(false);
    activeIndexRef.current = 0;
    offsetAtStartSecRef.current = 0;
    virtualElapsedMsRef.current = 0;
    setActiveSectionIndex(0);
    setSectionElapsedMs(0);
    setWantAutoPlay(true);
    if (ctx && ctx.state === "suspended") {
      ctx
        .resume()
        .then(() => {
          setCtxStateSeq((n) => n + 1);
          startSectionPlayback(0, 0);
        })
        .catch(() => {});
      return;
    }
    startSectionPlayback(0, 0);
  }, [bumpGeneration, ensureContext, stopCurrentSource, startSectionPlayback]);

  const selectSection = useCallback(
    (index: number) => {
      bumpGeneration();
      setHasCompletedLecture(false);
      const ctx = ensureContext();
      stopCurrentSource();
      isPlayingRef.current = false;
      isVirtualClockRef.current = false;
      setIsPlaying(false);
      setIsVirtualClock(false);
      activeIndexRef.current = index;
      offsetAtStartSecRef.current = 0;
      virtualElapsedMsRef.current = 0;
      setActiveSectionIndex(index);
      setSectionElapsedMs(0);
      setWantAutoPlay(true);
      if (ctx && ctx.state === "suspended") {
        ctx
          .resume()
          .then(() => {
            setCtxStateSeq((n) => n + 1);
            startSectionPlayback(index, 0);
          })
          .catch(() => {});
        return;
      }
      startSectionPlayback(index, 0);
    },
    [bumpGeneration, ensureContext, stopCurrentSource, startSectionPlayback]
  );

  useEffect(() => {
    const activeSec = sections[activeSectionIndex];
    const activeUrl = activeSec?.audioUrl;
    const activeBuf = activeUrl ? buffersRef.current.get(activeUrl) : undefined;
    const activeExpectedMs = getSectionDurationMs(activeSec);
    const nextReadiness = getAudioPlaybackReadiness(activeSec, {
      hasDecodedBuffer: Boolean(activeBuf),
      isUrlFailed: Boolean(activeUrl && failedUrlsRef.current.has(activeUrl)),
      isBufferTooShort: Boolean(
        activeBuf && activeBuf.duration < 0.6 && activeExpectedMs >= 2500
      ),
      audioContextState: ctxRef.current?.state ?? "none",
    });
    const raf = window.requestAnimationFrame(() => {
      setActiveReadiness(nextReadiness);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [sections, activeSectionIndex, decodedReadyCount, failedUrlCount, ctxStateSeq]);

  const clearFailedUrl = useCallback((url?: string) => {
    if (url) {
      failedUrlsRef.current.delete(url);
      buffersRef.current.delete(url);
    } else {
      failedUrlsRef.current.clear();
    }
    setFailedUrlCount(failedUrlsRef.current.size);
    setAudioError(false);
  }, []);

  const retryPlayback = useCallback(() => {
    bumpGeneration();
    setHasCompletedLecture(false);
    const activeSecNow = sectionsRef.current[activeIndexRef.current];
    if (activeSecNow?.audioUrl) {
      failedUrlsRef.current.delete(activeSecNow.audioUrl);
      buffersRef.current.delete(activeSecNow.audioUrl);
      const oldBlob = blobUrlsRef.current.get(activeSecNow.audioUrl);
      if (oldBlob) {
        try {
          URL.revokeObjectURL(oldBlob);
        } catch {}
        blobUrlsRef.current.delete(activeSecNow.audioUrl);
      }
    } else {
      failedUrlsRef.current.clear();
    }
    setFailedUrlCount(failedUrlsRef.current.size);
    setAudioError(false);
    setSilentOptIn(false);
    silentOptInRef.current = false;
    setWantAutoPlay(true);
    const ctx = ensureContext();
    if (ctx && ctx.state === "suspended") {
      ctx
        .resume()
        .then(() => {
          setCtxStateSeq((n) => n + 1);
          startSectionPlayback(
            activeIndexRef.current,
            offsetAtStartSecRef.current
          );
        })
        .catch(() => {});
      return;
    }
    setCtxStateSeq((n) => n + 1);
    startSectionPlayback(activeIndexRef.current, offsetAtStartSecRef.current);
  }, [bumpGeneration, ensureContext, startSectionPlayback]);

  const enableSilentMode = useCallback(() => {
    bumpGeneration();
    setSilentOptIn(true);
    silentOptInRef.current = true;
    setAudioError(false);
    setWantAutoPlay(true);
    startSectionPlayback(activeIndexRef.current, offsetAtStartSecRef.current);
  }, [bumpGeneration, startSectionPlayback]);

  const seekTo = useCallback(
    (offsetMs: number) => {
      bumpGeneration();
      setHasCompletedLecture(false);
      const clampedMs = Math.max(0, Math.round(offsetMs));
      const idx = activeIndexRef.current;
      const sec = sectionsRef.current[idx];
      const durMs = getSectionDurationMs(sec);
      const safeMs = Math.min(Math.max(0, durMs - 100), clampedMs);
      const offsetSec = safeMs / 1000;
      offsetAtStartSecRef.current = offsetSec;
      virtualElapsedMsRef.current = safeMs;
      setSectionElapsedMs(safeMs);
      if (isPlayingRef.current) {
        startSectionPlayback(idx, offsetSec);
      }
    },
    [bumpGeneration, startSectionPlayback]
  );

  const isBuffering =
    !isPlaying &&
    wantAutoPlay &&
    !isOverview &&
    activeReadiness === "buffer";

  const needsAudioUnlock =
    !isPlaying &&
    wantAutoPlay &&
    !isOverview &&
    activeReadiness === "unlock-audio";

  const playbackStatus: LessonPlaybackStatus = hasCompletedLecture
    ? "completed"
    : audioError
      ? "error"
      : needsAudioUnlock
        ? "needs_unlock"
        : isBuffering
          ? "buffering"
          : isPlaying
            ? "playing"
            : sectionElapsedMs > 0
              ? "paused"
              : "idle";

  return {
    activeSectionIndex,
    sectionElapsedMs,
    isPlaying,
    isBuffering,
    needsAudioUnlock,
    isVirtualClock,
    audioError,
    decodedReadyCount,
    playbackGeneration,
    playbackStatus,
    preservesPitch: preservesPitchSupported,
    getLiveAudioLevels,
    clearFailedUrl,
    retryPlayback,
    enableSilentMode,
    togglePlay,
    restart,
    selectSection,
    seekTo,
    pause,
  };
}
