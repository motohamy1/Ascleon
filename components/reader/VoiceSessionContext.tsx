"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { Mic, MicOff, PhoneOff, ShieldAlert } from "lucide-react";
import { StudyLanguage } from "@/lib/language";
import { DEFAULT_LIVE_VOICE } from "@/lib/voice-config";
import {
  useLiveVoice,
  LiveVoiceMessage,
  LiveVoiceStatus,
  VisualTriggerEvent,
} from "@/hooks/useLiveVoice";
import { useLiveKitVoice } from "@/hooks/useLiveKitVoice";
import {
  ClinicalChallengePayload,
  CompactTopicEntry,
  LiveSketchPayload,
  VOICE_TIMING_CONFIG,
  VoiceActiveTransport,
  VoiceAnswerDepth,
  VoiceResponseMode,
  VoiceStudyScopeInput,
  VoiceTeachingMode,
  VoiceTransportPreference,
} from "@/lib/voice/mentor-ui";

interface VoiceSessionContextValue {
  status: LiveVoiceStatus;
  isConnected: boolean;
  isActiveOrConnecting: boolean;
  isMuted: boolean;
  toggleMute: () => void;
  noisyPlace: boolean;
  setNoisyPlace: (val: boolean) => void;
  teachingMode: VoiceTeachingMode;
  setTeachingMode: (mode: VoiceTeachingMode) => void;
  answerDepth: VoiceAnswerDepth;
  setAnswerDepth: (depth: VoiceAnswerDepth) => void;
  responseMode: VoiceResponseMode;
  setResponseMode: (mode: VoiceResponseMode) => void;
  transportPreference: VoiceTransportPreference;
  setTransportPreference: (pref: VoiceTransportPreference) => void;
  activeTransport: VoiceActiveTransport;
  isHoldToTalkActive: boolean;
  startHoldToTalk: () => void;
  stopHoldToTalk: () => void;
  connect: () => Promise<boolean>;
  connectWithOptions: (overrides?: {
    voiceNameOverride?: string;
    forceFreshToken?: boolean;
    customTokenEndpoint?: string;
    customTokenBody?: Record<string, unknown>;
  }) => Promise<boolean>;
  disconnect: () => void;
  reconnectSession: () => Promise<boolean>;
  resetSession: () => void;
  prefetchToken: () => void;
  bindVisualizerElement: (el: HTMLElement | null) => void;
  bindWaveformCanvas: (canvas: HTMLCanvasElement | null) => void;
  sendTextMessage: (text: string) => void;
  sendCoachingCue: (cue: string) => boolean;
  sendSilentContextUpdate: (text: string) => boolean;
  flushOutputAudio: () => void;
  getAudioLevels: () => {
    inputRms: number;
    outputRms: number;
    mouthOpen?: number;
    f1Low?: number;
    f2Mid?: number;
    sibilantHigh?: number;
  };
  sendVisualSnapshot: (imageDataUrl: string, promptCue?: string) => boolean;
  shareCurrentPageVisual: () => boolean;
  canSendPageVisual: boolean;
  messages: LiveVoiceMessage[];
  currentCaption: string;
  liveUserCaption: string;
  isAudioPlaybackBlocked: boolean;
  resumeBlockedAudio: () => Promise<void>;
  errorMessage: string | null;
  activeVisualTrigger: VisualTriggerEvent | null;
  activeToolStatus: string | null;
  liveSketch: LiveSketchPayload | null;
  clearLiveSketch: () => void;
  clinicalChallenge: ClinicalChallengePayload | null;
  clearClinicalChallenge: () => void;
  highlightQuote: (pageNumber: number, quote: string | null) => boolean;
  navigateToPage: (pageNumber: number) => void;
  clearVisualTrigger: () => void;
  voiceName: string;
  confirmedVoiceName: string;
  setVoiceName: (voice: string) => void;
  language: StudyLanguage;
}

const VoiceSessionContext = createContext<VoiceSessionContextValue | null>(null);

interface VoiceSessionProviderProps {
  children: React.ReactNode;
  bookId?: string;
  bookTitle: string;
  bookTopic?: string;
  currentPageNumber: number;
  currentSectionText: string;
  selectedText?: string;
  authoritativeReferences?: unknown[];
  studyScope?: VoiceStudyScopeInput;
  topicMap?: CompactTopicEntry[];
  studyLanguage: StudyLanguage;
  voiceName?: string;
  onVoiceNameChange?: (voice: string) => void;
  isMicMuted?: boolean;
  onMicMutedChange?: (muted: boolean) => void;
  isAgentSoundMuted?: boolean;
  snippedDiagramUrl?: string | null;
  onCapturePageVisual?: () => string | null;
  onNavigateToPage?: (page: number) => void;
  onHighlightQuote?: (pageNumber: number, quote: string | null) => boolean | void;
  onTriggerMorph?: () => void;
}

export function VoiceSessionProvider({
  children,
  bookId = "",
  bookTitle,
  bookTopic = "",
  currentPageNumber,
  currentSectionText,
  selectedText,
  authoritativeReferences = [],
  studyScope,
  topicMap = [],
  studyLanguage,
  voiceName: controlledVoiceName,
  onVoiceNameChange,
  isMicMuted,
  onMicMutedChange,
  isAgentSoundMuted = false,
  snippedDiagramUrl = null,
  onCapturePageVisual,
  onNavigateToPage,
  onHighlightQuote,
  onTriggerMorph,
}: VoiceSessionProviderProps) {
  const [internalVoiceName, setInternalVoiceName] = useState(DEFAULT_LIVE_VOICE);
  const voiceName = controlledVoiceName ?? internalVoiceName;
  const setVoiceName = useCallback(
    (v: string) => {
      setInternalVoiceName(v);
      onVoiceNameChange?.(v);
    },
    [onVoiceNameChange]
  );

  const [noisyPlace, setNoisyPlaceState] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem("ascleon_voice_noisy_place") === "true";
    } catch {
      return false;
    }
  });

  const setNoisyPlace = useCallback((val: boolean) => {
    setNoisyPlaceState(val);
    try {
      localStorage.setItem("ascleon_voice_noisy_place", val ? "true" : "false");
    } catch {}
  }, []);

  const [teachingMode, setTeachingModeState] = useState<VoiceTeachingMode>(() => {
    if (typeof window === "undefined") return "tutor";
    try {
      const saved = localStorage.getItem("ascleon_voice_teaching_mode");
      if (saved === "tutor" || saved === "lecture" || saved === "viva") return saved;
      return "tutor";
    } catch {
      return "tutor";
    }
  });

  const setTeachingMode = useCallback((mode: VoiceTeachingMode) => {
    setTeachingModeState(mode);
    try {
      localStorage.setItem("ascleon_voice_teaching_mode", mode);
    } catch {}
  }, []);

  const [answerDepth, setAnswerDepthState] = useState<VoiceAnswerDepth>(() => {
    if (typeof window === "undefined") return "normal";
    try {
      const saved = localStorage.getItem("ascleon_voice_answer_depth");
      if (saved === "quick" || saved === "normal" || saved === "deep") return saved;
      return "normal";
    } catch {
      return "normal";
    }
  });

  const setAnswerDepth = useCallback((depth: VoiceAnswerDepth) => {
    setAnswerDepthState(depth);
    try {
      localStorage.setItem("ascleon_voice_answer_depth", depth);
    } catch {}
  }, []);

  const [responseMode, setResponseModeState] = useState<VoiceResponseMode>(() => {
    if (typeof window === "undefined") return "spoken";
    try {
      const saved = localStorage.getItem("ascleon_voice_response_mode");
      if (saved === "spoken" || saved === "silent") return saved;
      return "spoken";
    } catch {
      return "spoken";
    }
  });

  const setResponseMode = useCallback((mode: VoiceResponseMode) => {
    setResponseModeState(mode);
    try {
      localStorage.setItem("ascleon_voice_response_mode", mode);
    } catch {}
  }, []);

  const [transportPreference, setTransportPreferenceState] = useState<VoiceTransportPreference>(
    () => {
      if (typeof window === "undefined") return "direct";
      try {
        const saved = localStorage.getItem("ascleon_voice_transport_v2");
        if (saved === "auto" || saved === "livekit" || saved === "direct") return saved;
        return "direct";
      } catch {
        return "direct";
      }
    }
  );

  const setTransportPreference = useCallback((pref: VoiceTransportPreference) => {
    setTransportPreferenceState(pref);
    try {
      localStorage.setItem("ascleon_voice_transport_v2", pref);
    } catch {}
  }, []);

  const [activeTransport, setActiveTransport] = useState<VoiceActiveTransport>("direct");
  const [liveKitConfigError, setLiveKitConfigError] = useState<string | null>(null);
  const [confirmedVoiceName, setConfirmedVoiceName] = useState<string>(voiceName);
  const activeTransportRef = useRef<VoiceActiveTransport>("direct");
  const connectingPromiseRef = useRef<Promise<boolean> | null>(null);
  useEffect(() => {
    activeTransportRef.current = activeTransport;
  }, [activeTransport]);

  const handleVisualTrigger = useCallback(
    (event: VisualTriggerEvent) => {
      if (event.action === "open_morph" && onTriggerMorph) {
        onTriggerMorph();
        return;
      }
      if (event.pageNumber && onNavigateToPage) {
        onNavigateToPage(event.pageNumber);
      }
      if (
        (event.action === "highlight_concept" || Boolean(event.quote)) &&
        event.quote &&
        event.pageNumber &&
        onHighlightQuote
      ) {
        onHighlightQuote(event.pageNumber, event.quote);
      }
    },
    [onTriggerMorph, onNavigateToPage, onHighlightQuote]
  );

  const directVoice = useLiveVoice({
    bookId,
    bookTitle,
    bookTopic,
    pageNumber: currentPageNumber,
    pageText: currentSectionText,
    selectedText,
    authoritativeReferences,
    studyScope,
    topicMap,
    language: studyLanguage,
    teachingMode,
    answerDepth,
    responseMode,
    voiceName,
    noisyPlace,
    isMuted: isMicMuted,
    isOutputMuted: isAgentSoundMuted,
    snippedDiagramUrl,
    onCapturePageVisual,
    onNavigateToPage,
    onHighlightQuote,
    onVisualTrigger: handleVisualTrigger,
  });

  const liveKitVoice = useLiveKitVoice({
    bookId,
    bookTitle,
    bookTopic,
    pageNumber: currentPageNumber,
    pageText: currentSectionText,
    selectedText,
    authoritativeReferences,
    studyScope,
    topicMap,
    language: studyLanguage,
    teachingMode,
    answerDepth,
    responseMode,
    voiceName,
    noisyPlace,
    isMuted: isMicMuted,
    isOutputMuted: isAgentSoundMuted,
    snippedDiagramUrl,
    onCapturePageVisual,
    onNavigateToPage,
    onHighlightQuote,
    onVisualTrigger: handleVisualTrigger,
  });

  const active = activeTransport === "livekit" ? liveKitVoice : directVoice;

  const connectWithOptions = useCallback(
    (overrides?: {
      voiceNameOverride?: string;
      forceFreshToken?: boolean;
      customTokenEndpoint?: string;
      customTokenBody?: Record<string, unknown>;
    }): Promise<boolean> => {
      if (connectingPromiseRef.current) {
        return connectingPromiseRef.current;
      }

      const promise = (async () => {
        setLiveKitConfigError(null);
        const effectiveVoice = overrides?.voiceNameOverride || voiceName;
        if (overrides?.voiceNameOverride && overrides.voiceNameOverride !== voiceName) {
          setVoiceName(overrides.voiceNameOverride);
        }
        setConfirmedVoiceName(effectiveVoice);

        if (transportPreference === "direct" || overrides?.customTokenEndpoint) {
          activeTransportRef.current = "direct";
          setActiveTransport("direct");
          return directVoice.connect({
            voiceNameOverride: overrides?.voiceNameOverride,
            forceFreshToken: overrides?.forceFreshToken,
            customTokenEndpoint: overrides?.customTokenEndpoint,
            customTokenBody: overrides?.customTokenBody,
          });
        }

        if (transportPreference === "auto" || transportPreference === "livekit") {
          const lkHealthy = await liveKitVoice.probeAvailability();
          if (!lkHealthy) {
            if (transportPreference === "livekit") {
              setLiveKitConfigError(
                "LiveKit worker is offline — automatically using Direct Gemini Live."
              );
            }
            activeTransportRef.current = "direct";
            setActiveTransport("direct");
            return directVoice.connect({
              voiceNameOverride: overrides?.voiceNameOverride,
              forceFreshToken: overrides?.forceFreshToken,
            });
          }
        }

        activeTransportRef.current = "livekit";
        setActiveTransport("livekit");
        const lkRes = await liveKitVoice.connect({
          agentWaitTimeoutMs:
            transportPreference === "livekit"
              ? 6_000
              : Math.min(3_500, VOICE_TIMING_CONFIG.liveKitAutoTimeoutMs),
          voiceNameOverride: overrides?.voiceNameOverride,
        });
        if (lkRes.connected) {
          activeTransportRef.current = "livekit";
          setActiveTransport("livekit");
          return true;
        }

        if (lkRes.unavailable) {
          setLiveKitConfigError(
            transportPreference === "livekit"
              ? "LiveKit worker did not join in time — switched to Direct Gemini Live."
              : null
          );
          activeTransportRef.current = "direct";
          setActiveTransport("direct");
          return directVoice.connect({
            voiceNameOverride: overrides?.voiceNameOverride,
            forceFreshToken: overrides?.forceFreshToken,
          });
        }

        activeTransportRef.current = "livekit";
        setActiveTransport("livekit");
        return false;
      })().finally(() => {
        connectingPromiseRef.current = null;
      });

      connectingPromiseRef.current = promise;
      return promise;
    },
    [transportPreference, voiceName, setVoiceName, directVoice, liveKitVoice]
  );

  const connect = useCallback(() => connectWithOptions(), [connectWithOptions]);

  const disconnect = useCallback(() => {
    setLiveKitConfigError(null);
    if (activeTransportRef.current === "livekit") {
      liveKitVoice.disconnect();
    } else {
      directVoice.disconnect();
    }
  }, [liveKitVoice, directVoice]);

  const reconnectSession = useCallback(async (): Promise<boolean> => {
    if (activeTransportRef.current === "livekit") {
      return liveKitVoice.reconnectSession();
    }
    return directVoice.reconnectSession();
  }, [liveKitVoice, directVoice]);

  const resetSession = useCallback(() => {
    setLiveKitConfigError(null);
    liveKitVoice.resetSession();
    directVoice.resetSession();
  }, [liveKitVoice, directVoice]);

  const prefetchToken = useCallback(() => {
    if (transportPreference === "direct") {
      directVoice.prefetchToken();
    } else {
      void liveKitVoice.probeAvailability();
      if (transportPreference === "auto") {
        directVoice.prefetchToken();
      }
    }
  }, [transportPreference, directVoice, liveKitVoice]);

  const bindVisualizerElement = useCallback(
    (el: HTMLElement | null) => {
      directVoice.bindVisualizerElement(el);
      liveKitVoice.bindVisualizerElement(el);
    },
    [directVoice, liveKitVoice]
  );

  const bindWaveformCanvas = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      directVoice.bindWaveformCanvas(canvas);
      liveKitVoice.bindWaveformCanvas(canvas);
    },
    [directVoice, liveKitVoice]
  );

  const sendTextMessage = useCallback(
    (text: string) => {
      (activeTransportRef.current === "livekit" ? liveKitVoice : directVoice).sendTextMessage(text);
    },
    [liveKitVoice, directVoice]
  );

  const sendCoachingCue = useCallback(
    (cue: string): boolean => {
      return (activeTransportRef.current === "livekit" ? liveKitVoice : directVoice).sendCoachingCue(cue);
    },
    [liveKitVoice, directVoice]
  );

  const sendSilentContextUpdate = useCallback(
    (text: string): boolean => {
      return (activeTransportRef.current === "livekit" ? liveKitVoice : directVoice).sendSilentContextUpdate(text);
    },
    [liveKitVoice, directVoice]
  );

  const flushOutputAudio = useCallback(() => {
    (activeTransportRef.current === "livekit" ? liveKitVoice : directVoice).flushOutputAudio();
  }, [liveKitVoice, directVoice]);

  const getAudioLevels = useCallback(() => {
    return (activeTransportRef.current === "livekit" ? liveKitVoice : directVoice).getAudioLevels();
  }, [liveKitVoice, directVoice]);

  const sendVisualSnapshot = useCallback(
    (imageDataUrl: string, promptCue?: string): boolean => {
      return (activeTransportRef.current === "livekit" ? liveKitVoice : directVoice).sendVisualSnapshot(
        imageDataUrl,
        promptCue
      );
    },
    [liveKitVoice, directVoice]
  );

  const shareCurrentPageVisual = useCallback(() => {
    const img = snippedDiagramUrl || onCapturePageVisual?.() || null;
    if (!img) return false;
    return sendVisualSnapshot(
      img,
      `[Student shared the visual of Page ${currentPageNumber}. Please look at the figures, diagrams, or tables on this page and teach/explain them clearly.]`
    );
  }, [snippedDiagramUrl, onCapturePageVisual, sendVisualSnapshot, currentPageNumber]);

  const canSendPageVisual = Boolean(snippedDiagramUrl || onCapturePageVisual);

  const {
    isConnected: voiceConnected,
    updatePageContext,
    isMuted: voiceMuted,
    toggleMute: voiceToggleMute,
  } = active;

  useEffect(() => {
    if (voiceConnected) {
      updatePageContext(currentSectionText, currentPageNumber);
    }
  }, [currentPageNumber, currentSectionText, voiceConnected, updatePageContext]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !voiceMuted;
    voiceToggleMute();
    onMicMutedChange?.(nextMuted);
  }, [voiceMuted, voiceToggleMute, onMicMutedChange]);

  const highlightQuote = useCallback(
    (pageNum: number, quote: string | null): boolean => {
      if (!onHighlightQuote) return false;
      return Boolean(onHighlightQuote(pageNum, quote));
    },
    [onHighlightQuote]
  );

  const navigateToPage = useCallback(
    (pageNum: number) => {
      onNavigateToPage?.(pageNum);
    },
    [onNavigateToPage]
  );

  const isActiveOrConnecting =
    active.isConnected ||
    active.status === "connecting" ||
    active.status === "reconnecting" ||
    active.status === "thinking";

  return (
    <VoiceSessionContext.Provider
      value={{
        status: active.status,
        isConnected: active.isConnected,
        isActiveOrConnecting,
        isMuted: active.isMuted,
        toggleMute: handleToggleMute,
        noisyPlace,
        setNoisyPlace,
        teachingMode,
        setTeachingMode,
        answerDepth,
        setAnswerDepth,
        responseMode,
        setResponseMode,
        transportPreference,
        setTransportPreference,
        activeTransport,
        isHoldToTalkActive: active.isHoldToTalkActive,
        startHoldToTalk: active.startHoldToTalk,
        stopHoldToTalk: active.stopHoldToTalk,
        connect,
        connectWithOptions,
        disconnect,
        reconnectSession,
        resetSession,
        prefetchToken,
        bindVisualizerElement,
        bindWaveformCanvas,
        sendTextMessage,
        sendCoachingCue,
        sendSilentContextUpdate,
        flushOutputAudio,
        getAudioLevels,
        sendVisualSnapshot,
        shareCurrentPageVisual,
        canSendPageVisual,
        messages: active.messages,
        currentCaption: active.currentCaption,
        liveUserCaption: active.liveUserCaption,
        isAudioPlaybackBlocked: active.isAudioPlaybackBlocked,
        resumeBlockedAudio: active.resumeBlockedAudio,
        errorMessage: liveKitConfigError || active.errorMessage,
        activeVisualTrigger: active.activeVisualTrigger,
        activeToolStatus: active.activeToolStatus,
        liveSketch: active.liveSketch,
        clearLiveSketch: active.clearLiveSketch,
        clinicalChallenge: active.clinicalChallenge,
        clearClinicalChallenge: active.clearClinicalChallenge,
        highlightQuote,
        navigateToPage,
        clearVisualTrigger: active.clearVisualTrigger,
        voiceName,
        confirmedVoiceName,
        setVoiceName,
        language: studyLanguage,
      }}
    >
      {children}
    </VoiceSessionContext.Provider>
  );
}

export function useOptionalVoiceSession(): VoiceSessionContextValue | null {
  return useContext(VoiceSessionContext);
}

export function useVoiceSession() {
  const ctx = useContext(VoiceSessionContext);
  if (!ctx) {
    throw new Error("useVoiceSession must be used inside VoiceSessionProvider");
  }
  return ctx;
}

export function NoisyPlaceQuickToggle() {
  const { noisyPlace, setNoisyPlace } = useVoiceSession();
  return (
    <button
      type="button"
      onClick={() => setNoisyPlace(!noisyPlace)}
      className={`flex w-full cursor-pointer items-center justify-between rounded-lg border px-2.5 py-1.5 text-[10.5px] font-bold transition-colors ${
        noisyPlace
          ? "border-[var(--study-active-border)] bg-[var(--study-active-bg)] text-[var(--study-active-text)]"
          : "border-[var(--study-border)] bg-[var(--study-glass)] text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
      }`}
      title="Enable hold-to-talk when studying in a noisy place"
    >
      <span className="flex items-center gap-1.5">
        <ShieldAlert className="size-3.5" />
        <span>Noisy place (Hold-to-talk)</span>
      </span>
      <span className="text-[9.5px] uppercase tracking-wider opacity-80">
        {noisyPlace ? "On" : "Off"}
      </span>
    </button>
  );
}

export function ActiveVoiceMiniBar({ onReturnToVoice }: { onReturnToVoice: () => void }) {
  const { isActiveOrConnecting, status, isMuted, toggleMute, disconnect } = useVoiceSession();
  if (!isActiveOrConnecting) return null;

  return (
    <div className="flex items-center justify-between gap-2 border-b border-[var(--study-border)] bg-[#ff4c00]/15 px-4 sm:px-6 py-1.5 text-xs text-[var(--study-text)]">
      <button
        type="button"
        onClick={onReturnToVoice}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
      >
        <span
          className={`size-2 shrink-0 rounded-full ${
            status === "speaking"
              ? "bg-[#43a08f]"
              : status === "thinking"
                ? "bg-amber-400 animate-pulse"
                : "bg-[#ff4c00] animate-pulse"
          }`}
        />
        <span className="truncate font-bold">
          Live Voice{" "}
          {status === "speaking"
            ? "Speaking"
            : status === "thinking"
              ? "Thinking…"
              : "Active"}{" "}
          — Tap to return
        </span>
      </button>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={toggleMute}
          className={`flex size-7 cursor-pointer items-center justify-center rounded-full border ${
            isMuted
              ? "border-[var(--study-red-border)] bg-[var(--study-red-bg)] text-[var(--study-red-text)]"
              : "border-[var(--study-border)] bg-[var(--study-glass)] text-[var(--study-text)]"
          }`}
          title={isMuted ? "Unmute mic" : "Mute mic"}
        >
          {isMuted ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
        </button>
        <button
          type="button"
          onClick={disconnect}
          className="flex size-7 cursor-pointer items-center justify-center rounded-full border border-red-500 bg-red-600 text-white hover:bg-red-500"
          title="End live voice"
        >
          <PhoneOff className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
