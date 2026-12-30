"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  ParticipantKind,
  Room,
  RoomEvent,
  Track,
  type AudioCaptureOptions,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from "livekit-client";
import { StudyLanguage, isHallucinatedNoiseTranscript } from "@/lib/language";
import { DEFAULT_LIVE_VOICE } from "@/lib/voice-config";
import {
  ClinicalChallengePayload,
  CompactTopicEntry,
  LiveSketchPayload,
  LiveSketchStep,
  VOICE_COMPRESSION_CONFIG,
  VOICE_TIMING_CONFIG,
  VoiceAnswerDepth,
  VoiceResponseMode,
  VoiceStudyScopeInput,
  VoiceTeachingMode,
} from "@/lib/voice/mentor-ui";
import type {
  LiveVoiceMessage,
  LiveVoiceStatus,
  VisualTriggerEvent,
} from "@/hooks/useLiveVoice";

export interface UseLiveKitVoiceOptions {
  bookId?: string;
  bookTitle: string;
  bookTopic?: string;
  pageNumber: number;
  pageText: string;
  selectedText?: string;
  authoritativeReferences?: unknown[];
  studyScope?: VoiceStudyScopeInput;
  topicMap?: CompactTopicEntry[];
  language?: StudyLanguage;
  teachingMode?: VoiceTeachingMode;
  answerDepth?: VoiceAnswerDepth;
  responseMode?: VoiceResponseMode;
  voiceName?: string;
  noisyPlace?: boolean;
  isMuted?: boolean;
  isOutputMuted?: boolean;
  snippedDiagramUrl?: string | null;
  onCapturePageVisual?: (targetPage?: number) => Promise<string | null> | string | null;
  onNavigateToPage?: (page: number) => void;
  onHighlightQuote?: (pageNumber: number, quote: string | null) => boolean | void;
  onVisualTrigger?: (event: VisualTriggerEvent) => void;
}

export interface LiveKitConnectResult {
  connected: boolean;
  unavailable?: boolean;
  error?: string;
}

export function useLiveKitVoice({
  bookId = "",
  bookTitle,
  bookTopic = "",
  pageNumber,
  pageText,
  selectedText,
  authoritativeReferences = [],
  studyScope,
  topicMap = [],
  language = "en",
  teachingMode = "tutor",
  answerDepth = "normal",
  responseMode = "spoken",
  voiceName = DEFAULT_LIVE_VOICE,
  noisyPlace = false,
  isMuted: controlledMuted,
  isOutputMuted = false,
  snippedDiagramUrl = null,
  onCapturePageVisual,
  onNavigateToPage,
  onHighlightQuote,
  onVisualTrigger,
}: UseLiveKitVoiceOptions) {
  const [status, setStatus] = useState<LiveVoiceStatus>("idle");
  const [isMuted, setIsMuted] = useState(Boolean(controlledMuted));
  const [prevControlledMuted, setPrevControlledMuted] = useState(controlledMuted);
  if (controlledMuted !== prevControlledMuted) {
    setPrevControlledMuted(controlledMuted);
    if (typeof controlledMuted === "boolean") {
      setIsMuted(controlledMuted);
    }
  }
  const [isHoldToTalkActive, setIsHoldToTalkActive] = useState(false);
  const [messages, setMessages] = useState<LiveVoiceMessage[]>([]);
  const [currentCaption, setCurrentCaption] = useState("");
  const [liveUserCaption, setLiveUserCaption] = useState("");
  const [isAudioPlaybackBlocked, setIsAudioPlaybackBlocked] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeVisualTrigger, setActiveVisualTrigger] = useState<VisualTriggerEvent | null>(null);
  const [activeToolStatus, setActiveToolStatus] = useState<string | null>(null);
  const [liveSketch, setLiveSketch] = useState<LiveSketchPayload | null>(null);
  const [clinicalChallenge, setClinicalChallenge] = useState<ClinicalChallengePayload | null>(null);

  const roomRef = useRef<Room | null>(null);
  const statusRef = useRef<LiveVoiceStatus>("idle");
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const analyserCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const analyserDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const localAnalyserCtxRef = useRef<AudioContext | null>(null);
  const localAnalyserRef = useRef<AnalyserNode | null>(null);
  const localAnalyserDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const inputLevelRef = useRef(0);
  const outputLevelRef = useRef(0);
  const visualizerElRef = useRef<HTMLElement | null>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveformBarsRef = useRef<Float32Array>(new Float32Array(32));
  const waveformTickRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const agentJoinedRef = useRef(false);
  const cancelAgentWaitRef = useRef<(() => void) | null>(null);
  const attachedRemoteTrackSidRef = useRef<string | null>(null);
  const availableCacheRef = useRef<{ available: boolean; checkedAt: number } | null>(null);
  const pttTailTimerRef = useRef<number | null>(null);
  const lastReportedPageRef = useRef(pageNumber);

  const isMutedRef = useRef(Boolean(controlledMuted));
  const noisyPlaceRef = useRef(noisyPlace);
  const isHoldToTalkRef = useRef(false);
  const isOutputMutedRef = useRef(isOutputMuted);
  const responseModeRef = useRef<VoiceResponseMode>(responseMode);
  const latestBookTitleRef = useRef(bookTitle);
  const latestPageNumRef = useRef(pageNumber);
  const latestPageTextRef = useRef((selectedText || pageText || "").trim());
  const latestStudyScopeRef = useRef(studyScope);
  const snippedDiagramUrlRef = useRef(snippedDiagramUrl);
  const onCapturePageVisualRef = useRef(onCapturePageVisual);
  const onNavigateToPageRef = useRef(onNavigateToPage);
  const onHighlightQuoteRef = useRef(onHighlightQuote);
  const onVisualTriggerRef = useRef(onVisualTrigger);

  useEffect(() => {
    isOutputMutedRef.current = isOutputMuted;
    responseModeRef.current = responseMode;
    latestBookTitleRef.current = bookTitle;
    latestPageNumRef.current = pageNumber;
    latestPageTextRef.current = (selectedText || pageText || "").trim();
    latestStudyScopeRef.current = studyScope;
    snippedDiagramUrlRef.current = snippedDiagramUrl;
    onCapturePageVisualRef.current = onCapturePageVisual;
    onNavigateToPageRef.current = onNavigateToPage;
    onHighlightQuoteRef.current = onHighlightQuote;
    onVisualTriggerRef.current = onVisualTrigger;
    noisyPlaceRef.current = noisyPlace;
  }, [
    isOutputMuted,
    responseMode,
    bookTitle,
    pageNumber,
    pageText,
    selectedText,
    studyScope,
    snippedDiagramUrl,
    onCapturePageVisual,
    onNavigateToPage,
    onHighlightQuote,
    onVisualTrigger,
    noisyPlace,
  ]);

  const updateStatus = useCallback((next: LiveVoiceStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const stopVisualizerLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (visualizerElRef.current) {
      visualizerElRef.current.style.setProperty("--voice-level", "0");
      visualizerElRef.current.style.setProperty("--voice-scale", "1");
    }
    waveformBarsRef.current.fill(0);
    const canvas = waveformCanvasRef.current;
    if (canvas) {
      canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, []);

  const startVisualizerLoop = useCallback(() => {
    if (rafIdRef.current !== null) return;
    let smoothed = 0;
    const computeLevel = (
      analyser: AnalyserNode | null,
      buf: Uint8Array<ArrayBuffer> | null
    ) => {
      if (!analyser || !buf) return 0;
      analyser.getByteFrequencyData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i];
      return Math.min(1, (sum / Math.max(1, buf.length)) / 90);
    };

    const tick = () => {
      const outLevel = computeLevel(analyserRef.current, analyserDataRef.current);
      const inLevel = computeLevel(localAnalyserRef.current, localAnalyserDataRef.current);
      outputLevelRef.current = statusRef.current === "speaking" ? outLevel : 0;
      inputLevelRef.current = inLevel;
      const target = statusRef.current === "speaking" ? outLevel : inLevel;
      smoothed = smoothed * 0.72 + target * 0.28;
      if (visualizerElRef.current) {
        visualizerElRef.current.style.setProperty("--voice-level", smoothed.toFixed(4));
        visualizerElRef.current.style.setProperty(
          "--voice-scale",
          (1 + Math.min(0.24, smoothed * 0.34)).toFixed(4)
        );
      }
      const canvas = waveformCanvasRef.current;
      if (canvas) {
        waveformTickRef.current += 1;
        if (waveformTickRef.current % 3 === 0) {
          const bars = waveformBarsRef.current;
          bars.copyWithin(0, 1);
          bars[bars.length - 1] = Math.min(1, smoothed);
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);
          const bars = waveformBarsRef.current;
          const count = bars.length;
          const gap = 3;
          const barW = Math.max(2, (w - gap * (count - 1)) / count);
          ctx.fillStyle = statusRef.current === "speaking" ? "#43a08f" : "#ff4c00";
          for (let i = 0; i < count; i++) {
            const amp = Math.max(0.08, bars[i]);
            const barH = Math.max(3, amp * (h - 2));
            const x = i * (barW + gap);
            const y = (h - barH) / 2;
            ctx.beginPath();
            if (typeof ctx.roundRect === "function") {
              ctx.roundRect(x, y, barW, barH, barW / 2);
            } else {
              ctx.rect(x, y, barW, barH);
            }
            ctx.fill();
          }
        }
      }
      rafIdRef.current = window.requestAnimationFrame(tick);
    };
    rafIdRef.current = window.requestAnimationFrame(tick);
  }, []);

  const bindVisualizerElement = useCallback((el: HTMLElement | null) => {
    visualizerElRef.current = el;
  }, []);

  const bindWaveformCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    waveformCanvasRef.current = canvas;
  }, []);

  const cleanupAnalysers = useCallback(() => {
    if (analyserCtxRef.current && analyserCtxRef.current.state !== "closed") {
      try {
        void analyserCtxRef.current.close();
      } catch {}
    }
    analyserCtxRef.current = null;
    analyserRef.current = null;
    analyserDataRef.current = null;

    if (localAnalyserCtxRef.current && localAnalyserCtxRef.current.state !== "closed") {
      try {
        void localAnalyserCtxRef.current.close();
      } catch {}
    }
    localAnalyserCtxRef.current = null;
    localAnalyserRef.current = null;
    localAnalyserDataRef.current = null;

    if (audioElRef.current) {
      audioElRef.current.srcObject = null;
      audioElRef.current.remove();
      audioElRef.current = null;
    }
    attachedRemoteTrackSidRef.current = null;
  }, []);

  const attachRemoteAudioAnalyser = useCallback((track: RemoteTrack) => {
    if (track.kind !== Track.Kind.Audio) return;
    if (track.sid && attachedRemoteTrackSidRef.current === track.sid) return;
    attachedRemoteTrackSidRef.current = track.sid ?? null;

    if (!audioElRef.current) {
      const el = document.createElement("audio");
      el.autoplay = true;
      el.style.display = "none";
      document.body.appendChild(el);
      audioElRef.current = el;
    }
    track.attach(audioElRef.current);
    const muted = isOutputMutedRef.current || responseModeRef.current === "silent";
    audioElRef.current.muted = muted;
    if (!muted) {
      void audioElRef.current.play().catch(() => setIsAudioPlaybackBlocked(true));
    }

    const ms = track.mediaStream;
    if (!ms) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      const src = ctx.createMediaStreamSource(ms);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.4;
      src.connect(analyser);
      analyserCtxRef.current = ctx;
      analyserRef.current = analyser;
      analyserDataRef.current = new Uint8Array(analyser.frequencyBinCount);
    } catch {
      // Non-fatal visualizer failure
    }
  }, []);

  const publishControl = useCallback(async (payload: Record<string, unknown>) => {
    const room = roomRef.current;
    if (!room || room.state !== "connected") return false;
    try {
      const encoded = new TextEncoder().encode(JSON.stringify(payload));
      await room.localParticipant.publishData(encoded, {
        reliable: true,
        topic: "ascleon.control",
      });
      return true;
    } catch {
      return false;
    }
  }, []);

  // Sync mute & noisyPlace state to LiveKit local mic track
  useEffect(() => {
    isMutedRef.current = isMuted;
    if (!noisyPlace && isHoldToTalkRef.current) {
      isHoldToTalkRef.current = false;
      setIsHoldToTalkActive(false);
    }
    const room = roomRef.current;
    if (room && room.state === "connected") {
      const shouldEnable = !isMuted && (!noisyPlace || isHoldToTalkRef.current);
      const pub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
      if (pub?.track) {
        if (shouldEnable) {
          void pub.unmute().catch(() => {});
        } else {
          void pub.mute().catch(() => {});
        }
      }
    }
  }, [isMuted, noisyPlace]);

  // Sync output mute & responseMode
  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.muted = isOutputMuted || responseMode === "silent";
    }
    void publishControl({ type: "response_mode", mode: responseMode });
  }, [isOutputMuted, responseMode, publishControl]);

  const disconnect = useCallback(() => {
    cancelAgentWaitRef.current?.();
    cancelAgentWaitRef.current = null;
    const room = roomRef.current;
    roomRef.current = null;
    isHoldToTalkRef.current = false;
    setIsHoldToTalkActive(false);
    setActiveToolStatus(null);
    setLiveUserCaption("");
    setCurrentCaption("");
    setIsAudioPlaybackBlocked(false);
    stopVisualizerLoop();
    cleanupAnalysers();
    if (room) {
      try {
        void room.disconnect();
      } catch {}
    }
    updateStatus("idle");
  }, [cleanupAnalysers, stopVisualizerLoop, updateStatus]);

  const probeAvailability = useCallback(async (): Promise<boolean> => {
    const now = Date.now();
    const cached = availableCacheRef.current;
    if (cached && now - cached.checkedAt < VOICE_TIMING_CONFIG.liveKitBackoffMs) {
      return cached.available;
    }
    try {
      const res = await fetch("/api/voice/livekit-health", {
        method: "GET",
        signal: AbortSignal.timeout(2_000),
      });
      if (!res.ok) {
        availableCacheRef.current = { available: false, checkedAt: now };
        return false;
      }
      const data = (await res.json().catch(() => ({}))) as { available?: boolean };
      const available = Boolean(data.available);
      availableCacheRef.current = { available, checkedAt: now };
      return available;
    } catch {
      availableCacheRef.current = { available: false, checkedAt: now };
      return false;
    }
  }, []);

  const connect = useCallback(
    async (connectOpts?: {
      agentWaitTimeoutMs?: number;
      voiceNameOverride?: string;
    }): Promise<LiveKitConnectResult> => {
    const agentWaitTimeoutMs = connectOpts?.agentWaitTimeoutMs ?? 45_000;
    const effectiveVoiceName = connectOpts?.voiceNameOverride || voiceName;
    setErrorMessage(null);
    updateStatus("connecting");

    // Create the playback element synchronously inside the user gesture before any await
    if (typeof document !== "undefined" && !audioElRef.current) {
      const el = document.createElement("audio");
      el.autoplay = true;
      el.setAttribute("playsinline", "true");
      el.style.display = "none";
      document.body.appendChild(el);
      audioElRef.current = el;
    }

    try {
      const res = await fetch("/api/voice/livekit-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(12_000),
        body: JSON.stringify({
          bookId,
          bookTitle,
          bookTopic,
          pageNumber,
          pageText,
          selectedText,
          authoritativeReferences,
          studyScope,
          topicMap: topicMap.slice(0, 50),
          language,
          teachingMode,
          answerDepth,
          responseMode,
          voiceName: effectiveVoiceName,
          noisyPlace,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        available?: boolean;
        reason?: string;
        token?: string;
        serverUrl?: string;
        error?: string;
      };

      if (res.ok && data.available === false) {
        availableCacheRef.current = { available: false, checkedAt: Date.now() };
        updateStatus("idle");
        return { connected: false, unavailable: true, error: data.reason || "livekit_not_configured" };
      }

      if (!res.ok || !data.token || !data.serverUrl) {
        const msg = data.error || `LiveKit token failed (${res.status})`;
        setErrorMessage(msg);
        updateStatus("error");
        return { connected: false, error: msg };
      }

      availableCacheRef.current = { available: true, checkedAt: Date.now() };

      if (roomRef.current) {
        try {
          await roomRef.current.disconnect();
        } catch {}
        roomRef.current = null;
      }
      cleanupAnalysers();
      agentJoinedRef.current = false;

      const isAgentParticipant = (p: RemoteParticipant): boolean => {
        const maybeAgent = (p as RemoteParticipant & { isAgent?: boolean }).isAgent;
        return (
          Boolean(maybeAgent) ||
          p.kind === ParticipantKind.AGENT ||
          Boolean(p.attributes?.["lk.agent.state"]) ||
          p.identity.startsWith("agent-")
        );
      };

      const upsertMessage = (id: string, role: "user" | "mentor", text: string) => {
        setMessages((prev) => {
          const idx = prev.findIndex((m) => m.id === id);
          if (idx >= 0) {
            if (prev[idx].text === text) return prev;
            const updated = prev.slice();
            updated[idx] = { ...prev[idx], text };
            return updated;
          }
          return [
            ...prev,
            {
              id,
              role,
              text,
              time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            },
          ];
        });
      };

      let resolveAgentWait: (() => void) | null = null;
      let rejectAgentWait: ((err: { type: "timeout" | "session_error" | "disconnected" | "cancelled"; message: string }) => void) | null = null;
      let agentWaitSettled = false;
      const settleAgentJoined = () => {
        agentJoinedRef.current = true;
        if (!agentWaitSettled && resolveAgentWait) {
          agentWaitSettled = true;
          resolveAgentWait();
        }
      };
      const settleAgentWaitError = (err: {
        type: "timeout" | "session_error" | "disconnected" | "cancelled";
        message: string;
      }) => {
        if (!agentWaitSettled && rejectAgentWait) {
          agentWaitSettled = true;
          rejectAgentWait(err);
        }
      };

      const captureOptions: AudioCaptureOptions = {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };

      const room = new Room({
        adaptiveStream: false,
        dynacast: false,
        audioCaptureDefaults: captureOptions,
      });
      roomRef.current = room;

      // Register browser RPC handlers matching the LiveKit voice agent
      room.localParticipant.registerRpcMethod("getCurrentStudyPage", async () => {
        return JSON.stringify({
          bookTitle: latestBookTitleRef.current,
          pageNumber: latestPageNumRef.current,
          studyScope: JSON.stringify(latestStudyScopeRef.current || {}),
          pageText: latestPageTextRef.current.slice(0, 3200),
        });
      });

      room.localParticipant.registerRpcMethod("navigateAndTeachVisual", async (rpcData) => {
        try {
          const callArgs = JSON.parse(rpcData.payload || "{}") as Record<string, unknown>;
          const rawPage = Number(callArgs.pageNumber);
          const validPage =
            Number.isFinite(rawPage) && rawPage >= 1 ? Math.round(rawPage) : undefined;
          const quote =
            typeof callArgs.quote === "string" && callArgs.quote.trim()
              ? callArgs.quote.trim()
              : undefined;
          const targetPage = validPage ?? latestPageNumRef.current;
          if (validPage) onNavigateToPageRef.current?.(validPage);
          const highlighted =
            quote && onHighlightQuoteRef.current
              ? Boolean(onHighlightQuoteRef.current(targetPage, quote))
              : false;
          const trigger: VisualTriggerEvent = {
            conceptName:
              typeof callArgs.conceptName === "string" && callArgs.conceptName
                ? callArgs.conceptName
                : validPage
                  ? `Page ${validPage}`
                  : quote
                    ? quote.slice(0, 40)
                    : "Concept",
            action:
              typeof callArgs.action === "string"
                ? callArgs.action
                : quote
                  ? "highlight_concept"
                  : "navigate_page",
            pageNumber: targetPage,
            quote,
            explanation:
              typeof callArgs.explanation === "string" ? callArgs.explanation : undefined,
          };
          setActiveVisualTrigger(trigger);
          onVisualTriggerRef.current?.(trigger);
          return JSON.stringify({
            status: "displayed_on_screen",
            action: trigger.action,
            pageNumber: targetPage,
            highlighted,
            concept: trigger.conceptName,
          });
        } catch (err) {
          return JSON.stringify({
            error: err instanceof Error ? err.message : "Navigation RPC failed.",
          });
        }
      });

      room.localParticipant.registerRpcMethod("sketchMechanism", async (rpcData) => {
        try {
          const callArgs = JSON.parse(rpcData.payload || "{}") as Record<string, unknown>;
          const rawSteps = Array.isArray(callArgs.steps) ? callArgs.steps : [];
          const steps: LiveSketchStep[] = rawSteps
            .slice(0, 6)
            .map((s) => {
              const obj = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
              const tone: LiveSketchStep["tone"] =
                obj.tone === "pathology" || obj.tone === "pearl" ? obj.tone : "normal";
              return {
                title: String(obj.title || "Step").trim().slice(0, 48),
                detail:
                  typeof obj.detail === "string" && obj.detail.trim()
                    ? obj.detail.trim().slice(0, 90)
                    : undefined,
                tone,
              };
            })
            .filter((s) => s.title.length > 0);
          const sketch: LiveSketchPayload = {
            id: `lk-sketch-${Date.now()}`,
            title: String(callArgs.title || "Mechanism").trim().slice(0, 64),
            layout:
              callArgs.layout === "compare" || callArgs.layout === "formula"
                ? callArgs.layout
                : "chain",
            steps: steps.length > 0 ? steps : [{ title: "Key Mechanism", tone: "normal" }],
            formula: typeof callArgs.formula === "string" ? callArgs.formula.trim().slice(0, 180) : undefined,
            sourcePage:
              Number.isFinite(Number(callArgs.sourcePage)) && Number(callArgs.sourcePage) >= 1
                ? Math.round(Number(callArgs.sourcePage))
                : latestPageNumRef.current,
            createdAt: Date.now(),
          };
          setLiveSketch(sketch);
          return JSON.stringify({ status: "sketch_displayed", title: sketch.title });
        } catch (err) {
          return JSON.stringify({
            error: err instanceof Error ? err.message : "Sketch RPC failed.",
          });
        }
      });

      room.localParticipant.registerRpcMethod("showClinicalChallenge", async (rpcData) => {
        try {
          const callArgs = JSON.parse(rpcData.payload || "{}") as Record<string, unknown>;
          const rawClues = Array.isArray(callArgs.clues) ? callArgs.clues : [];
          const challenge: ClinicalChallengePayload = {
            id: `lk-case-${Date.now()}`,
            title: String(callArgs.title || "Clinical Challenge").trim().slice(0, 80),
            vignette: String(callArgs.vignette || "").trim().slice(0, 420),
            clues: rawClues.slice(0, 5).map((c) => String(c || "").trim().slice(0, 90)).filter(Boolean),
            question: String(callArgs.question || "").trim().slice(0, 260),
            hint: typeof callArgs.hint === "string" ? callArgs.hint.trim().slice(0, 220) : undefined,
            answer: typeof callArgs.answer === "string" ? callArgs.answer.trim().slice(0, 420) : undefined,
            sourcePage:
              Number.isFinite(Number(callArgs.sourcePage)) && Number(callArgs.sourcePage) >= 1
                ? Math.round(Number(callArgs.sourcePage))
                : latestPageNumRef.current,
            createdAt: Date.now(),
          };
          setClinicalChallenge(challenge);
          return JSON.stringify({ status: "challenge_displayed", title: challenge.title });
        } catch (err) {
          return JSON.stringify({
            error: err instanceof Error ? err.message : "Challenge RPC failed.",
          });
        }
      });

      room.localParticipant.registerRpcMethod("inspectPageVisual", async (rpcData) => {
        try {
          const callArgs = JSON.parse(rpcData.payload || "{}") as Record<string, unknown>;
          const rawTarget = Number(callArgs.pageNumber);
          const targetPage =
            Number.isFinite(rawTarget) && rawTarget >= 1 ? Math.round(rawTarget) : undefined;
          const captured = await onCapturePageVisualRef.current?.(targetPage);
          const img = snippedDiagramUrlRef.current || captured || null;
          if (!img) {
            return JSON.stringify({
              status: "no_visual_available",
              pageNumber: targetPage ?? latestPageNumRef.current,
            });
          }
          const match = img.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
          if (match) {
            // Chunk safety: only push compact JPEG payloads (< 90 KB base64) over reliable data channel
            const mimeType = match[1];
            const data = match[2];
            if (data.length <= 120_000) {
              await publishControl({
                type: "visual_image",
                mimeType,
                data,
                pageNumber: targetPage ?? latestPageNumRef.current,
              });
              return JSON.stringify({
                status: "visual_sent",
                pageNumber: targetPage ?? latestPageNumRef.current,
                note: "Real page image pushed to LiveKit agent.",
              });
            }
          }
          return JSON.stringify({
            status: "visual_too_large",
            pageNumber: targetPage ?? latestPageNumRef.current,
            note: "Page visual exceeded data channel budget; rely on extracted text.",
          });
        } catch (err) {
          return JSON.stringify({
            error: err instanceof Error ? err.message : "Visual inspect RPC failed.",
          });
        }
      });

      // Register LiveKit transcription text stream handler with per-stream text and idempotent upsert
      room.registerTextStreamHandler("lk.transcription", async (reader, participantInfo) => {
        const segmentId = reader.info.attributes?.["lk.segment_id"] || reader.info.id;
        const isFinal = reader.info.attributes?.["lk.transcription_final"] === "true";
        const isLocal = participantInfo.identity === room.localParticipant.identity;
        let streamText = "";
        let aborted = false;

        try {
          for await (const chunk of reader) {
            streamText += chunk;
            const clean = streamText.trim();
            if (!clean || isHallucinatedNoiseTranscript(clean)) continue;
            if (isLocal) {
              setLiveUserCaption(clean);
            } else {
              setCurrentCaption(clean);
            }
          }
        } catch {
          aborted = true;
        }

        const committed = streamText.trim();
        if (committed && !isHallucinatedNoiseTranscript(committed)) {
          if (isLocal) {
            if (isFinal) {
              setLiveUserCaption("");
              upsertMessage(`lk-user-${segmentId}`, "user", committed);
            }
          } else {
            if (!aborted || isFinal) {
              setCurrentCaption("");
              upsertMessage(`lk-mentor-${segmentId}`, "mentor", committed);
            }
          }
        } else if (!isLocal && (!aborted || isFinal)) {
          setCurrentCaption("");
        } else if (isLocal && isFinal) {
          setLiveUserCaption("");
        }
      });

      room.on(RoomEvent.ParticipantConnected, (participant: RemoteParticipant) => {
        if (isAgentParticipant(participant)) {
          settleAgentJoined();
        }
      });

      room.on(
        RoomEvent.ParticipantAttributesChanged,
        (changed: Record<string, string>, participant) => {
          if (participant.identity === room.localParticipant.identity) return;
          if (changed["ascleon.gemini_ready"] === "true") {
            setActiveToolStatus((prev) =>
              prev === "Warming up mentor…" ? null : prev
            );
          }
          const agentState = changed["lk.agent.state"];
          if (agentState) {
            settleAgentJoined();
          }
          if (agentState === "speaking") {
            updateStatus("speaking");
          } else if (agentState === "listening" || agentState === "thinking") {
            updateStatus("listening");
          }
        }
      );

      room.on(
        RoomEvent.TrackSubscribed,
        (track: RemoteTrack, _pub: RemoteTrackPublication, _participant: RemoteParticipant) => {
          if (track.kind === Track.Kind.Audio) {
            settleAgentJoined();
            attachRemoteAudioAnalyser(track);
          }
        }
      );

      room.on(RoomEvent.ParticipantDisconnected, (participant: RemoteParticipant) => {
        if (roomRef.current !== room) return;
        if (agentJoinedRef.current && isAgentParticipant(participant)) {
          roomRef.current = null;
          stopVisualizerLoop();
          cleanupAnalysers();
          setActiveToolStatus(null);
          setErrorMessage("LiveKit voice mentor disconnected. Tap Start to reconnect.");
          updateStatus("error");
          try {
            void room.disconnect();
          } catch {}
        }
      });

      room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
        setIsAudioPlaybackBlocked(!room.canPlaybackAudio);
      });

      room.on(RoomEvent.DataReceived, (payload, _participant, _kind, topic) => {
        if (topic === "ascleon.session_error") {
          let errMsg = "LiveKit voice mentor encountered a session error.";
          try {
            const parsed = JSON.parse(new TextDecoder().decode(payload)) as { message?: string };
            if (typeof parsed.message === "string" && parsed.message.trim()) {
              errMsg = parsed.message.trim();
            }
          } catch {
            // Use fallback message
          }
          if (!agentWaitSettled) {
            settleAgentWaitError({ type: "session_error", message: errMsg });
          }
          if (roomRef.current === room) {
            roomRef.current = null;
            stopVisualizerLoop();
            cleanupAnalysers();
            setActiveToolStatus(null);
            setErrorMessage(errMsg);
            updateStatus("error");
            try {
              void room.disconnect();
            } catch {}
          }
          return;
        }
        if (topic !== "ascleon.tool_status") return;
        try {
          const msg = JSON.parse(new TextDecoder().decode(payload)) as { status?: string | null };
          setActiveToolStatus(msg.status || null);
        } catch {
          // Ignore malformed event
        }
      });

      room.on(RoomEvent.Reconnecting, () => updateStatus("reconnecting"));
      room.on(RoomEvent.Reconnected, () => updateStatus("listening"));
      room.on(RoomEvent.Disconnected, () => {
        if (!agentWaitSettled) {
          settleAgentWaitError({
            type: "disconnected",
            message: "Disconnected before LiveKit voice mentor joined.",
          });
        }
        if (roomRef.current === room) {
          roomRef.current = null;
          stopVisualizerLoop();
          cleanupAnalysers();
          setActiveToolStatus(null);
          updateStatus("idle");
        }
      });

      await room.connect(data.serverUrl, data.token, { autoSubscribe: true });
      await room.startAudio().catch(() => {});
      setIsAudioPlaybackBlocked(!room.canPlaybackAudio);
      lastReportedPageRef.current = pageNumber;

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("ascleon:audio-exclusive", {
            detail: { source: "live-voice" },
          })
        );
      }

      // Enable microphone with simple fallback (avoid voiceIsolation stalls on Windows Chrome)
      try {
        await room.localParticipant.setMicrophoneEnabled(true, captureOptions);
      } catch (micErr) {
        const name = micErr instanceof Error ? micErr.name : "";
        if (name === "OverconstrainedError" || name === "TypeError") {
          await room.localParticipant.setMicrophoneEnabled(true, { channelCount: 1 });
        } else {
          throw micErr;
        }
      }

      // Wait for LiveKit agent worker to join
      const existingAgent = Array.from(room.remoteParticipants.values()).some(isAgentParticipant);
      if (agentJoinedRef.current || existingAgent) {
        settleAgentJoined();
      } else {
        setActiveToolStatus("Connecting to LiveKit mentor…");
        const agentWaitResult = await new Promise<
          | { ok: true }
          | {
              ok: false;
              type: "timeout" | "session_error" | "disconnected" | "cancelled";
              message: string;
            }
        >((resolve) => {
          const timer = window.setTimeout(() => {
            settleAgentWaitError({
              type: "timeout",
              message: "livekit_agent_timeout",
            });
          }, agentWaitTimeoutMs);
          resolveAgentWait = () => {
            window.clearTimeout(timer);
            cancelAgentWaitRef.current = null;
            resolve({ ok: true });
          };
          rejectAgentWait = (err) => {
            window.clearTimeout(timer);
            cancelAgentWaitRef.current = null;
            resolve({ ok: false, ...err });
          };
          cancelAgentWaitRef.current = () => {
            settleAgentWaitError({ type: "cancelled", message: "Cancelled" });
          };
        });
        cancelAgentWaitRef.current = null;
        setActiveToolStatus(null);
        if (!agentWaitResult.ok) {
          if (roomRef.current === room) {
            roomRef.current = null;
          }
          stopVisualizerLoop();
          cleanupAnalysers();
          try {
            void room.disconnect();
          } catch {}
          if (agentWaitResult.type === "cancelled") {
            updateStatus("idle");
            return { connected: false };
          }
          if (agentWaitResult.type === "timeout") {
            updateStatus("idle");
            return { connected: false, unavailable: true, error: "livekit_agent_timeout" };
          }
          setErrorMessage(agentWaitResult.message);
          updateStatus("error");
          return { connected: false, error: agentWaitResult.message };
        }
      }

      // Attach any remote audio track that was already subscribed before wait settled
      for (const participant of room.remoteParticipants.values()) {
        for (const pub of participant.trackPublications.values()) {
          if (pub.track && pub.track.kind === Track.Kind.Audio) {
            attachRemoteAudioAnalyser(pub.track as RemoteTrack);
          }
        }
      }

      // Attach local mic analyser for live waveform during listening
      const micPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
      const micStream = micPub?.track?.mediaStream;
      if (micStream) {
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            if (ctx.state === "suspended") {
              void ctx.resume().catch(() => {});
            }
            const src = ctx.createMediaStreamSource(micStream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.4;
            src.connect(analyser);
            localAnalyserCtxRef.current = ctx;
            localAnalyserRef.current = analyser;
            localAnalyserDataRef.current = new Uint8Array(analyser.frequencyBinCount);
          }
        } catch {
          // Non-fatal
        }
      }

      if (micPub) {
        if (isMutedRef.current || noisyPlaceRef.current) {
          await micPub.mute().catch(() => {});
        } else if (micPub.isMuted) {
          await micPub.unmute().catch(() => {});
        }
      }

      startVisualizerLoop();
      updateStatus("listening");
      return { connected: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not connect to LiveKit voice.";
      setErrorMessage(msg);
      updateStatus("error");
      cleanupAnalysers();
      if (roomRef.current) {
        try {
          void roomRef.current.disconnect();
        } catch {}
        roomRef.current = null;
      }
      return { connected: false, error: msg };
    }
  }, [
    bookId,
    bookTitle,
    bookTopic,
    pageNumber,
    pageText,
    selectedText,
    authoritativeReferences,
    studyScope,
    topicMap,
    language,
    teachingMode,
    answerDepth,
    responseMode,
    voiceName,
    noisyPlace,
    attachRemoteAudioAnalyser,
    cleanupAnalysers,
    startVisualizerLoop,
    stopVisualizerLoop,
    updateStatus,
  ]);

  const resumeBlockedAudio = useCallback(async () => {
    const room = roomRef.current;
    if (room) {
      try {
        await room.startAudio();
      } catch {}
      setIsAudioPlaybackBlocked(!room.canPlaybackAudio);
    } else {
      setIsAudioPlaybackBlocked(false);
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  const startHoldToTalk = useCallback(() => {
    if (!noisyPlaceRef.current) return;
    if (pttTailTimerRef.current !== null) {
      window.clearTimeout(pttTailTimerRef.current);
      pttTailTimerRef.current = null;
      isHoldToTalkRef.current = true;
      setIsHoldToTalkActive(true);
      return;
    }
    if (isHoldToTalkRef.current) return;
    isHoldToTalkRef.current = true;
    setIsHoldToTalkActive(true);
    const pub = roomRef.current?.localParticipant.getTrackPublication(Track.Source.Microphone);
    void pub?.unmute().catch(() => {});
    void publishControl({ type: "turn_start" });
  }, [publishControl]);

  const stopHoldToTalk = useCallback(() => {
    if (!isHoldToTalkRef.current && pttTailTimerRef.current === null) return;
    if (pttTailTimerRef.current !== null) {
      window.clearTimeout(pttTailTimerRef.current);
    }
    pttTailTimerRef.current = window.setTimeout(() => {
      pttTailTimerRef.current = null;
      isHoldToTalkRef.current = false;
      setIsHoldToTalkActive(false);
      const pub = roomRef.current?.localParticipant.getTrackPublication(Track.Source.Microphone);
      void pub?.mute().catch(() => {});
      void publishControl({ type: "turn_end" });
      if (statusRef.current === "listening") {
        updateStatus("thinking");
      }
    }, VOICE_TIMING_CONFIG.pttReleaseTailMs);
  }, [publishControl, updateStatus]);

  const sendTextMessage = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      setMessages((prev) => [
        ...prev,
        {
          id: `lk-user-txt-${Date.now()}`,
          role: "user",
          text: clean,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      const room = roomRef.current;
      if (room && room.state === "connected") {
        void room.localParticipant.sendText(clean, { topic: "lk.chat" }).catch(() => {});
      }
    },
    []
  );

  const sendSilentContextUpdate = useCallback(
    (text: string): boolean => {
      const clean = text.trim();
      if (!clean || !roomRef.current || roomRef.current.state !== "connected") return false;
      void publishControl({ type: "silent_context", text: clean });
      return true;
    },
    [publishControl]
  );

  const flushOutputAudio = useCallback(() => {
    outputLevelRef.current = 0;
    if (roomRef.current && roomRef.current.state === "connected") {
      void publishControl({ type: "interrupt" });
    }
  }, [publishControl]);

  const getAudioLevels = useCallback(() => {
    // Strictly derived from remote professor audio track only (zero student-mic bleed into mouth)
    const isSpeaking = statusRef.current === "speaking";
    if (!isSpeaking) {
      return {
        inputRms: inputLevelRef.current,
        outputRms: 0,
        mouthOpen: 0,
        f1Low: 0,
        f2Mid: 0,
        sibilantHigh: 0,
      };
    }
    const outRms = outputLevelRef.current;
    const analyser = analyserRef.current;
    const buf = analyserDataRef.current;
    if (analyser && buf && buf.length >= 64) {
      analyser.getByteFrequencyData(buf);
      const bandAvg = (start: number, end: number) => {
        let sum = 0;
        const clampedEnd = Math.min(buf.length, end);
        const count = Math.max(1, clampedEnd - start);
        for (let i = start; i < clampedEnd; i++) sum += buf[i];
        return Math.min(1, sum / count / 135);
      };
      const f1Low = bandAvg(1, 6);
      const f2Mid = bandAvg(6, 15);
      const sibilantHigh = bandAvg(19, 44);
      const mouthOpen = Math.max(0, Math.min(1, Math.max(outRms * 1.8, f1Low * 0.85 + f2Mid * 0.35)));
      return {
        inputRms: inputLevelRef.current,
        outputRms: outRms,
        mouthOpen,
        f1Low,
        f2Mid,
        sibilantHigh,
      };
    }
    const mouthOpen = Math.max(0, Math.min(1, outRms * 1.8));
    return {
      inputRms: inputLevelRef.current,
      outputRms: outRms,
      mouthOpen,
      f1Low: mouthOpen,
      f2Mid: Math.max(0, Math.min(1, outRms * 1.4)),
      sibilantHigh: 0,
    };
  }, []);

  const sendCoachingCue = useCallback(
    (cue: string): boolean => {
      const clean = cue.trim();
      if (!clean || !roomRef.current || roomRef.current.state !== "connected") return false;
      void publishControl({ type: "coaching_cue", text: clean });
      return true;
    },
    [publishControl]
  );

  const sendVisualSnapshot = useCallback(
    (imageDataUrl: string, promptCue?: string): boolean => {
      if (!roomRef.current || roomRef.current.state !== "connected") return false;
      const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (match && match[2].length <= 120_000) {
        void publishControl({
          type: "visual_image",
          mimeType: match[1],
          data: match[2],
          pageNumber: latestPageNumRef.current,
        });
      }
      if (promptCue && promptCue.trim()) {
        void publishControl({ type: "visual_cue", text: promptCue.trim() });
      }
      return true;
    },
    [publishControl]
  );

  const updatePageContext = useCallback(
    (newPageText: string, newPageNumber: number) => {
      latestPageTextRef.current = (newPageText || "").trim();
      latestPageNumRef.current = newPageNumber;
      if (newPageNumber === lastReportedPageRef.current) return;
      lastReportedPageRef.current = newPageNumber;
      void publishControl({
        type: "page_context",
        pageNumber: newPageNumber,
        pageText: latestPageTextRef.current.slice(0, 3000),
      });
    },
    [publishControl]
  );

  const reconnectSession = useCallback(async () => {
    disconnect();
    const res = await connect();
    return res.connected;
  }, [disconnect, connect]);

  const resetSession = useCallback(() => {
    disconnect();
    agentJoinedRef.current = false;
    setMessages([]);
    setCurrentCaption("");
    setLiveUserCaption("");
    setErrorMessage(null);
    setActiveToolStatus(null);
    setActiveVisualTrigger(null);
    setLiveSketch(null);
    setClinicalChallenge(null);
  }, [disconnect]);

  useEffect(() => {
    return () => {
      if (roomRef.current) {
        try {
          void roomRef.current.disconnect();
        } catch {}
        roomRef.current = null;
      }
      stopVisualizerLoop();
      cleanupAnalysers();
    };
  }, [cleanupAnalysers, stopVisualizerLoop]);

  return {
    status,
    isConnected:
      status === "listening" ||
      status === "thinking" ||
      status === "speaking" ||
      status === "reconnecting",
    isMuted,
    toggleMute,
    isHoldToTalkActive,
    startHoldToTalk,
    stopHoldToTalk,
    connect,
    disconnect,
    reconnectSession,
    resetSession,
    probeAvailability,
    bindVisualizerElement,
    bindWaveformCanvas,
    sendTextMessage,
    sendCoachingCue,
    sendSilentContextUpdate,
    sendVisualSnapshot,
    flushOutputAudio,
    getAudioLevels,
    updatePageContext,
    messages,
    currentCaption,
    liveUserCaption,
    isAudioPlaybackBlocked,
    resumeBlockedAudio,
    errorMessage,
    activeVisualTrigger,
    activeToolStatus,
    liveSketch,
    clearLiveSketch: () => setLiveSketch(null),
    clinicalChallenge,
    clearClinicalChallenge: () => setClinicalChallenge(null),
    clearVisualTrigger: () => setActiveVisualTrigger(null),
  };
}
