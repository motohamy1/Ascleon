"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  StudyLanguage,
  isHallucinatedNoiseTranscript,
  joinStreamingTranscript,
} from "@/lib/language";
import { DEFAULT_LIVE_VOICE, LIVE_VOICE_MODEL } from "@/lib/voice-config";
import {
  CompactTopicEntry,
  VOICE_LIVE_TOOL_DECLARATIONS,
  VOICE_VAD_CONFIG,
  VoiceStudyScopeInput,
  VoiceTeachingMode,
} from "@/lib/voice/mentor-engine";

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
  voiceName?: string;
  noisyPlace?: boolean;
  isMuted?: boolean;
  isOutputMuted?: boolean;
  snippedDiagramUrl?: string | null;
  onCapturePageVisual?: () => string | null;
  onNavigateToPage?: (page: number) => void;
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
        __scheduling: "SILENT" | "WHEN_IDLE" | "INTERRUPT";
        output: Record<string, unknown>;
      }
    | null
  >;
  allowMicFallback?: boolean;
  onTurnDrain?: () => void;
  lecturerEvents?: {
    onPlayback: () => void;
    onSpeech: () => void;
    onReconnect: (sentQueuedText: boolean) => void;
    onExclusive: () => void;
  };
  onUserSpeechTurn?: (text: string) => void;
}

export type LiveVoiceStatus =
  | "idle"
  | "connecting"
  | "listening"
  | "speaking"
  | "reconnecting"
  | "error";

interface CachedToken {
  key: string;
  token: string;
  model: string;
  systemInstruction: string;
  noisyPlace: boolean;
  toolDeclarations: ReadonlyArray<Record<string, unknown>>;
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

const micConstraints: MediaStreamConstraints = {
  audio: {
    channelCount: 1,
    echoCancellation: { ideal: true },
    noiseSuppression: { ideal: true },
    autoGainControl: { ideal: true },
  },
};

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
  voiceName = DEFAULT_LIVE_VOICE,
  noisyPlace = false,
  isMuted: controlledMuted,
  isOutputMuted = false,
  snippedDiagramUrl = null,
  onCapturePageVisual,
  onNavigateToPage,
  onVisualTrigger,
  customTokenEndpoint,
  customTokenBody,
  extraToolDeclarations,
  onCustomToolCall,
  allowMicFallback = false,
  onTurnDrain,
  lecturerEvents,
  onUserSpeechTurn,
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
  const [errorMessage, setErrorMessageState] = useState<string | null>(null);
  const [activeVisualTrigger, setActiveVisualTrigger] = useState<VisualTriggerEvent | null>(null);
  const [activeToolStatus, setActiveToolStatus] = useState<string | null>(null);

  const lecturerRef = useRef(lecturerEvents);
  const heardPlaybackRef = useRef(false);
  useEffect(() => { lecturerRef.current = lecturerEvents; }, [lecturerEvents]);
  const attemptRef = useRef(0);
  const pipelineRef = useRef<Promise<void> | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderNodeRef = useRef<AudioWorkletNode | null>(null);
  const playerNodeRef = useRef<AudioWorkletNode | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);

  const statusRef = useRef<LiveVoiceStatus>("idle");
  const lastErrorRef = useRef<string | null>(null);
  const endpointOverrideRef = useRef<string | null>(null);
  const bodyOverrideRef = useRef<Record<string, unknown> | null>(null);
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
  const sawOutputTranscriptionRef = useRef(false);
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
  const snippedDiagramUrlRef = useRef<string | null>(snippedDiagramUrl);
  const onCapturePageVisualRef = useRef<(() => string | null) | undefined>(onCapturePageVisual);
  const onNavigateToPageRef = useRef<((page: number) => void) | undefined>(onNavigateToPage);
  const onVisualTriggerRef = useRef<((event: VisualTriggerEvent) => void) | undefined>(onVisualTrigger);
  const onCustomToolCallRef = useRef(onCustomToolCall);
  const allowMicFallbackRef = useRef(allowMicFallback);
  const onTurnDrainRef = useRef(onTurnDrain);
  const onUserSpeechTurnRef = useRef(onUserSpeechTurn);
  const latestPageTextRef = useRef<string>(selectedText || pageText || "");
  const latestPageNumRef = useRef<number>(pageNumber);
  const latestBookTitleRef = useRef<string>(bookTitle);
  const connectInternalRef = useRef<((isReconnect: boolean) => Promise<boolean>) | null>(null);
  const prevLanguageRef = useRef<StudyLanguage>(language);
  const prevVoiceNameRef = useRef<string>(voiceName);
  const prevTeachingModeRef = useRef<VoiceTeachingMode>(teachingMode);

  useEffect(() => {
    latestBookIdRef.current = bookId;
    latestBookTopicRef.current = bookTopic;
    latestStudyScopeRef.current = studyScope;
    latestTopicMapRef.current = topicMap;
    latestLanguageRef.current = language;
    latestTeachingModeRef.current = teachingMode;
    snippedDiagramUrlRef.current = snippedDiagramUrl;
    onCapturePageVisualRef.current = onCapturePageVisual;
    onNavigateToPageRef.current = onNavigateToPage;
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
    snippedDiagramUrl,
    onCapturePageVisual,
    onNavigateToPage,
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
  }, [onCustomToolCall, allowMicFallback, onTurnDrain, onUserSpeechTurn]);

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
      outputGainRef.current.gain.value = isOutputMuted ? 0 : 1;
    }
  }, [isOutputMuted]);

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


  // rAF loop driving orb CSS variables without React re-renders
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
  }, []);

  const bindVisualizerElement = useCallback((el: HTMLElement | null) => {
    visualizerElRef.current = el;
  }, []);

  const requestingMicRef = useRef(false);
  const releaseMicrophone = useCallback(() => {
    requestingMicRef.current = false;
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
  }, []);

  const cleanupInputAudio = useCallback(() => {
    releaseMicrophone();
    outputLevelRef.current = 0;
    isSetupCompleteRef.current = false;
  }, [releaseMicrophone]);

  const cleanupAllAudio = useCallback(() => {
    pipelineRef.current = null;
    cleanupInputAudio();
    if (playerNodeRef.current) {
      try {
        playerNodeRef.current.port.postMessage({ command: "flush" });
        playerNodeRef.current.disconnect();
      } catch {}
      playerNodeRef.current = null;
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
  }, [cleanupInputAudio, stopVisualizerLoop]);

  const commitUserCaption = useCallback(() => {
    const text = inputCaptionAccRef.current.trim();
    inputCaptionAccRef.current = "";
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
    isPlayerPlayingRef.current = false;
    turnFinishedOnServerRef.current = false;
    sawAudioInTurnRef.current = false;
    commitMentorCaption(false);
    if (statusRef.current === "speaking") {
      updateStatus("listening");
    }
    if (!lecturerRef.current || heardPlaybackRef.current) onTurnDrainRef.current?.();
    heardPlaybackRef.current = false;
  }, [commitMentorCaption, updateStatus]);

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
      const effectiveCacheKey = `${effectiveEndpoint}|${bookId}|${bookTitle}|${pageNumber}|${language}|${teachingMode}|${voiceName}|${noisyPlace}|${(selectedText || "").slice(0, 80)}|${JSON.stringify(effectiveCustomBody)}`;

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

      const tokenRes = await fetch(effectiveEndpoint, {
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
          voiceName,
          noisyPlace,
          resumptionHandle: resumptionHandleRef.current,
          ...effectiveCustomBody,
        }),
      });

      if (!tokenRes.ok) {
        const errJson = await tokenRes.json().catch(() => ({}));
        throw new Error(errJson.error || `Server returned ${tokenRes.status}`);
      }

      const data = await tokenRes.json();
      if (!data.token) {
        throw new Error("No ephemeral token returned from server.");
      }

      const fallbackDeclarations: ReadonlyArray<Record<string, unknown>> = [
        ...(VOICE_LIVE_TOOL_DECLARATIONS as ReadonlyArray<Record<string, unknown>>),
        ...(extraToolDeclarations || []),
      ];

      const fresh: CachedToken = {
        key: effectiveCacheKey,
        token: data.token,
        model: data.model || `models/${LIVE_VOICE_MODEL}`,
        systemInstruction: data.systemInstruction || "",
        noisyPlace: Boolean(data.noisyPlace),
        toolDeclarations: Array.isArray(data.toolDeclarations)
          ? data.toolDeclarations
          : fallbackDeclarations,
        fetchedAt: Date.now(),
      };
      cachedTokenRef.current = fresh;
      return fresh;
    },
    [
      customTokenEndpoint,
      customTokenBody,
      extraToolDeclarations,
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
    if (
      isMutedRef.current ||
      !isSetupCompleteRef.current ||
      !wsRef.current ||
      wsRef.current.readyState !== WebSocket.OPEN
    ) {
      return;
    }
    if (noisyPlaceRef.current && !isHoldToTalkActiveRef.current) {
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

  const attachMicrophone = useCallback(async (stream: MediaStream, current: () => boolean) => {
    stream.getAudioTracks().forEach((track) => {
      track.onended = () => {
        if (!current()) return;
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

    if (!current()) return false;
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
    return true;
  }, [sendRealtimeAudioChunk]);

  const toggleMute = useCallback(async () => {
    if (!allowMicFallbackRef.current || !isMutedRef.current || recorderNodeRef.current) {
      setIsMuted((prev) => !prev);
      return;
    }
    // A timed-out startup prompt must never activate capture on its own.
    const socket = wsRef.current;
    if (!isSetupCompleteRef.current || !socket || socket.readyState !== WebSocket.OPEN ||
        !navigator.mediaDevices?.getUserMedia || requestingMicRef.current) return;
    const attempt = attemptRef.current;
    const current = () => attemptRef.current === attempt && wsRef.current === socket &&
      socket.readyState === WebSocket.OPEN && isSetupCompleteRef.current;
    requestingMicRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia(micConstraints);
      if (!current()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      mediaStreamRef.current = stream;
      if (await attachMicrophone(stream, current) && current()) setIsMuted(false);
    } catch {
      // Stay muted on denial or recorder failure; keep the live output and setup.
      if (current()) releaseMicrophone();
    } finally {
      if (attemptRef.current === attempt) requestingMicRef.current = false;
    }
  }, [attachMicrophone, releaseMicrophone]);

  const buildOutputPipeline = useCallback(async () => {
    if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === "closed") {
      const outputCtx = createAudioContext(24000);
      outputAudioCtxRef.current = outputCtx;
      if (outputCtx.state === "suspended") {
        await outputCtx.resume();
      }
      await outputCtx.audioWorklet.addModule("/worklets/pcm-player.js");
      if (outputAudioCtxRef.current !== outputCtx) return;
      const playerNode = new AudioWorkletNode(outputCtx, "pcm-player-processor");
      const outputGain = outputCtx.createGain();
      outputGain.gain.value = isOutputMuted ? 0 : 1;
      playerNode.connect(outputGain);
      outputGain.connect(outputCtx.destination);
      playerNodeRef.current = playerNode;
      outputGainRef.current = outputGain;

      playerNode.port.onmessage = (event) => {
        if (playerNodeRef.current !== playerNode) return;
        if (event.data?.type === "level") {
          outputLevelRef.current = event.data.rms || 0;
          if (lecturerRef.current && outputLevelRef.current > 0.0001 && isPlayerPlayingRef.current) {
            reconnectAttemptsRef.current = 0;
            heardPlaybackRef.current = true;
            lecturerRef.current.onPlayback();
          }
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
      await outputAudioCtxRef.current.resume();
    }
  }, [armDrainStallWatchdog, finishTurnDrain, isOutputMuted, syncMetrics]);

  // Priming and connect may overlap while the worklet module is loading.
  const ensureOutputPipeline = useCallback(() => {
    if (pipelineRef.current) return pipelineRef.current;
    const pending = buildOutputPipeline().finally(() => {
      if (pipelineRef.current === pending) pipelineRef.current = null;
    });
    pipelineRef.current = pending;
    return pending;
  }, [buildOutputPipeline]);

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
    attemptRef.current++;
    connectingPromiseRef.current = null;
    pendingTextQueueRef.current = [];
    manualDisconnectRef.current = true;
    isHoldToTalkActiveRef.current = false;
    setIsHoldToTalkActive(false);
    setActiveToolStatus(null);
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
    updateStatus("idle");
  }, [cleanupAllAudio, commitUserCaption, commitMentorCaption, updateStatus]);

  const connectInternal = useCallback(
    async (
      isReconnect: boolean,
      overrides?: {
        customTokenEndpoint?: string;
        customTokenBody?: Record<string, unknown>;
        forceFreshToken?: boolean;
      }
    ): Promise<boolean> => {
      if (overrides) {
        endpointOverrideRef.current = overrides.customTokenEndpoint ?? null;
        bodyOverrideRef.current = overrides.customTokenBody ?? null;
        if (overrides.forceFreshToken) {
          cachedTokenRef.current = null;
          resumptionHandleRef.current = null;
        }
      }
      if (connectingPromiseRef.current) {
        return connectingPromiseRef.current;
      }

      const attempt = ++attemptRef.current;
      const current = () => attemptRef.current === attempt;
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
        heardPlaybackRef.current = false;
        if (lecturerRef.current) {
          playerNodeRef.current?.port.postMessage({ command: "flush" });
          turnFinishedOnServerRef.current = false;
          isPlayerPlayingRef.current = false;
          sawAudioInTurnRef.current = false;
        }

        try {
          // Parallelize token fetch, mic permission (with optional fallback), and audio worklet initialization
          const micPromise: Promise<MediaStream | null> =
            navigator.mediaDevices?.getUserMedia
              ? navigator.mediaDevices
                  .getUserMedia(micConstraints)
                  .catch((micErr) => {
                    if (allowMicFallbackRef.current) {
                      return null;
                    }
                    throw micErr;
                  })
              : allowMicFallbackRef.current
                ? Promise.resolve(null)
                : Promise.reject(new Error("Microphone is not supported in this browser."));

          let acceptingMic = true;
          const capture = micPromise.then((stream) => {
            if (!current() || !acceptingMic) {
              stream?.getTracks().forEach((track) => track.stop());
              return null;
            }
            mediaStreamRef.current = stream;
            return stream;
          });
          const optionalCapture = allowMicFallbackRef.current
            ? Promise.race([capture, new Promise<null>((resolve) => {
                const timer = window.setTimeout(() => {
                  acceptingMic = false;
                  resolve(null);
                }, 3000);
                void capture.then(() => window.clearTimeout(timer));
              })])
            : capture;
          const [tokenInfo, stream] = await Promise.all([
            fetchToken(isReconnect || Boolean(overrides?.forceFreshToken)),
            optionalCapture,
            ensureOutputPipeline(),
          ]);

          if (!current()) return false;
          if (!playerNodeRef.current) throw new Error("Audio player failed to initialize. Tap to reconnect.");
          if (typeof window !== "undefined" && (!isReconnect || !lecturerRef.current)) {
            window.dispatchEvent(
              new CustomEvent("ascleon:audio-exclusive", {
                detail: { source: "live-voice", lecturer: Boolean(lecturerRef.current) },
              })
            );
          }

          // Clear cached token once consumed for WebSocket open; keep cachedTokenRef clear on reconnects
          cachedTokenRef.current = null;
          mediaStreamRef.current = stream;
          lastReportedPageRef.current = pageNumber;

          if (stream) {
            if (!await attachMicrophone(stream, current)) return false;
          } else {
            isMutedRef.current = true;
            setIsMuted(true);
          }

          startVisualizerLoop();

          const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${tokenInfo.token}`;
          const ws = new WebSocket(wsUrl);
          ws.binaryType = "arraybuffer";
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
              if (!current()) return;
              const automaticActivityDetection = tokenInfo.noisyPlace
                ? { disabled: true }
                : {
                    disabled: false,
                    startOfSpeechSensitivity: "START_SENSITIVITY_LOW",
                    endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
                    prefixPaddingMs: VOICE_VAD_CONFIG.prefixPaddingMs,
                    silenceDurationMs: VOICE_VAD_CONFIG.silenceDurationMs,
                  };

              const setupFrame = {
                setup: {
                  model: tokenInfo.model,
                  generationConfig: {
                    responseModalities: ["AUDIO"],
                    speechConfig: {
                      voiceConfig: {
                        prebuiltVoiceConfig: {
                          voiceName: voiceName || DEFAULT_LIVE_VOICE,
                        },
                      },
                    },
                  },
                  realtimeInputConfig: {
                    automaticActivityDetection,
                  },
                  contextWindowCompression: {
                    slidingWindow: {},
                  },
                  sessionResumption: resumptionHandleRef.current
                    ? { handle: resumptionHandleRef.current }
                    : {},
                  inputAudioTranscription: {},
                  outputAudioTranscription: {},
                  systemInstruction: {
                    parts: [{ text: tokenInfo.systemInstruction }],
                  },
                  tools: [
                    {
                      functionDeclarations: tokenInfo.toolDeclarations,
                    },
                  ],
                },
              };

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
                if (!current() || wsRef.current !== ws) return;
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
                  if (!lecturerRef.current) reconnectAttemptsRef.current = 0;
                  if (!isReconnect && metricsRef.current.connectStartedAt > 0) {
                    metricsRef.current.connectDurationMs = Math.round(
                      performance.now() - metricsRef.current.connectStartedAt
                    );
                    syncMetrics();
                  }
                  updateStatus("listening");
                  const sentQueuedText = pendingTextQueueRef.current.length > 0;
                  flushPendingMessages();
                  if (isReconnect) lecturerRef.current?.onReconnect(sentQueuedText);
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
                      lecturerRef.current?.onSpeech();
                      inputCaptionAccRef.current = joinStreamingTranscript(
                        inputCaptionAccRef.current,
                        chunk
                      );
                    }
                  }

                  if (sc.interrupted) {
                    heardPlaybackRef.current = false;
                    sawAudioInTurnRef.current = false;
                    metricsRef.current.bargeInCount++;
                    syncMetrics();
                    if (playerNodeRef.current) {
                      playerNodeRef.current.port.postMessage({ command: "flush" });
                    }
                    isPlayerPlayingRef.current = false;
                    turnFinishedOnServerRef.current = false;
                    outputLevelRef.current = 0;
                    commitUserCaption();
                    commitMentorCaption(true);
                    updateStatus("listening");
                    return;
                  }

                  if (sc.modelTurn?.parts) {
                    commitUserCaption();
                    turnFinishedOnServerRef.current = false;
                    if (statusRef.current !== "speaking" && !lecturerRef.current) {
                      updateStatus("speaking");
                    }

                    for (const part of sc.modelTurn.parts) {
                      if (part.inlineData?.data && playerNodeRef.current) {
                        if (lecturerRef.current && statusRef.current !== "speaking") updateStatus("speaking");
                        sawAudioInTurnRef.current = true;
                        if (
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
                        outputCaptionAccRef.current = joinStreamingTranscript(
                          outputCaptionAccRef.current,
                          part.text
                        );
                        setCurrentCaption(outputCaptionAccRef.current);
                      }
                    }
                  }

                  if (sc.outputTranscription?.text) {
                    sawOutputTranscriptionRef.current = true;
                    outputCaptionAccRef.current = joinStreamingTranscript(
                      outputCaptionAccRef.current,
                      sc.outputTranscription.text
                    );
                    setCurrentCaption(outputCaptionAccRef.current);
                  }

                  // Generation can finish long before playback and turnComplete.
                  if (lecturerRef.current
                    ? sc.turnComplete && sc.interactionStatus !== "IN_PROGRESS"
                    : sc.turnComplete || sc.generationComplete) {
                    commitUserCaption();
                    turnFinishedOnServerRef.current = true;
                    if (playerNodeRef.current) {
                      playerNodeRef.current.port.postMessage({ command: "drain" });
                    }
                    if (!sawAudioInTurnRef.current && !isPlayerPlayingRef.current) {
                      finishTurnDrain();
                    } else {
                      armDrainStallWatchdog(2600);
                    }
                  }
                }

                if (data.toolCall?.functionCalls) {
                  const calls = data.toolCall.functionCalls as Array<{
                    id: string;
                    name: string;
                    args?: Record<string, unknown>;
                  }>;

                  void (async () => {
                    const responses: Array<{
                      id: string;
                      name: string;
                      response: { output: Record<string, unknown> };
                      scheduling?: "SILENT" | "WHEN_IDLE" | "INTERRUPT";
                    }> = [];

                    for (const call of calls) {
                    if (!current() || wsRef.current !== ws) return;
                      const callArgs = call.args || {};
                      if (call.name === "get_current_study_page") {
                        responses.push({
                          id: call.id,
                          name: call.name,
                          response: {
                            output: {
                              bookTitle: latestBookTitleRef.current,
                              pageNumber: String(latestPageNumRef.current),
                              studyScope: JSON.stringify(latestStudyScopeRef.current || {}),
                              pageText: latestPageTextRef.current.slice(0, 5000),
                            },
                          },
                        });
                      } else if (call.name === "navigate_and_teach_visual") {
                        const rawPage = Number(callArgs.pageNumber);
                        const validPage =
                          Number.isFinite(rawPage) && rawPage >= 1 ? Math.round(rawPage) : undefined;
                        if (validPage) {
                          onNavigateToPageRef.current?.(validPage);
                        }
                        const trigger: VisualTriggerEvent = {
                          conceptName:
                            typeof callArgs.conceptName === "string" && callArgs.conceptName
                              ? callArgs.conceptName
                              : validPage
                                ? `Page ${validPage}`
                                : "Concept",
                          action:
                            typeof callArgs.action === "string" ? callArgs.action : "highlight_concept",
                          pageNumber: validPage,
                          explanation:
                            typeof callArgs.explanation === "string"
                              ? callArgs.explanation
                              : undefined,
                        };
                        setActiveVisualTrigger(trigger);
                        onVisualTriggerRef.current?.(trigger);
                        responses.push({
                          id: call.id,
                          name: call.name,
                          response: {
                            output: {
                              status: "displayed_on_screen",
                              action: trigger.action,
                              pageNumber: String(validPage ?? latestPageNumRef.current),
                              concept: trigger.conceptName,
                            },
                          },
                        });
                      } else if (call.name === "inspect_page_visual") {
                        setActiveToolStatus(
                          getToolStatusLabel(call.name, latestLanguageRef.current, callArgs)
                        );
                        try {
                          const img =
                            snippedDiagramUrlRef.current ||
                            onCapturePageVisualRef.current?.() ||
                            null;
                          if (img && sendVisualSnapshot(img)) {
                            responses.push({
                              id: call.id,
                              name: call.name,
                              response: {
                                output: {
                                  status: "visual_sent",
                                  pageNumber: String(latestPageNumRef.current),
                                  note: "The live image of the active page/diagram has been attached. Inspect it directly and teach what you see.",
                                },
                              },
                            });
                          } else {
                            responses.push({
                              id: call.id,
                              name: call.name,
                              response: {
                                output: {
                                  status: "no_visual_available",
                                  pageNumber: String(latestPageNumRef.current),
                                },
                              },
                            });
                          }
                        } finally {
                          setActiveToolStatus(null);
                        }
                      } else if (
                        call.name === "search_book_rag" ||
                        call.name === "read_full_topic" ||
                        call.name === "fetch_higher_authority_layer" ||
                        call.name === "consult_deep_mentor"
                      ) {
                        setActiveToolStatus(
                          getToolStatusLabel(call.name, latestLanguageRef.current, callArgs)
                        );
                        try {
                          const toolRes = await fetch("/api/voice/tools", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            signal: AbortSignal.timeout(16_000),
                            body: JSON.stringify({
                              tool: call.name,
                              bookId: latestBookIdRef.current,
                              bookTitle: latestBookTitleRef.current,
                              bookTopic: latestBookTopicRef.current,
                              activePage: latestPageNumRef.current,
                              livePageText: latestPageTextRef.current.slice(0, 12000),
                              language: latestLanguageRef.current,
                              args: callArgs,
                            }),
                          });
                          const toolJson = await toolRes.json().catch(() => ({}));
                          responses.push({
                            id: call.id,
                            name: call.name,
                            response: {
                              output: toolRes.ok
                                ? toolJson
                                : { error: toolJson.error || `Tool failed (${toolRes.status})` },
                            },
                          });
                        } catch (toolErr) {
                          responses.push({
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
                          });
                        } finally {
                          setActiveToolStatus(null);
                        }
                      } else if (onCustomToolCallRef.current) {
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
                              responses.push({
                                id: call.id,
                                name: call.name,
                                response: {
                                  output: customOutput.output as Record<string, unknown>,
                                },
                                scheduling: customOutput.__scheduling as
                                  | "SILENT"
                                  | "WHEN_IDLE"
                                  | "INTERRUPT",
                              });
                            } else {
                              responses.push({
                                id: call.id,
                                name: call.name,
                                response: { output: customOutput },
                              });
                            }
                          }
                        } catch (customErr) {
                          responses.push({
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
                          });
                        }
                      }
                    }

                    if (responses.length > 0 && ws.readyState === WebSocket.OPEN) {
                      ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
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
              if (!current() || wsRef.current !== ws) {
                resolve(false);
                return;
              }
              wsRef.current = null;
              cleanupInputAudio();
              const isNormalClose = manualDisconnectRef.current ||
                (!lecturerRef.current && (closeEvent.code === 1000 || closeEvent.code === 1005));

              const retryDelays = [400, 1200, 2500];
              const hadResumptionHandle = Boolean(resumptionHandleRef.current);
              const isRecoverableConstraintClose =
                closeEvent.code !== 1008 || hadResumptionHandle;
              if (
                (!lecturerRef.current || settled || isReconnect) &&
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
                  if (current() && !manualDisconnectRef.current) {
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
          if (!current()) return false;
          attemptRef.current++;
          connectingPromiseRef.current = null;
          wsRef.current?.close();
          wsRef.current = null;
          console.error("[useLiveVoice] Connection failure:", err);
          setErrorMessage(
            err instanceof Error ? err.message : "Could not start live voice session."
          );
          updateStatus("error");
          cleanupAllAudio();
          return false;
        } finally {
          if (current()) connectingPromiseRef.current = null;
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
      attachMicrophone,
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

  // Hold-to-talk controls when noisyPlace is enabled
  const startHoldToTalk = useCallback(() => {
    if (!noisyPlaceRef.current || isHoldToTalkActiveRef.current) return;
    isHoldToTalkActiveRef.current = true;
    setIsHoldToTalkActive(true);
    if (isMutedRef.current) {
      setIsMuted(false);
    }
    if (playerNodeRef.current && statusRef.current === "speaking") {
      playerNodeRef.current.port.postMessage({ command: "flush" });
    }
    if (wsRef.current?.readyState === WebSocket.OPEN && isSetupCompleteRef.current) {
      wsRef.current.send(JSON.stringify({ realtimeInput: { activityStart: {} } }));
    }
  }, []);

  const stopHoldToTalk = useCallback(() => {
    if (!isHoldToTalkActiveRef.current) return;
    isHoldToTalkActiveRef.current = false;
    setIsHoldToTalkActive(false);
    if (wsRef.current?.readyState === WebSocket.OPEN && isSetupCompleteRef.current) {
      wsRef.current.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
    }
  }, []);

  const sendTextMessage = useCallback((text: string) => {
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
      wsRef.current.send(
        JSON.stringify({
          clientContent: {
            turns: [{ role: "user", parts: [{ text: cleanText }] }],
            turnComplete: true,
          },
        })
      );
    } else {
      pendingTextQueueRef.current.push(cleanText);
    }
  }, []);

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
    prevLanguageRef.current = language;
    prevVoiceNameRef.current = voiceName;
    prevTeachingModeRef.current = teachingMode;
    if (!langChanged && !voiceChanged && !modeChanged) return;

    cachedTokenRef.current = null;
    if (
      wsRef.current?.readyState === WebSocket.OPEN &&
      statusRef.current !== "idle" &&
      statusRef.current !== "connecting"
    ) {
      connectInternal(true);
    }
  }, [language, voiceName, teachingMode, connectInternal]);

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
      const detail = (e as CustomEvent<{ source?: string; lecturer?: boolean }>).detail;
      if (statusRef.current === "idle") return;
      if (lecturerRef.current && !detail?.lecturer &&
          (detail?.source === "live-voice" || detail?.source === "living-board")) {
        lecturerRef.current.onExclusive();
        return;
      }
      if (!lecturerRef.current && detail?.lecturer) {
        disconnect();
        return;
      }
      if (detail?.source === "living-board") {
        setIsMuted(true);
      }
    };
    window.addEventListener("ascleon:audio-exclusive", handleExclusive);
    return () => window.removeEventListener("ascleon:audio-exclusive", handleExclusive);
  }, [disconnect]);

  const resetSession = useCallback(() => {
    if (drainWatchdogRef.current !== null) {
      window.clearTimeout(drainWatchdogRef.current);
      drainWatchdogRef.current = null;
    }
    if (pageSyncTimerRef.current !== null) {
      window.clearTimeout(pageSyncTimerRef.current);
      pageSyncTimerRef.current = null;
    }
    disconnect();
    endpointOverrideRef.current = null;
    bodyOverrideRef.current = null;
    resumptionHandleRef.current = null;
    cachedTokenRef.current = null;
    inputCaptionAccRef.current = "";
    setMessages([]);
    setCurrentCaption("");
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
      attemptRef.current += 1;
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
    return {
      inputRms: inputLevelRef.current,
      outputRms: outputLevelRef.current,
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

  const failPlayback = useCallback(() => {
    disconnect();
    setErrorMessage("Lecture audio stopped. Tap to reconnect.");
    updateStatus("error");
  }, [disconnect, setErrorMessage, updateStatus]);

  const getLastError = useCallback(() => lastErrorRef.current, []);

  return {
    status,
    isConnected:
      status === "listening" || status === "speaking" || status === "reconnecting",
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
    failPlayback,
    bindVisualizerElement,
    sendTextMessage,
    sendDirectorCue,
    sendSilentContextUpdate,
    getAudioLevels,
    flushOutputAudio,
    updatePageContext,
    messages,
    currentCaption,
    errorMessage,
    activeVisualTrigger,
    activeToolStatus,
    sendVisualSnapshot,
    clearVisualTrigger: () => setActiveVisualTrigger(null),
  };
}