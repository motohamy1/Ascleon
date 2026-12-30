"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  StudyLanguage,
  isHallucinatedNoiseTranscript,
  joinStreamingTranscript,
} from "@/lib/language";
import { DEFAULT_LIVE_VOICE } from "@/lib/voice-config";
import {
  ClinicalChallengePayload,
  CompactTopicEntry,
  LiveSketchPayload,
  LiveSketchStep,
  VOICE_TIMING_CONFIG,
  VoiceAnswerDepth,
  VoiceResponseMode,
  VoiceStudyScopeInput,
  VoiceTeachingMode,
} from "@/lib/voice/mentor-ui";
import {
  advancePedagogyStateAfterChallenge,
  advancePedagogyStateAfterMentor,
  buildTutorStateAnchor,
  createInitialPedagogyState,
  isAudioCheckUtterance,
  isDontKnowUtterance,
  isShortBackchannel,
  type VoicePedagogyState,
} from "@/lib/voice/pedagogy-state";
import { getVoiceTransportAdapter } from "@/lib/client/ai-runtime-adapter";

export interface LiveVoiceMessage {
  id: string;
  role: "user" | "mentor";
  text: string;
  time: string;
  interrupted?: boolean;
}

export interface VisualTriggerEvent {
  conceptName: string;
  action: "navigate_page" | "highlight_concept" | "open_morph" | string;
  pageNumber?: number;
  quote?: string;
  explanation?: string;
}

export interface UseLiveVoiceOptions {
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
  customTokenEndpoint?: string;
  customTokenBody?: Record<string, unknown>;
  extraToolDeclarations?: ReadonlyArray<Record<string, unknown>>;
  onCustomToolCall?: (call: {
    id: string;
    name: string;
    args: Record<string, unknown>;
  }) => Promise<
    | Record<string, unknown>
    | {
        __scheduling: "SILENT" | "WHEN_IDLE" | "INTERRUPT" | "AUTO_SPEAK_IF_SILENT";
        output: Record<string, unknown>;
      }
    | null
  >;
  allowMicFallback?: boolean;
  onTurnDrain?: (lastMentorText: string) => void;
  onUserSpeechTurn?: (text: string) => void;
  onInterrupted?: () => void;
}

export type LiveVoiceStatus =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "reconnecting"
  | "error";

interface CachedToken {
  key: string;
  token: string;
  model: string;
  noisyPlace: boolean;
  wsUrl?: string;
  transportMode: "constrained-ephemeral" | "relay" | "detached";
  fetchedAt: number;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return window.btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function createAudioContext(desiredSampleRate: number): AudioContext {
  const AudioCtx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext!;
  try {
    return new AudioCtx({ sampleRate: desiredSampleRate });
  } catch {
    return new AudioCtx();
  }
}

function getConstrainedNetworkLimitBytes(): number {
  if (typeof navigator === "undefined") return 65_536;
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string; saveData?: boolean };
  };
  const eff = nav.connection?.effectiveType;
  if (nav.connection?.saveData || eff === "slow-2g" || eff === "2g" || eff === "3g") {
    return 24_576;
  }
  return 65_536;
}

function parseDataUrlImage(dataUrl: string): { mimeType: string; data: string } | null {
  const trimmed = (dataUrl || "").trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  return null;
}

function getToolStatusLabel(toolName: string, language: StudyLanguage, args?: Record<string, unknown>): string {
  const isAr = language === "ar" || language === "mixed";
  switch (toolName) {
    case "search_book_rag":
      return isAr ? "بيبحث في صفحات الكتاب…" : "Searching across the book…";
    case "read_full_topic": {
      const topic = typeof args?.topicTitle === "string" && args.topicTitle ? ` (${args.topicTitle})` : "";
      return isAr ? `بيقرأ الموضوع بالكامل${topic}…` : `Reading full topic${topic}…`;
    }
    case "fetch_higher_authority_layer":
      return isAr ? "بيستدعي المراجع الأعلى والـ Guidelines…" : "Checking higher-authority references…";
    case "consult_deep_mentor":
      return isAr ? "بيحلل السؤال بعمق…" : "Running deep academic analysis…";
    case "inspect_page_visual":
      return isAr ? "بيفحص الرسمة أو الشكل في الصفحة…" : "Inspecting page figure/diagram…";
    default:
      return isAr ? "بيراجع السياق الدراسي…" : "Reviewing study context…";
  }
}

export function useLiveVoice({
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
  customTokenEndpoint,
  customTokenBody,
  onCustomToolCall,
  allowMicFallback = false,
  onTurnDrain,
  onUserSpeechTurn,
  onInterrupted,
}: UseLiveVoiceOptions) {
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
  const [errorMessage, setErrorMessageState] = useState<string | null>(null);
  const [activeVisualTrigger, setActiveVisualTrigger] = useState<VisualTriggerEvent | null>(null);
  const [activeToolStatus, setActiveToolStatus] = useState<string | null>(null);
  const [liveSketch, setLiveSketch] = useState<LiveSketchPayload | null>(null);
  const [clinicalChallenge, setClinicalChallenge] = useState<ClinicalChallengePayload | null>(null);
  const [pedagogyState, setPedagogyState] = useState<VoicePedagogyState>(() =>
    createInitialPedagogyState()
  );

  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderNodeRef = useRef<AudioWorkletNode | null>(null);
  const playerNodeRef = useRef<AudioWorkletNode | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputFftDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const pttTailTimerRef = useRef<number | null>(null);
  const turnWatchdogRef = useRef<number | null>(null);
  const pendingToolsInFlightRef = useRef(0);
  const pedagogyStateRef = useRef<VoicePedagogyState>(createInitialPedagogyState());
  const turnDispatchAtRef = useRef<number>(0);

  const statusRef = useRef<LiveVoiceStatus>("idle");
  const lastErrorRef = useRef<string | null>(null);
  const endpointOverrideRef = useRef<string | null>(null);
  const bodyOverrideRef = useRef<Record<string, unknown> | null>(null);
  const voiceOverrideRef = useRef<string | null>(null);
  const sawAudioInTurnRef = useRef(false);
  const isMutedRef = useRef(Boolean(controlledMuted));
  const noisyPlaceRef = useRef(noisyPlace);
  const isHoldToTalkActiveRef = useRef(false);
  const isSetupCompleteRef = useRef(false);
  const manualDisconnectRef = useRef(false);
  const connectingPromiseRef = useRef<Promise<boolean> | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const pendingTextQueueRef = useRef<string[]>([]);
  const lastReportedPageRef = useRef<number>(pageNumber);
  const cachedTokenRef = useRef<CachedToken | null>(null);
  const resumptionHandleRef = useRef<string | null>(null);
  const inputCaptionAccRef = useRef("");
  const outputCaptionAccRef = useRef("");
  const sawGeminiInputForTurnRef = useRef(false);
  const sawOutputTranscriptionRef = useRef(false);
  const preConnectAudioBufferRef = useRef<ArrayBuffer[]>([]);
  const prefetchCacheRef = useRef<
    Map<string, { queryTokens: Set<string>; fetchedAt: number; result: Record<string, unknown> }>
  >(new Map());
  const prefetchTimerRef = useRef<number | null>(null);
  const prefetchFiredForTurnRef = useRef(false);
  const speechRecRef = useRef<{
    stop?: () => void;
    abort?: () => void;
  } | null>(null);
  const isPlayerPlayingRef = useRef(false);
  const turnFinishedOnServerRef = useRef(false);
  const drainWatchdogRef = useRef<number | null>(null);
  const pageSyncTimerRef = useRef<number | null>(null);
  const lastSentSnipRef = useRef<string | null>(null);
  const latestBookIdRef = useRef<string>(bookId);
  const latestBookTopicRef = useRef<string>(bookTopic);
  const latestStudyScopeRef = useRef<VoiceStudyScopeInput | undefined>(studyScope);
  const latestTopicMapRef = useRef<CompactTopicEntry[]>(topicMap);
  const latestLanguageRef = useRef<StudyLanguage>(language);
  const latestTeachingModeRef = useRef<VoiceTeachingMode>(teachingMode);
  const latestAnswerDepthRef = useRef<VoiceAnswerDepth>(answerDepth);
  const latestResponseModeRef = useRef<VoiceResponseMode>(responseMode);
  const isOutputMutedRef = useRef<boolean>(isOutputMuted);
  const waveformCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveformBarsRef = useRef<Float32Array>(new Float32Array(32));
  const waveformTickRef = useRef<number>(0);
  const snippedDiagramUrlRef = useRef<string | null>(snippedDiagramUrl);
  const onCapturePageVisualRef = useRef<
    ((targetPage?: number) => Promise<string | null> | string | null) | undefined
  >(onCapturePageVisual);
  const onNavigateToPageRef = useRef<((page: number) => void) | undefined>(onNavigateToPage);
  const onHighlightQuoteRef = useRef<
    ((pageNumber: number, quote: string | null) => boolean | void) | undefined
  >(onHighlightQuote);
  const onVisualTriggerRef = useRef<((event: VisualTriggerEvent) => void) | undefined>(onVisualTrigger);
  const onCustomToolCallRef = useRef(onCustomToolCall);
  const allowMicFallbackRef = useRef(allowMicFallback);
  const onTurnDrainRef = useRef(onTurnDrain);
  const onUserSpeechTurnRef = useRef(onUserSpeechTurn);
  const onInterruptedRef = useRef(onInterrupted);
  const latestPageTextRef = useRef<string>(selectedText || pageText || "");
  const latestPageNumRef = useRef<number>(pageNumber);
  const latestBookTitleRef = useRef<string>(bookTitle);
  const connectInternalRef = useRef<((isReconnect: boolean) => Promise<boolean>) | null>(null);
  const prevLanguageRef = useRef<StudyLanguage>(language);
  const prevVoiceNameRef = useRef<string>(voiceName);
  const prevTeachingModeRef = useRef<VoiceTeachingMode>(teachingMode);
  const prevAnswerDepthRef = useRef<VoiceAnswerDepth>(answerDepth);

  useEffect(() => {
    latestBookIdRef.current = bookId;
    latestBookTopicRef.current = bookTopic;
    latestStudyScopeRef.current = studyScope;
    latestTopicMapRef.current = topicMap;
    latestLanguageRef.current = language;
    latestTeachingModeRef.current = teachingMode;
    latestAnswerDepthRef.current = answerDepth;
    latestResponseModeRef.current = responseMode;
    isOutputMutedRef.current = isOutputMuted;
    snippedDiagramUrlRef.current = snippedDiagramUrl;
    onCapturePageVisualRef.current = onCapturePageVisual;
    onNavigateToPageRef.current = onNavigateToPage;
    onHighlightQuoteRef.current = onHighlightQuote;
    onVisualTriggerRef.current = onVisualTrigger;
    latestPageTextRef.current = (selectedText || pageText || "").trim();
    latestPageNumRef.current = pageNumber;
    latestBookTitleRef.current = bookTitle;
  }, [
    bookId,
    bookTopic,
    studyScope,
    topicMap,
    language,
    teachingMode,
    answerDepth,
    responseMode,
    isOutputMuted,
    snippedDiagramUrl,
    onCapturePageVisual,
    onNavigateToPage,
    onHighlightQuote,
    onVisualTrigger,
    selectedText,
    pageText,
    pageNumber,
    bookTitle,
  ]);

  useEffect(() => {
    onCustomToolCallRef.current = onCustomToolCall;
    allowMicFallbackRef.current = allowMicFallback;
    onTurnDrainRef.current = onTurnDrain;
    onUserSpeechTurnRef.current = onUserSpeechTurn;
    onInterruptedRef.current = onInterrupted;
  }, [onCustomToolCall, allowMicFallback, onTurnDrain, onUserSpeechTurn, onInterrupted]);

  // Visual level refs updated by worklets, read by rAF loop (zero React re-renders per frame)
  const inputLevelRef = useRef(0);
  const outputLevelRef = useRef(0);
  const visualizerElRef = useRef<HTMLElement | null>(null);
  const rafIdRef = useRef<number | null>(null);

  // Telemetry for measurement
  const metricsRef = useRef({
    connectStartedAt: 0,
    connectDurationMs: 0,
    firstAudioLatencyMs: 0,
    lastFirstAudioLatencyMs: 0,
    avgFirstAudioLatencyMs: 0,
    turnCount: 0,
    watchdogRecoveries: 0,
    lastToolMs: 0,
    thoughtPartsCount: 0,
    underrunCount: 0,
    bargeInCount: 0,
    reconnectCount: 0,
  });

  const setErrorMessage = useCallback((msg: string | null) => {
    lastErrorRef.current = msg;
    setErrorMessageState(msg);
  }, []);

  const updateStatus = useCallback((next: LiveVoiceStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const syncMetrics = useCallback(() => {
    if (typeof window !== "undefined") {
      (window as Window & { __ascleonVoiceMetrics?: typeof metricsRef.current }).__ascleonVoiceMetrics = {
        ...metricsRef.current,
      };
    }
  }, []);

  useEffect(() => {
    if (outputGainRef.current) {
      outputGainRef.current.gain.value =
        isOutputMuted || responseMode === "silent" ? 0 : 1;
    }
  }, [isOutputMuted, responseMode]);

  useEffect(() => {
    const prevMuted = isMutedRef.current;
    isMutedRef.current = isMuted;
    if (recorderNodeRef.current) {
      recorderNodeRef.current.port.postMessage({
        command: isMuted ? "stop" : "start",
      });
    }
    if (
      !prevMuted &&
      isMuted &&
      !noisyPlaceRef.current &&
      isSetupCompleteRef.current &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    }
  }, [isMuted]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  // rAF loop driving orb CSS variables and waveform canvas without React re-renders
  const startVisualizerLoop = useCallback(() => {
    if (rafIdRef.current !== null) return;
    let smoothed = 0;
    const tick = () => {
      const target =
        statusRef.current === "speaking" ? outputLevelRef.current : inputLevelRef.current;
      smoothed = smoothed * 0.72 + target * 0.28;
      const el = visualizerElRef.current;
      if (el) {
        el.style.setProperty("--voice-level", smoothed.toFixed(4));
        el.style.setProperty("--voice-scale", (1 + Math.min(0.24, smoothed * 0.34)).toFixed(4));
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
          const color = statusRef.current === "speaking" ? "#43a08f" : "#ff4c00";
          ctx.fillStyle = color;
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
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, []);

  const bindVisualizerElement = useCallback((el: HTMLElement | null) => {
    visualizerElRef.current = el;
  }, []);

  const bindWaveformCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    waveformCanvasRef.current = canvas;
  }, []);

  const cleanupInputAudio = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (recorderNodeRef.current) {
      try {
        recorderNodeRef.current.disconnect();
      } catch {}
      recorderNodeRef.current = null;
    }
    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {}
      silentGainRef.current = null;
    }
    if (inputAudioCtxRef.current && inputAudioCtxRef.current.state !== "closed") {
      try {
        inputAudioCtxRef.current.close();
      } catch {}
      inputAudioCtxRef.current = null;
    }
    inputLevelRef.current = 0;
    outputLevelRef.current = 0;
    isSetupCompleteRef.current = false;
  }, []);

  const clearTurnWatchdog = useCallback(() => {
    if (turnWatchdogRef.current !== null) {
      window.clearTimeout(turnWatchdogRef.current);
      turnWatchdogRef.current = null;
    }
  }, []);

  const clearPttTailTimer = useCallback(() => {
    if (pttTailTimerRef.current !== null) {
      window.clearTimeout(pttTailTimerRef.current);
      pttTailTimerRef.current = null;
    }
  }, []);

  const armTurnWatchdog = useCallback(() => {
    clearTurnWatchdog();
    turnWatchdogRef.current = window.setTimeout(() => {
      turnWatchdogRef.current = null;
      if (
        (statusRef.current === "thinking" || statusRef.current === "listening") &&
        pendingToolsInFlightRef.current === 0 &&
        !isPlayerPlayingRef.current
      ) {
        metricsRef.current.watchdogRecoveries += 1;
        syncMetrics();
        if (statusRef.current === "thinking") {
          updateStatus("listening");
        }
      }
    }, VOICE_TIMING_CONFIG.turnWatchdogMs);
  }, [clearTurnWatchdog, syncMetrics, updateStatus]);

  const cleanupAllAudio = useCallback(() => {
    clearTurnWatchdog();
    clearPttTailTimer();
    cleanupInputAudio();
    if (playerNodeRef.current) {
      try {
        playerNodeRef.current.port.postMessage({ command: "flush" });
        playerNodeRef.current.disconnect();
      } catch {}
      playerNodeRef.current = null;
    }
    if (outputAnalyserRef.current) {
      try {
        outputAnalyserRef.current.disconnect();
      } catch {}
      outputAnalyserRef.current = null;
      outputFftDataRef.current = null;
    }
    if (outputGainRef.current) {
      try {
        outputGainRef.current.disconnect();
      } catch {}
      outputGainRef.current = null;
    }
    if (outputAudioCtxRef.current && outputAudioCtxRef.current.state !== "closed") {
      try {
        outputAudioCtxRef.current.close();
      } catch {}
      outputAudioCtxRef.current = null;
    }
    isPlayerPlayingRef.current = false;
    turnFinishedOnServerRef.current = false;
    sawAudioInTurnRef.current = false;
    stopVisualizerLoop();
  }, [cleanupInputAudio, clearPttTailTimer, clearTurnWatchdog, stopVisualizerLoop]);

  const stopSpeechPreview = useCallback(() => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.abort?.();
      } catch {}
      speechRecRef.current = null;
    }
  }, []);

  const commitUserCaption = useCallback(() => {
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
    prefetchFiredForTurnRef.current = false;
    sawGeminiInputForTurnRef.current = false;
    const text = inputCaptionAccRef.current.trim();
    inputCaptionAccRef.current = "";
    setLiveUserCaption("");
    if (text && !isHallucinatedNoiseTranscript(text)) {
      setMessages((prev) => [
        ...prev,
        {
          id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "user",
          text,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      onUserSpeechTurnRef.current?.(text);
    }
  }, []);

  const commitMentorCaption = useCallback((interrupted = false) => {
    const text = outputCaptionAccRef.current.trim();
    outputCaptionAccRef.current = "";
    sawOutputTranscriptionRef.current = false;
    setCurrentCaption("");
    if (text) {
      setMessages((prev) => [
        ...prev,
        {
          id: `mentor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "mentor",
          text,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          interrupted,
        },
      ]);
    }
  }, []);

  const finishTurnDrain = useCallback(() => {
    if (drainWatchdogRef.current !== null) {
      window.clearTimeout(drainWatchdogRef.current);
      drainWatchdogRef.current = null;
    }
    clearTurnWatchdog();
    const lastMentorText = outputCaptionAccRef.current.trim();
    isPlayerPlayingRef.current = false;
    turnFinishedOnServerRef.current = false;
    sawAudioInTurnRef.current = false;
    if (lastMentorText) {
      const nextPedagogy = advancePedagogyStateAfterMentor(
        pedagogyStateRef.current,
        lastMentorText
      );
      pedagogyStateRef.current = nextPedagogy;
      setPedagogyState(nextPedagogy);
      if (
        nextPedagogy.pendingQuestion &&
        wsRef.current?.readyState === WebSocket.OPEN &&
        isSetupCompleteRef.current
      ) {
        const anchor = buildTutorStateAnchor(nextPedagogy);
        if (anchor) {
          wsRef.current.send(
            JSON.stringify({
              clientContent: {
                turns: [{ role: "user", parts: [{ text: anchor }] }],
                turnComplete: false,
              },
            })
          );
        }
      }
    }
    commitMentorCaption(false);
    if (statusRef.current === "speaking" || statusRef.current === "thinking") {
      updateStatus("listening");
    }
    onTurnDrainRef.current?.(lastMentorText);
  }, [clearTurnWatchdog, commitMentorCaption, updateStatus]);

  const armDrainStallWatchdog = useCallback(
    (ms = 2600) => {
      if (drainWatchdogRef.current !== null) {
        window.clearTimeout(drainWatchdogRef.current);
      }
      drainWatchdogRef.current = window.setTimeout(() => {
        drainWatchdogRef.current = null;
        if (turnFinishedOnServerRef.current && statusRef.current === "speaking") {
          finishTurnDrain();
        }
      }, ms);
    },
    [finishTurnDrain]
  );

  const flushPendingMessages = useCallback(() => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    while (pendingTextQueueRef.current.length > 0) {
      const text = pendingTextQueueRef.current.shift();
      if (text) {
        wsRef.current.send(
          JSON.stringify({
            clientContent: {
              turns: [{ role: "user", parts: [{ text }] }],
              turnComplete: true,
            },
          })
        );
      }
    }
  }, []);

  const tokenCacheKey = `${customTokenEndpoint || "/api/voice/token"}|${bookId}|${bookTitle}|${pageNumber}|${language}|${teachingMode}|${voiceName}|${noisyPlace}|${(selectedText || "").slice(0, 80)}|${JSON.stringify(customTokenBody || {})}`;

  const fetchToken = useCallback(
    async (forceFresh = false): Promise<CachedToken> => {
      const effectiveEndpoint = endpointOverrideRef.current || customTokenEndpoint || "/api/voice/token";
      const effectiveCustomBody = {
        ...(customTokenBody || {}),
        ...(bodyOverrideRef.current || {}),
      };
      const effectiveVoiceName = voiceOverrideRef.current || voiceName;
      const effectiveCacheKey = `${effectiveEndpoint}|${bookId}|${bookTitle}|${pageNumber}|${language}|${teachingMode}|${effectiveVoiceName}|${noisyPlace}|${(selectedText || "").slice(0, 80)}|${JSON.stringify(effectiveCustomBody)}`;

      const cached = cachedTokenRef.current;
      const now = Date.now();
      if (
        !forceFresh &&
        cached &&
        cached.key === effectiveCacheKey &&
        now - cached.fetchedAt < 3 * 60 * 1000
      ) {
        return cached;
      }

      const adapter = getVoiceTransportAdapter();
      const handle = await adapter.acquireSession(
        {
          endpoint: effectiveEndpoint,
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
          voiceName: effectiveVoiceName,
          noisyPlace,
          resumptionHandle: resumptionHandleRef.current,
          extraBody: effectiveCustomBody,
        },
        AbortSignal.timeout(12_000)
      );

      const fresh: CachedToken = {
        key: effectiveCacheKey,
        token: handle.token,
        model: handle.model,
        noisyPlace: handle.noisyPlace,
        wsUrl: handle.wsUrl,
        transportMode: handle.transportMode,
        fetchedAt: Date.now(),
      };
      cachedTokenRef.current = fresh;
      return fresh;
    },
    [
      customTokenEndpoint,
      customTokenBody,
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
      voiceName,
      noisyPlace,
    ]
  );

  useEffect(() => {
    void tokenCacheKey;
  }, [tokenCacheKey]);

  const prefetchToken = useCallback(() => {
    if (statusRef.current !== "idle") return;
    fetchToken(false).catch(() => {});
  }, [fetchToken]);

  const sendRealtimeAudioChunk = useCallback((pcmBuffer: ArrayBuffer) => {
    if (isMutedRef.current) return;
    if (noisyPlaceRef.current && !isHoldToTalkActiveRef.current) {
      return;
    }

    // Buffer first ~2.5s of PCM locally while WS is connecting/reconnecting (zero clipped first words)
    if (
      !isSetupCompleteRef.current ||
      !wsRef.current ||
      wsRef.current.readyState !== WebSocket.OPEN
    ) {
      if (
        statusRef.current === "connecting" ||
        statusRef.current === "reconnecting"
      ) {
        const ring = preConnectAudioBufferRef.current;
        ring.push(pcmBuffer.slice(0));
        if (ring.length > 125) {
          ring.shift();
        }
      }
      return;
    }

    // Drop outgoing frames under WebSocket backpressure so weak mobile links don't build multi-second lag
    if (wsRef.current.bufferedAmount > getConstrainedNetworkLimitBytes()) {
      return;
    }

    const base64Chunk = arrayBufferToBase64(pcmBuffer);
    wsRef.current.send(
      JSON.stringify({
        realtimeInput: {
          audio: {
            mimeType: "audio/pcm;rate=16000",
            data: base64Chunk,
          },
        },
      })
    );
  }, []);

  const ensureOutputPipeline = useCallback(async () => {
    if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === "closed") {
      const outputCtx = createAudioContext(24000);
      outputAudioCtxRef.current = outputCtx;
      if (outputCtx.state === "suspended") {
        await outputCtx.resume();
      }
      await outputCtx.audioWorklet.addModule("/worklets/pcm-player.js");
      const playerNode = new AudioWorkletNode(outputCtx, "pcm-player-processor");
      const outputGain = outputCtx.createGain();
      outputGain.gain.value =
        isOutputMutedRef.current || latestResponseModeRef.current === "silent" ? 0 : 1;
      const analyser = outputCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.4;
      playerNode.connect(outputGain);
      outputGain.connect(analyser);
      analyser.connect(outputCtx.destination);
      playerNodeRef.current = playerNode;
      outputGainRef.current = outputGain;
      outputAnalyserRef.current = analyser;
      outputFftDataRef.current = new Uint8Array(analyser.frequencyBinCount);
      setIsAudioPlaybackBlocked(outputCtx.state === "suspended");

      playerNode.port.onmessage = (event) => {
        if (event.data?.type === "level") {
          outputLevelRef.current = event.data.rms || 0;
          if (turnFinishedOnServerRef.current && isPlayerPlayingRef.current) {
            armDrainStallWatchdog(2600);
          }
        } else if (event.data?.type === "playback_state") {
          isPlayerPlayingRef.current = Boolean(event.data.playing);
          if (typeof event.data.underruns === "number") {
            metricsRef.current.underrunCount = event.data.underruns;
            syncMetrics();
          }
          if (!event.data.playing && turnFinishedOnServerRef.current) {
            finishTurnDrain();
          }
        }
      };
    } else if (outputAudioCtxRef.current.state === "suspended") {
      await outputAudioCtxRef.current.resume().catch(() => {});
      setIsAudioPlaybackBlocked(outputAudioCtxRef.current.state === "suspended");
    }
  }, [armDrainStallWatchdog, finishTurnDrain, syncMetrics]);

  const resumeBlockedAudio = useCallback(async () => {
    if (outputAudioCtxRef.current) {
      try {
        await outputAudioCtxRef.current.resume();
      } catch {}
      setIsAudioPlaybackBlocked(outputAudioCtxRef.current.state === "suspended");
    } else {
      setIsAudioPlaybackBlocked(false);
    }
  }, []);

  const primeOutputAudio = useCallback(() => {
    void ensureOutputPipeline().catch(() => {});
  }, [ensureOutputPipeline]);

  const sendVisualSnapshot = useCallback((imageDataUrl: string, promptCue?: string): boolean => {
    const parsed = parseDataUrlImage(imageDataUrl);
    if (!parsed || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || !isSetupCompleteRef.current) {
      return false;
    }
    wsRef.current.send(
      JSON.stringify({
        realtimeInput: {
          video: {
            mimeType: parsed.mimeType,
            data: parsed.data,
          },
        },
      })
    );
    if (promptCue && promptCue.trim()) {
      wsRef.current.send(
        JSON.stringify({
          realtimeInput: {
            text: promptCue.trim(),
          },
        })
      );
    }
    return true;
  }, []);

  const disconnect = useCallback(() => {
    manualDisconnectRef.current = true;
    isHoldToTalkActiveRef.current = false;
    setIsHoldToTalkActive(false);
    setActiveToolStatus(null);
    preConnectAudioBufferRef.current = [];
    stopSpeechPreview();
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
    if (pageSyncTimerRef.current !== null) {
      window.clearTimeout(pageSyncTimerRef.current);
      pageSyncTimerRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close(1000, "User ended session");
      } catch {}
      wsRef.current = null;
    }
    cleanupAllAudio();
    commitUserCaption();
    commitMentorCaption(false);
    setIsAudioPlaybackBlocked(false);
    updateStatus("idle");
  }, [cleanupAllAudio, commitUserCaption, commitMentorCaption, stopSpeechPreview, updateStatus]);

  const connectInternal = useCallback(
    async (
      isReconnect: boolean,
      overrides?: {
        customTokenEndpoint?: string;
        customTokenBody?: Record<string, unknown>;
        forceFreshToken?: boolean;
        voiceNameOverride?: string;
      }
    ): Promise<boolean> => {
      if (overrides) {
        endpointOverrideRef.current = overrides.customTokenEndpoint ?? null;
        bodyOverrideRef.current = overrides.customTokenBody ?? null;
        voiceOverrideRef.current = overrides.voiceNameOverride ?? null;
        if (
          overrides.forceFreshToken ||
          (overrides.voiceNameOverride && overrides.voiceNameOverride !== prevVoiceNameRef.current)
        ) {
          cachedTokenRef.current = null;
          resumptionHandleRef.current = null;
        }
      }
      if (connectingPromiseRef.current) {
        return connectingPromiseRef.current;
      }

      const promise = (async () => {
        manualDisconnectRef.current = false;
        setErrorMessage(null);
        updateStatus(isReconnect ? "reconnecting" : "connecting");
        if (!isReconnect) {
          metricsRef.current.connectStartedAt = performance.now();
          metricsRef.current.firstAudioLatencyMs = 0;
          metricsRef.current.underrunCount = 0;
          metricsRef.current.bargeInCount = 0;
          metricsRef.current.reconnectCount = 0;
          reconnectAttemptsRef.current = 0;
        }

        if (wsRef.current) {
          try {
            wsRef.current.close(1000, "Replacing connection");
          } catch {}
          wsRef.current = null;
        }
        cleanupInputAudio();

        try {
          // Parallelize token fetch, mic permission (with voiceIsolation + fallback), and audio worklet initialization
          const acquireMicWithIsolation = async (): Promise<MediaStream> => {
            const baseConstraints: MediaTrackConstraints = {
              channelCount: 1,
              echoCancellation: { ideal: true },
              noiseSuppression: { ideal: true },
              autoGainControl: { ideal: true },
            };
            try {
              return await navigator.mediaDevices.getUserMedia({
                audio: {
                  ...baseConstraints,
                  voiceIsolation: { ideal: true },
                } as MediaTrackConstraints,
              });
            } catch (err) {
              const name = err instanceof Error ? err.name : "";
              if (name === "OverconstrainedError" || name === "TypeError") {
                return navigator.mediaDevices.getUserMedia({ audio: baseConstraints });
              }
              throw err;
            }
          };

          const micPromise: Promise<MediaStream | null> =
            typeof navigator !== "undefined" &&
            typeof navigator.mediaDevices?.getUserMedia === "function"
              ? acquireMicWithIsolation().catch((micErr) => {
                  if (allowMicFallbackRef.current) {
                    return null;
                  }
                  throw micErr;
                })
              : allowMicFallbackRef.current
                ? Promise.resolve(null)
                : Promise.reject(new Error("Microphone is not supported in this browser."));

          const [tokenInfo, stream] = await Promise.all([
            fetchToken(isReconnect || Boolean(overrides?.forceFreshToken)),
            micPromise,
            ensureOutputPipeline(),
          ]);

          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("ascleon:audio-exclusive", {
                detail: { source: "live-voice" },
              })
            );
          }

          // Clear cached token once consumed for WebSocket open; keep cachedTokenRef clear on reconnects
          cachedTokenRef.current = null;
          mediaStreamRef.current = stream;
          lastReportedPageRef.current = pageNumber;

          if (stream) {
            stream.getAudioTracks().forEach((track) => {
              track.onended = () => {
                if (
                  !manualDisconnectRef.current &&
                  wsRef.current?.readyState === WebSocket.OPEN &&
                  !connectingPromiseRef.current
                ) {
                  reconnectAttemptsRef.current = 0;
                  void connectInternalRef.current?.(true);
                }
              };
            });

            const inputCtx = createAudioContext(16000);
            inputAudioCtxRef.current = inputCtx;
            if (inputCtx.state === "suspended") await inputCtx.resume();
            await inputCtx.audioWorklet.addModule("/worklets/pcm-recorder.js");

            const micSource = inputCtx.createMediaStreamSource(stream);
            const recorderNode = new AudioWorkletNode(inputCtx, "pcm-recorder-processor");
            const silentGain = inputCtx.createGain();
            silentGain.gain.value = 0;

            micSource.connect(recorderNode);
            recorderNode.connect(silentGain);
            silentGain.connect(inputCtx.destination);

            recorderNodeRef.current = recorderNode;
            silentGainRef.current = silentGain;

            if (isMutedRef.current) {
              recorderNode.port.postMessage({ command: "stop" });
            }

            recorderNode.port.onmessage = (event) => {
              if (event.data?.type === "level") {
                inputLevelRef.current = event.data.rms || 0;
              } else if (event.data?.type === "audio") {
                sendRealtimeAudioChunk(event.data.buffer);
              }
            };
          } else {
            isMutedRef.current = true;
            setIsMuted(true);
          }

          startVisualizerLoop();

          const adapter = getVoiceTransportAdapter();
          const wsUrl = adapter.resolveSocketUrl({
            token: tokenInfo.token,
            model: tokenInfo.model,
            noisyPlace: tokenInfo.noisyPlace,
            wsUrl: tokenInfo.wsUrl,
            transportMode: tokenInfo.transportMode,
          });
          const ws = new WebSocket(wsUrl);
          wsRef.current = ws;

          const connected = await new Promise<boolean>((resolve, reject) => {
            let settled = false;
            const handshakeTimer = window.setTimeout(() => {
              if (!settled) {
                settled = true;
                try {
                  ws.close(4000, "Handshake timeout");
                } catch {}
                reject(new Error("Voice connection timed out. Check your internet connection and tap to retry."));
              }
            }, 12_000);

            const clearHandshakeTimer = () => window.clearTimeout(handshakeTimer);

            ws.onopen = () => {
              const setupFrame = adapter.buildSetupFrame(
                {
                  token: tokenInfo.token,
                  model: tokenInfo.model,
                  noisyPlace: tokenInfo.noisyPlace,
                  wsUrl: tokenInfo.wsUrl,
                  transportMode: tokenInfo.transportMode,
                },
                resumptionHandleRef.current
              );

              ws.send(JSON.stringify(setupFrame));
            };

            ws.onmessage = async (event: MessageEvent) => {
              try {
                let rawText = "";
                if (event.data instanceof Blob) {
                  rawText = await event.data.text();
                } else if (typeof event.data === "string") {
                  rawText = event.data;
                } else if (event.data instanceof ArrayBuffer) {
                  rawText = new TextDecoder().decode(event.data);
                } else {
                  rawText = String(event.data);
                }
                if (!rawText || !rawText.trim()) return;
                const data = JSON.parse(rawText);

                if (data.sessionResumptionUpdate?.resumable && data.sessionResumptionUpdate?.newHandle) {
                  resumptionHandleRef.current = data.sessionResumptionUpdate.newHandle;
                }

                if (data.goAway && !manualDisconnectRef.current) {
                  metricsRef.current.reconnectCount++;
                  syncMetrics();
                  void connectInternalRef.current?.(true);
                  return;
                }

                if (data.setupComplete) {
                  clearHandshakeTimer();
                  isSetupCompleteRef.current = true;
                  reconnectAttemptsRef.current = 0;
                  if (!isReconnect && metricsRef.current.connectStartedAt > 0) {
                    metricsRef.current.connectDurationMs = Math.round(
                      performance.now() - metricsRef.current.connectStartedAt
                    );
                    syncMetrics();
                  }
                  // Flush pre-connect ring buffer immediately so first words aren't clipped
                  if (preConnectAudioBufferRef.current.length > 0 && ws.readyState === WebSocket.OPEN) {
                    const buffered = preConnectAudioBufferRef.current.splice(0);
                    for (const pcmChunk of buffered) {
                      if (ws.bufferedAmount > getConstrainedNetworkLimitBytes()) break;
                      ws.send(
                        JSON.stringify({
                          realtimeInput: {
                            audio: {
                              mimeType: "audio/pcm;rate=16000",
                              data: arrayBufferToBase64(pcmChunk),
                            },
                          },
                        })
                      );
                    }
                  }
                  updateStatus("listening");
                  flushPendingMessages();
                  if (!settled) {
                    settled = true;
                    resolve(true);
                  }
                  return;
                }

                if (data.serverContent) {
                  const sc = data.serverContent;

                  if (sc.inputTranscription?.text) {
                    const chunk = sc.inputTranscription.text;
                    if (!isHallucinatedNoiseTranscript(chunk)) {
                      sawGeminiInputForTurnRef.current = true;
                      inputCaptionAccRef.current = joinStreamingTranscript(
                        inputCaptionAccRef.current,
                        chunk
                      );
                      setLiveUserCaption(inputCaptionAccRef.current);

                      // Speculative RAG prefetch after >= 4 meaningful words (skip backchannels & audio checks)
                      const accText = inputCaptionAccRef.current.trim();
                      const wordCount = accText.split(/\s+/).filter(Boolean).length;
                      if (
                        !prefetchFiredForTurnRef.current &&
                        latestBookIdRef.current &&
                        wordCount >= 4 &&
                        accText.length > 18 &&
                        !isShortBackchannel(accText) &&
                        !isAudioCheckUtterance(accText) &&
                        !isDontKnowUtterance(accText)
                      ) {
                        if (prefetchTimerRef.current !== null) {
                          window.clearTimeout(prefetchTimerRef.current);
                        }
                        const querySnapshot = accText.slice(0, 260);
                        prefetchTimerRef.current = window.setTimeout(() => {
                          prefetchTimerRef.current = null;
                          if (prefetchFiredForTurnRef.current || statusRef.current === "speaking") return;
                          prefetchFiredForTurnRef.current = true;
                          const queryTokens = new Set(
                            querySnapshot
                              .toLowerCase()
                              .split(/[^a-z0-9\u0600-\u06FF]+/)
                              .filter((w) => w.length >= 3)
                          );
                          void getVoiceTransportAdapter()
                            .invokeTool(
                              {
                                tool: "search_book_rag",
                                bookId: latestBookIdRef.current,
                                bookTitle: latestBookTitleRef.current,
                                bookTopic: latestBookTopicRef.current,
                                activePage: latestPageNumRef.current,
                                studyScope: latestStudyScopeRef.current,
                                livePageText: latestPageTextRef.current.slice(0, 12000),
                                language: latestLanguageRef.current,
                                args: { query: querySnapshot, topK: 4 },
                              },
                              AbortSignal.timeout(8_000)
                            )
                            .then(({ ok, data: ragData }) => {
                              if (!ok) return;
                              const cache = prefetchCacheRef.current;
                              const now = Date.now();
                              for (const [k, v] of cache.entries()) {
                                if (now - v.fetchedAt > 20_000) cache.delete(k);
                              }
                              cache.set(querySnapshot.toLowerCase(), {
                                queryTokens,
                                fetchedAt: now,
                                result: ragData,
                              });
                            })
                            .catch(() => {});
                        }, 400);
                      }
                    }
                  }

                  if (sc.interrupted) {
                    if (prefetchTimerRef.current !== null) {
                      window.clearTimeout(prefetchTimerRef.current);
                      prefetchTimerRef.current = null;
                    }
                    metricsRef.current.bargeInCount++;
                    syncMetrics();
                    if (playerNodeRef.current) {
                      playerNodeRef.current.port.postMessage({ command: "flush" });
                    }
                    isPlayerPlayingRef.current = false;
                    turnFinishedOnServerRef.current = false;
                    sawAudioInTurnRef.current = false;
                    outputLevelRef.current = 0;
                    commitUserCaption();
                    commitMentorCaption(true);
                    updateStatus("listening");
                    onInterruptedRef.current?.();
                    return;
                  }

                  if (sc.modelTurn?.parts) {
                    if (prefetchTimerRef.current !== null) {
                      window.clearTimeout(prefetchTimerRef.current);
                      prefetchTimerRef.current = null;
                    }
                    const incomingUser = inputCaptionAccRef.current.trim();
                    if (
                      incomingUser &&
                      pedagogyStateRef.current.pendingQuestion &&
                      isDontKnowUtterance(incomingUser) &&
                      wsRef.current?.readyState === WebSocket.OPEN
                    ) {
                      const anchor = buildTutorStateAnchor(pedagogyStateRef.current, incomingUser);
                      if (anchor) {
                        wsRef.current.send(
                          JSON.stringify({
                            clientContent: {
                              turns: [{ role: "user", parts: [{ text: anchor }] }],
                              turnComplete: false,
                            },
                          })
                        );
                      }
                    }
                    commitUserCaption();
                    turnFinishedOnServerRef.current = false;

                    for (const part of sc.modelTurn.parts) {
                      if (part.thought) {
                        metricsRef.current.thoughtPartsCount += 1;
                        syncMetrics();
                        continue;
                      }
                      if (part.inlineData?.data && playerNodeRef.current) {
                        clearTurnWatchdog();
                        sawAudioInTurnRef.current = true;
                        if (statusRef.current !== "speaking") {
                          updateStatus("speaking");
                        }
                        if (turnDispatchAtRef.current > 0) {
                          const lat = Math.round(performance.now() - turnDispatchAtRef.current);
                          turnDispatchAtRef.current = 0;
                          metricsRef.current.turnCount += 1;
                          metricsRef.current.lastFirstAudioLatencyMs = lat;
                          const prevCount = metricsRef.current.turnCount - 1;
                          metricsRef.current.avgFirstAudioLatencyMs = Math.round(
                            (metricsRef.current.avgFirstAudioLatencyMs * prevCount + lat) /
                              metricsRef.current.turnCount
                          );
                          if (metricsRef.current.firstAudioLatencyMs === 0) {
                            metricsRef.current.firstAudioLatencyMs = lat;
                          }
                          syncMetrics();
                        } else if (
                          metricsRef.current.firstAudioLatencyMs === 0 &&
                          metricsRef.current.connectStartedAt > 0
                        ) {
                          metricsRef.current.firstAudioLatencyMs = Math.round(
                            performance.now() - metricsRef.current.connectStartedAt
                          );
                          syncMetrics();
                        }
                        const audioBuffer = base64ToArrayBuffer(part.inlineData.data);
                        playerNodeRef.current.port.postMessage(
                          { type: "audio", buffer: audioBuffer },
                          [audioBuffer]
                        );
                      } else if (part.text && !part.thought && !sawOutputTranscriptionRef.current) {
                        clearTurnWatchdog();
                        outputCaptionAccRef.current = joinStreamingTranscript(
                          outputCaptionAccRef.current,
                          part.text
                        );
                        setCurrentCaption(outputCaptionAccRef.current);
                      }
                    }
                  }

                  if (sc.outputTranscription?.text) {
                    clearTurnWatchdog();
                    sawOutputTranscriptionRef.current = true;
                    outputCaptionAccRef.current = joinStreamingTranscript(
                      outputCaptionAccRef.current,
                      sc.outputTranscription.text
                    );
                    setCurrentCaption(outputCaptionAccRef.current);
                  }

                  if (sc.turnComplete) {
                    commitUserCaption();
                    turnFinishedOnServerRef.current = true;
                    if (playerNodeRef.current) {
                      playerNodeRef.current.port.postMessage({ command: "drain" });
                    }
                    if (pendingToolsInFlightRef.current > 0) {
                      // Keep alive while async tools finish
                    } else if (!sawAudioInTurnRef.current && !isPlayerPlayingRef.current) {
                      finishTurnDrain();
                    } else {
                      armDrainStallWatchdog(2600);
                    }
                  } else if (
                    sc.generationComplete &&
                    pendingToolsInFlightRef.current === 0 &&
                    sawAudioInTurnRef.current
                  ) {
                    turnFinishedOnServerRef.current = true;
                    if (playerNodeRef.current) {
                      playerNodeRef.current.port.postMessage({ command: "drain" });
                    }
                    armDrainStallWatchdog(2600);
                  }
                }

                if (data.toolCall?.functionCalls) {
                  const calls = data.toolCall.functionCalls as Array<{
                    id: string;
                    name: string;
                    args?: Record<string, unknown>;
                  }>;
                  const toolBatchStartedAt = performance.now();
                  pendingToolsInFlightRef.current += calls.length;

                  void (async () => {
                    type ToolResponseItem = {
                      id: string;
                      name: string;
                      response: { output: Record<string, unknown> };
                      scheduling?: "SILENT" | "WHEN_IDLE" | "INTERRUPT";
                    };

                    const executeOne = async (call: {
                      id: string;
                      name: string;
                      args?: Record<string, unknown>;
                    }): Promise<ToolResponseItem | null> => {
                      const callArgs = call.args || {};
                      if (call.name === "get_current_study_page") {
                        return {
                          id: call.id,
                          name: call.name,
                          response: {
                            output: {
                              bookTitle: latestBookTitleRef.current,
                              pageNumber: latestPageNumRef.current,
                              studyScope: JSON.stringify(latestStudyScopeRef.current || {}),
                              pageText: latestPageTextRef.current.slice(0, 3200),
                            },
                          },
                        };
                      }
                      if (call.name === "navigate_and_teach_visual") {
                        const rawPage = Number(callArgs.pageNumber);
                        const validPage =
                          Number.isFinite(rawPage) && rawPage >= 1 ? Math.round(rawPage) : undefined;
                        const quote =
                          typeof callArgs.quote === "string" && callArgs.quote.trim()
                            ? callArgs.quote.trim()
                            : undefined;
                        const targetPage = validPage ?? latestPageNumRef.current;
                        if (validPage) {
                          onNavigateToPageRef.current?.(validPage);
                        }
                        let highlighted = false;
                        if (quote && onHighlightQuoteRef.current) {
                          highlighted = Boolean(onHighlightQuoteRef.current(targetPage, quote));
                        }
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
                            typeof callArgs.explanation === "string"
                              ? callArgs.explanation
                              : undefined,
                        };
                        setActiveVisualTrigger(trigger);
                        onVisualTriggerRef.current?.(trigger);
                        return {
                          id: call.id,
                          name: call.name,
                          scheduling: "SILENT",
                          response: {
                            output: {
                              status: "displayed_on_screen",
                              action: trigger.action,
                              pageNumber: targetPage,
                              highlighted,
                              concept: trigger.conceptName,
                            },
                          },
                        };
                      }
                      if (call.name === "sketch_mechanism") {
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
                        const layout =
                          callArgs.layout === "compare" || callArgs.layout === "formula"
                            ? callArgs.layout
                            : "chain";
                        const sketch: LiveSketchPayload = {
                          id: `sketch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          title: String(callArgs.title || "Mechanism").trim().slice(0, 64),
                          layout,
                          steps:
                            steps.length > 0
                              ? steps
                              : [{ title: "Key Mechanism", tone: "normal" }],
                          formula:
                            typeof callArgs.formula === "string" && callArgs.formula.trim()
                              ? callArgs.formula.trim().slice(0, 180)
                              : undefined,
                          sourcePage:
                            Number.isFinite(Number(callArgs.sourcePage)) &&
                            Number(callArgs.sourcePage) >= 1
                              ? Math.round(Number(callArgs.sourcePage))
                              : latestPageNumRef.current,
                          createdAt: Date.now(),
                        };
                        setLiveSketch(sketch);
                        return {
                          id: call.id,
                          name: call.name,
                          scheduling: "SILENT",
                          response: {
                            output: { status: "sketch_displayed", title: sketch.title },
                          },
                        };
                      }
                      if (call.name === "show_clinical_challenge") {
                        const rawClues = Array.isArray(callArgs.clues) ? callArgs.clues : [];
                        const challenge: ClinicalChallengePayload = {
                          id: `case-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          title: String(callArgs.title || "Clinical Challenge").trim().slice(0, 80),
                          vignette: String(callArgs.vignette || "").trim().slice(0, 420),
                          clues: rawClues
                            .slice(0, 5)
                            .map((c) => String(c || "").trim().slice(0, 90))
                            .filter(Boolean),
                          question: String(callArgs.question || "").trim().slice(0, 260),
                          hint:
                            typeof callArgs.hint === "string" && callArgs.hint.trim()
                              ? callArgs.hint.trim().slice(0, 220)
                              : undefined,
                          answer:
                            typeof callArgs.answer === "string" && callArgs.answer.trim()
                              ? callArgs.answer.trim().slice(0, 420)
                              : undefined,
                          sourcePage:
                            Number.isFinite(Number(callArgs.sourcePage)) &&
                            Number(callArgs.sourcePage) >= 1
                              ? Math.round(Number(callArgs.sourcePage))
                              : latestPageNumRef.current,
                          createdAt: Date.now(),
                        };
                        setClinicalChallenge(challenge);
                        const nextPedagogy = advancePedagogyStateAfterChallenge(
                          pedagogyStateRef.current,
                          challenge.title,
                          challenge.question
                        );
                        pedagogyStateRef.current = nextPedagogy;
                        setPedagogyState(nextPedagogy);
                        return {
                          id: call.id,
                          name: call.name,
                          scheduling: "SILENT",
                          response: {
                            output: { status: "challenge_displayed", title: challenge.title },
                          },
                        };
                      }
                      if (call.name === "inspect_page_visual") {
                        setActiveToolStatus(
                          getToolStatusLabel(call.name, latestLanguageRef.current, callArgs)
                        );
                        try {
                          const rawTarget = Number(callArgs.pageNumber);
                          const targetPage =
                            Number.isFinite(rawTarget) && rawTarget >= 1
                              ? Math.round(rawTarget)
                              : undefined;
                          const captured = await onCapturePageVisualRef.current?.(targetPage);
                          const img = snippedDiagramUrlRef.current || captured || null;
                          if (img && sendVisualSnapshot(img)) {
                            return {
                              id: call.id,
                              name: call.name,
                              response: {
                                output: {
                                  status: "visual_sent",
                                  pageNumber: targetPage ?? latestPageNumRef.current,
                                  note: "The live image of the requested page/diagram has been attached. Inspect every visual detail and teach it clearly.",
                                },
                              },
                            };
                          }
                          return {
                            id: call.id,
                            name: call.name,
                            response: {
                              output: {
                                status: "no_visual_available",
                                pageNumber: targetPage ?? latestPageNumRef.current,
                              },
                            },
                          };
                        } finally {
                          setActiveToolStatus(null);
                        }
                      }
                      if (
                        call.name === "search_book_rag" ||
                        call.name === "read_full_topic" ||
                        call.name === "fetch_higher_authority_layer" ||
                        call.name === "consult_deep_mentor"
                      ) {
                        setActiveToolStatus(
                          getToolStatusLabel(call.name, latestLanguageRef.current, callArgs)
                        );
                        try {
                          if (call.name === "search_book_rag") {
                            const reqQuery = String(callArgs.query || "").trim().toLowerCase();
                            const reqTokens = new Set(
                              reqQuery
                                .split(/[^a-z0-9\u0600-\u06FF]+/)
                                .filter((w) => w.length >= 3)
                            );
                            const now = Date.now();
                            let bestHit: Record<string, unknown> | null = null;
                            let bestScore = 0;
                            if (reqTokens.size > 0) {
                              for (const [k, entry] of prefetchCacheRef.current.entries()) {
                                if (now - entry.fetchedAt > 20_000) {
                                  prefetchCacheRef.current.delete(k);
                                  continue;
                                }
                                let overlap = 0;
                                reqTokens.forEach((tok) => {
                                  if (entry.queryTokens.has(tok)) overlap++;
                                });
                                const union = reqTokens.size + entry.queryTokens.size - overlap;
                                const jaccard = union > 0 ? overlap / union : 0;
                                if (jaccard >= 0.55 && jaccard > bestScore) {
                                  bestScore = jaccard;
                                  bestHit = entry.result;
                                }
                              }
                            }
                            if (bestHit) {
                              return {
                                id: call.id,
                                name: call.name,
                                response: { output: bestHit },
                              };
                            }
                          }

                          const { ok: toolOk, status: toolStatus, data: toolJson } =
                            await getVoiceTransportAdapter().invokeTool(
                              {
                                tool: call.name,
                                bookId: latestBookIdRef.current,
                                bookTitle: latestBookTitleRef.current,
                                bookTopic: latestBookTopicRef.current,
                                activePage: latestPageNumRef.current,
                                studyScope: latestStudyScopeRef.current,
                                livePageText: latestPageTextRef.current.slice(0, 8000),
                                language: latestLanguageRef.current,
                                args: callArgs,
                              },
                              AbortSignal.timeout(VOICE_TIMING_CONFIG.toolClientTimeoutMs)
                            );
                          return {
                            id: call.id,
                            name: call.name,
                            response: {
                              output: toolOk
                                ? toolJson
                                : {
                                    error:
                                      (typeof toolJson.error === "string" && toolJson.error) ||
                                      `Tool failed (${toolStatus})`,
                                  },
                            },
                          };
                        } catch (toolErr) {
                          return {
                            id: call.id,
                            name: call.name,
                            response: {
                              output: {
                                error:
                                  toolErr instanceof Error
                                    ? toolErr.message
                                    : "Failed to retrieve study tool data.",
                              },
                            },
                          };
                        } finally {
                          setActiveToolStatus(null);
                        }
                      }
                      if (onCustomToolCallRef.current) {
                        try {
                          const customOutput = await onCustomToolCallRef.current({
                            id: call.id,
                            name: call.name,
                            args: callArgs,
                          });
                          if (customOutput) {
                            if (
                              "__scheduling" in customOutput &&
                              typeof customOutput.__scheduling === "string" &&
                              "output" in customOutput &&
                              customOutput.output &&
                              typeof customOutput.output === "object"
                            ) {
                              const rawSched = customOutput.__scheduling;
                              const resolvedSched: "SILENT" | "WHEN_IDLE" | "INTERRUPT" =
                                rawSched === "AUTO_SPEAK_IF_SILENT"
                                  ? sawAudioInTurnRef.current
                                    ? "SILENT"
                                    : "WHEN_IDLE"
                                  : (rawSched as "SILENT" | "WHEN_IDLE" | "INTERRUPT");
                              return {
                                id: call.id,
                                name: call.name,
                                response: {
                                  output: customOutput.output as Record<string, unknown>,
                                },
                                scheduling: resolvedSched,
                              };
                            }
                            return {
                              id: call.id,
                              name: call.name,
                              response: { output: customOutput },
                            };
                          }
                        } catch (customErr) {
                          return {
                            id: call.id,
                            name: call.name,
                            response: {
                              output: {
                                error:
                                  customErr instanceof Error
                                    ? customErr.message
                                    : "Tool execution error.",
                              },
                            },
                          };
                        }
                      }
                      return null;
                    };

                    try {
                      const settled = await Promise.all(calls.map((c) => executeOne(c)));
                      const responses = settled.filter((r): r is ToolResponseItem => r !== null);
                      metricsRef.current.lastToolMs = Math.round(
                        performance.now() - toolBatchStartedAt
                      );
                      syncMetrics();
                      if (responses.length > 0 && ws.readyState === WebSocket.OPEN) {
                        ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
                      }
                    } finally {
                      pendingToolsInFlightRef.current = Math.max(
                        0,
                        pendingToolsInFlightRef.current - calls.length
                      );
                    }
                  })();
                }
              } catch (err) {
                console.error("[useLiveVoice] Frame parse error:", err);
              }
            };

            ws.onerror = (err) => {
              clearHandshakeTimer();
              console.error("[useLiveVoice] WebSocket error:", err);
              if (!settled) {
                settled = true;
                reject(new Error("Voice connection error."));
              }
            };

            ws.onclose = (closeEvent) => {
              clearHandshakeTimer();
              cleanupInputAudio();
              const isNormalClose =
                manualDisconnectRef.current ||
                closeEvent.code === 1000 ||
                closeEvent.code === 1005;

              const retryDelays = [400, 1200, 2500];
              const hadResumptionHandle = Boolean(resumptionHandleRef.current);
              const isRecoverableConstraintClose =
                closeEvent.code !== 1008 || hadResumptionHandle;
              if (
                !isNormalClose &&
                isRecoverableConstraintClose &&
                reconnectAttemptsRef.current < retryDelays.length
              ) {
                if (closeEvent.code === 1008 || closeEvent.code === 1007) {
                  resumptionHandleRef.current = null;
                  cachedTokenRef.current = null;
                }
                const attemptIdx = reconnectAttemptsRef.current;
                reconnectAttemptsRef.current += 1;
                metricsRef.current.reconnectCount += 1;
                syncMetrics();
                updateStatus("reconnecting");
                if (!settled) {
                  settled = true;
                  resolve(false);
                }
                setTimeout(() => {
                  if (!manualDisconnectRef.current) {
                    void connectInternalRef.current?.(true);
                  }
                }, retryDelays[attemptIdx]);
                return;
              }

              if (!isNormalClose) {
                setErrorMessage(
                  closeEvent.reason
                    ? `Voice session closed (${closeEvent.code}): ${closeEvent.reason}`
                    : `Voice connection closed (${closeEvent.code}). Tap to reconnect.`
                );
                updateStatus("error");
                stopVisualizerLoop();
              } else if (!manualDisconnectRef.current) {
                updateStatus("idle");
                stopVisualizerLoop();
              }

              if (!settled) {
                settled = true;
                resolve(false);
              }
            };
          });

          return connected;
        } catch (err: unknown) {
          console.error("[useLiveVoice] Connection failure:", err);
          setErrorMessage(
            err instanceof Error ? err.message : "Could not start live voice session."
          );
          updateStatus("error");
          cleanupAllAudio();
          return false;
        } finally {
          connectingPromiseRef.current = null;
        }
      })();

      connectingPromiseRef.current = promise;
      return promise;
    },
    [
      cleanupInputAudio,
      cleanupAllAudio,
      fetchToken,
      ensureOutputPipeline,
      pageNumber,
      voiceName,
      sendRealtimeAudioChunk,
      startVisualizerLoop,
      stopVisualizerLoop,
      flushPendingMessages,
      commitUserCaption,
      commitMentorCaption,
      sendVisualSnapshot,
      updateStatus,
      syncMetrics,
      finishTurnDrain,
      armDrainStallWatchdog,
      setErrorMessage,
    ]
  );

  useEffect(() => {
    connectInternalRef.current = (isReconnect: boolean) => connectInternal(isReconnect);
  }, [connectInternal]);

  const connect = useCallback(
    (overrides?: {
      customTokenEndpoint?: string;
      customTokenBody?: Record<string, unknown>;
      forceFreshToken?: boolean;
      voiceNameOverride?: string;
    }) => connectInternal(false, overrides),
    [connectInternal]
  );

  // If noisyPlace changes mid-session, reconnect seamlessly with sessionResumption
  useEffect(() => {
    const prev = noisyPlaceRef.current;
    noisyPlaceRef.current = noisyPlace;
    if (prev !== noisyPlace) {
      cachedTokenRef.current = null;
      if (
        wsRef.current?.readyState === WebSocket.OPEN &&
        statusRef.current !== "idle" &&
        statusRef.current !== "connecting"
      ) {
        connectInternal(true);
      }
    }
  }, [noisyPlace, connectInternal]);

  // Hold-to-talk controls when noisyPlace is enabled (with 250ms release tail so short words aren't chopped)
  const startHoldToTalk = useCallback(() => {
    if (!noisyPlaceRef.current) return;
    if (pttTailTimerRef.current !== null) {
      window.clearTimeout(pttTailTimerRef.current);
      pttTailTimerRef.current = null;
      isHoldToTalkActiveRef.current = true;
      setIsHoldToTalkActive(true);
      return;
    }
    if (isHoldToTalkActiveRef.current) return;
    isHoldToTalkActiveRef.current = true;
    setIsHoldToTalkActive(true);
    clearTurnWatchdog();
    if (isMutedRef.current) {
      setIsMuted(false);
    }
    if (playerNodeRef.current && statusRef.current === "speaking") {
      playerNodeRef.current.port.postMessage({ command: "flush" });
    }
    if (wsRef.current?.readyState === WebSocket.OPEN && isSetupCompleteRef.current) {
      wsRef.current.send(JSON.stringify({ realtimeInput: { activityStart: {} } }));
    }
  }, [clearTurnWatchdog]);

  const stopHoldToTalk = useCallback(() => {
    if (!isHoldToTalkActiveRef.current && pttTailTimerRef.current === null) return;
    if (pttTailTimerRef.current !== null) {
      window.clearTimeout(pttTailTimerRef.current);
    }
    // Keep mic flowing briefly so trailing syllables ("معاك") reach Gemini before activityEnd
    pttTailTimerRef.current = window.setTimeout(() => {
      pttTailTimerRef.current = null;
      isHoldToTalkActiveRef.current = false;
      setIsHoldToTalkActive(false);
      if (wsRef.current?.readyState === WebSocket.OPEN && isSetupCompleteRef.current) {
        turnDispatchAtRef.current = performance.now();
        wsRef.current.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
        if (statusRef.current === "listening") {
          updateStatus("thinking");
        }
        armTurnWatchdog();
      }
    }, VOICE_TIMING_CONFIG.pttReleaseTailMs);
  }, [armTurnWatchdog, updateStatus]);

  const sendTextMessage = useCallback(
    (text: string) => {
      const cleanText = text.trim();
      if (!cleanText) return;
      setMessages((prev) => [
        ...prev,
        {
          id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "user",
          text: cleanText,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      if (statusRef.current === "speaking" && playerNodeRef.current) {
        playerNodeRef.current.port.postMessage({ command: "flush" });
        isPlayerPlayingRef.current = false;
        turnFinishedOnServerRef.current = false;
      }
      if (wsRef.current?.readyState === WebSocket.OPEN && isSetupCompleteRef.current) {
        const anchor = buildTutorStateAnchor(pedagogyStateRef.current, cleanText);
        const fullText = anchor && isDontKnowUtterance(cleanText) ? `${anchor}\n\n${cleanText}` : cleanText;
        turnDispatchAtRef.current = performance.now();
        updateStatus("thinking");
        armTurnWatchdog();
        wsRef.current.send(
          JSON.stringify({
            clientContent: {
              turns: [{ role: "user", parts: [{ text: fullText }] }],
              turnComplete: true,
            },
          })
        );
      } else {
        pendingTextQueueRef.current.push(cleanText);
      }
    },
    [armTurnWatchdog, updateStatus]
  );

  const updatePageContext = useCallback((newPageText: string, newPageNumber: number) => {
    const cleanText = (newPageText || "").trim();
    latestPageTextRef.current = cleanText;
    latestPageNumRef.current = newPageNumber;

    if (newPageNumber === lastReportedPageRef.current) return;
    lastReportedPageRef.current = newPageNumber;

    if (pageSyncTimerRef.current !== null) {
      window.clearTimeout(pageSyncTimerRef.current);
      pageSyncTimerRef.current = null;
    }

    if (wsRef.current?.readyState === WebSocket.OPEN && isSetupCompleteRef.current) {
      pageSyncTimerRef.current = window.setTimeout(() => {
        pageSyncTimerRef.current = null;
        if (wsRef.current?.readyState === WebSocket.OPEN && isSetupCompleteRef.current) {
          const preview = cleanText.slice(0, 1800);
          wsRef.current.send(
            JSON.stringify({
              clientContent: {
                turns: [
                  {
                    role: "user",
                    parts: [
                      {
                        text: `[SILENT CONTEXT UPDATE — Student navigated to Page ${newPageNumber} of "${latestBookTitleRef.current}"]\n${preview || "(Page image/no extracted text)"}`,
                      },
                    ],
                  },
                ],
                turnComplete: false,
              },
            })
          );
        }
      }, 600);
    }
  }, []);

  useEffect(() => {
    const langChanged = prevLanguageRef.current !== language;
    const voiceChanged = prevVoiceNameRef.current !== voiceName;
    const modeChanged = prevTeachingModeRef.current !== teachingMode;
    const depthChanged = prevAnswerDepthRef.current !== answerDepth;
    prevLanguageRef.current = language;
    prevVoiceNameRef.current = voiceName;
    prevTeachingModeRef.current = teachingMode;
    prevAnswerDepthRef.current = answerDepth;
    if (!langChanged && !voiceChanged && !modeChanged && !depthChanged) return;

    cachedTokenRef.current = null;
    if (
      wsRef.current?.readyState === WebSocket.OPEN &&
      statusRef.current !== "idle" &&
      statusRef.current !== "connecting"
    ) {
      connectInternal(true);
    }
  }, [language, voiceName, teachingMode, answerDepth, connectInternal]);

  // Optional browser Web Speech interim preview for instant "Hearing you…" words before Gemini sends inputTranscription
  useEffect(() => {
    if (typeof window === "undefined") return;
    const shouldRun =
      status === "listening" &&
      !isMuted &&
      (!noisyPlace || isHoldToTalkActive) &&
      !activeToolStatus;

    if (!shouldRun) {
      stopSpeechPreview();
      return;
    }

    const SpeechCtor =
      (window as Window & {
        SpeechRecognition?: new () => {
          continuous: boolean;
          interimResults: boolean;
          lang: string;
          onresult: ((ev: { results: ArrayLike<{ 0?: { transcript?: string } }> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
          abort: () => void;
        };
        webkitSpeechRecognition?: new () => {
          continuous: boolean;
          interimResults: boolean;
          lang: string;
          onresult: ((ev: { results: ArrayLike<{ 0?: { transcript?: string } }> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
          abort: () => void;
        };
      }).SpeechRecognition ||
      (window as Window & {
        webkitSpeechRecognition?: new () => {
          continuous: boolean;
          interimResults: boolean;
          lang: string;
          onresult: ((ev: { results: ArrayLike<{ 0?: { transcript?: string } }> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
          abort: () => void;
        };
      }).webkitSpeechRecognition;

    if (!SpeechCtor) return;

    let stopped = false;
    try {
      const rec = new SpeechCtor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = language === "ar" ? "ar-EG" : "en-US";
      rec.onresult = (ev) => {
        if (stopped || sawGeminiInputForTurnRef.current) return;
        const parts: string[] = [];
        for (let i = 0; i < ev.results.length; i++) {
          const t = ev.results[i]?.[0]?.transcript?.trim();
          if (t) parts.push(t);
        }
        const preview = parts.join(" ").trim();
        if (preview && !isHallucinatedNoiseTranscript(preview)) {
          setLiveUserCaption(preview);
        }
      };
      rec.onerror = () => {};
      rec.onend = () => {};
      speechRecRef.current = rec;
      rec.start();
    } catch {
      speechRecRef.current = null;
    }

    return () => {
      stopped = true;
      stopSpeechPreview();
    };
  }, [status, isMuted, noisyPlace, isHoldToTalkActive, activeToolStatus, language, stopSpeechPreview]);

  // Auto-push newly snipped diagram to active live voice session
  useEffect(() => {
    if (!snippedDiagramUrl) {
      lastSentSnipRef.current = null;
      return;
    }
    if (
      snippedDiagramUrl !== lastSentSnipRef.current &&
      wsRef.current?.readyState === WebSocket.OPEN &&
      isSetupCompleteRef.current
    ) {
      if (
        sendVisualSnapshot(
          snippedDiagramUrl,
          `[The student just snipped this diagram/figure from Page ${latestPageNumRef.current} for you to inspect and explain when they ask.]`
        )
      ) {
        lastSentSnipRef.current = snippedDiagramUrl;
      }
    }
  }, [snippedDiagramUrl, sendVisualSnapshot]);

  const reconnectSession = useCallback(() => {
    reconnectAttemptsRef.current = 0;
    cachedTokenRef.current = null;
    return connectInternal(true);
  }, [connectInternal]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleExclusive = (e: Event) => {
      const detail = (e as CustomEvent<{ source?: string }>).detail;
      if (detail?.source === "living-board" && statusRef.current !== "idle") {
        setIsMuted(true);
      }
    };
    window.addEventListener("ascleon:audio-exclusive", handleExclusive);
    return () => window.removeEventListener("ascleon:audio-exclusive", handleExclusive);
  }, []);

  const resetSession = useCallback(() => {
    if (drainWatchdogRef.current !== null) {
      window.clearTimeout(drainWatchdogRef.current);
      drainWatchdogRef.current = null;
    }
    if (pageSyncTimerRef.current !== null) {
      window.clearTimeout(pageSyncTimerRef.current);
      pageSyncTimerRef.current = null;
    }
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
    prefetchCacheRef.current.clear();
    prefetchFiredForTurnRef.current = false;
    preConnectAudioBufferRef.current = [];
    disconnect();
    endpointOverrideRef.current = null;
    bodyOverrideRef.current = null;
    resumptionHandleRef.current = null;
    cachedTokenRef.current = null;
    inputCaptionAccRef.current = "";
    pedagogyStateRef.current = createInitialPedagogyState();
    setPedagogyState(createInitialPedagogyState());
    setLiveSketch(null);
    setClinicalChallenge(null);
    setMessages([]);
    setCurrentCaption("");
    setLiveUserCaption("");
    setIsAudioPlaybackBlocked(false);
    setErrorMessage(null);
    setActiveToolStatus(null);
  }, [disconnect, setErrorMessage]);

  // Mobile backgrounding & network recovery listeners
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        if (inputAudioCtxRef.current?.state === "suspended") {
          inputAudioCtxRef.current.resume().catch(() => {});
        }
        if (outputAudioCtxRef.current?.state === "suspended") {
          outputAudioCtxRef.current.resume().catch(() => {});
        }
      }
    };
    const handleOnline = () => {
      if (
        !manualDisconnectRef.current &&
        statusRef.current === "error" &&
        resumptionHandleRef.current
      ) {
        reconnectAttemptsRef.current = 0;
        connectInternal(true);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("online", handleOnline);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("online", handleOnline);
    };
  }, [connectInternal]);

  useEffect(() => {
    return () => {
      manualDisconnectRef.current = true;
      if (wsRef.current) {
        try {
          wsRef.current.close(1000, "Component unmounted");
        } catch {}
        wsRef.current = null;
      }
      cleanupAllAudio();
    };
  }, [cleanupAllAudio]);

  const getAudioLevels = useCallback(() => {
    // Strictly derived from professor output audio (never student mic inputLevelRef)
    const outRms = outputLevelRef.current;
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
    const analyser = outputAnalyserRef.current;
    const buf = outputFftDataRef.current;
    if (analyser && buf && buf.length >= 64) {
      analyser.getByteFrequencyData(buf);
      const bandAvg = (start: number, end: number) => {
        let sum = 0;
        const clampedEnd = Math.min(buf.length, end);
        const count = Math.max(1, clampedEnd - start);
        for (let i = start; i < clampedEnd; i++) sum += buf[i];
        return Math.min(1, sum / count / 135);
      };
      // 24kHz / 256 FFT ≈ 187.5 Hz per bin: F1 (~187-940Hz), F2 (~940-2600Hz), Sibilants (~3.5-8kHz)
      const f1Low = bandAvg(1, 6);
      const f2Mid = bandAvg(6, 15);
      const sibilantHigh = bandAvg(19, 44);
      const mouthOpen = Math.max(0, Math.min(1, Math.max(outRms * 1.9, f1Low * 0.85 + f2Mid * 0.35)));
      return {
        inputRms: inputLevelRef.current,
        outputRms: outRms,
        mouthOpen,
        f1Low,
        f2Mid,
        sibilantHigh,
      };
    }
    const mouthOpen = Math.max(0, Math.min(1, outRms * 1.9));
    return {
      inputRms: inputLevelRef.current,
      outputRms: outRms,
      mouthOpen,
      f1Low: mouthOpen,
      f2Mid: Math.max(0, Math.min(1, outRms * 1.5)),
      sibilantHigh: 0,
    };
  }, []);

  const flushOutputAudio = useCallback(() => {
    if (playerNodeRef.current) {
      playerNodeRef.current.port.postMessage({ command: "flush" });
    }
    isPlayerPlayingRef.current = false;
    turnFinishedOnServerRef.current = false;
    outputLevelRef.current = 0;
  }, []);

  const sendSilentContextUpdate = useCallback((text: string): boolean => {
    const clean = text.trim();
    if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || !isSetupCompleteRef.current) {
      return false;
    }
    wsRef.current.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text: clean }] }],
          turnComplete: false,
        },
      })
    );
    return true;
  }, []);

  const sendDirectorCue = useCallback((text: string): boolean => {
    const clean = text.trim();
    if (!clean) return false;
    if (wsRef.current?.readyState === WebSocket.OPEN && isSetupCompleteRef.current) {
      wsRef.current.send(
        JSON.stringify({
          clientContent: {
            turns: [{ role: "user", parts: [{ text: clean }] }],
            turnComplete: true,
          },
        })
      );
      return true;
    }
    pendingTextQueueRef.current.push(clean);
    return false;
  }, []);

  const sendCoachingCue = useCallback(
    (cue: string): boolean => {
      const clean = cue.trim();
      if (!clean) return false;
      if (statusRef.current === "speaking" && playerNodeRef.current) {
        playerNodeRef.current.port.postMessage({ command: "flush" });
        isPlayerPlayingRef.current = false;
        turnFinishedOnServerRef.current = false;
      }
      if (wsRef.current?.readyState === WebSocket.OPEN && isSetupCompleteRef.current) {
        turnDispatchAtRef.current = performance.now();
        updateStatus("thinking");
        armTurnWatchdog();
        wsRef.current.send(
          JSON.stringify({
            clientContent: {
              turns: [{ role: "user", parts: [{ text: clean }] }],
              turnComplete: true,
            },
          })
        );
        return true;
      }
      pendingTextQueueRef.current.push(clean);
      return false;
    },
    [armTurnWatchdog, updateStatus]
  );

  const getLastError = useCallback(() => lastErrorRef.current, []);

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
    prefetchToken,
    primeOutputAudio,
    getLastError,
    bindVisualizerElement,
    bindWaveformCanvas,
    sendTextMessage,
    sendCoachingCue,
    sendDirectorCue,
    sendSilentContextUpdate,
    getAudioLevels,
    flushOutputAudio,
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
    pedagogyState,
    sendVisualSnapshot,
    clearVisualTrigger: () => setActiveVisualTrigger(null),
  };
}
