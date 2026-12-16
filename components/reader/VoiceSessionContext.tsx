"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { Mic, MicOff, PhoneOff, ShieldAlert } from "lucide-react";
import { StudyLanguage } from "@/lib/language";
import { DEFAULT_LIVE_VOICE } from "@/lib/voice-config";
import {
  useLiveVoice,
  LiveVoiceMessage,
  LiveVoiceStatus,
  VisualTriggerEvent,
} from "@/hooks/useLiveVoice";
import {
  CompactTopicEntry,
  VoiceStudyScopeInput,
  VoiceTeachingMode,
} from "@/lib/voice/mentor-engine";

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
  isHoldToTalkActive: boolean;
  startHoldToTalk: () => void;
  stopHoldToTalk: () => void;
  connect: () => Promise<boolean>;
  disconnect: () => void;
  reconnectSession: () => Promise<boolean>;
  resetSession: () => void;
  prefetchToken: () => void;
  bindVisualizerElement: (el: HTMLElement | null) => void;
  sendTextMessage: (text: string) => void;
  sendVisualSnapshot: (imageDataUrl: string, promptCue?: string) => boolean;
  shareCurrentPageVisual: () => boolean;
  canSendPageVisual: boolean;
  messages: LiveVoiceMessage[];
  currentCaption: string;
  errorMessage: string | null;
  activeVisualTrigger: VisualTriggerEvent | null;
  activeToolStatus: string | null;
  clearVisualTrigger: () => void;
  voiceName: string;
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

  const handleVisualTrigger = useCallback(
    (event: VisualTriggerEvent) => {
      if (event.action === "open_morph" && onTriggerMorph) {
        onTriggerMorph();
      }
    },
    [onTriggerMorph]
  );

  const voice = useLiveVoice({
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
    voiceName,
    noisyPlace,
    isMuted: isMicMuted,
    isOutputMuted: isAgentSoundMuted,
    snippedDiagramUrl,
    onCapturePageVisual,
    onNavigateToPage,
    onVisualTrigger: handleVisualTrigger,
  });

  const { sendVisualSnapshot } = voice;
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
  } = voice;

  // Sync page changes while session is active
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

  const isActiveOrConnecting =
    voice.isConnected || voice.status === "connecting" || voice.status === "reconnecting";

  return (
    <VoiceSessionContext.Provider
      value={{
        status: voice.status,
        isConnected: voice.isConnected,
        isActiveOrConnecting,
        isMuted: voice.isMuted,
        toggleMute: handleToggleMute,
        noisyPlace,
        setNoisyPlace,
        teachingMode,
        setTeachingMode,
        isHoldToTalkActive: voice.isHoldToTalkActive,
        startHoldToTalk: voice.startHoldToTalk,
        stopHoldToTalk: voice.stopHoldToTalk,
        connect: voice.connect,
        disconnect: voice.disconnect,
        reconnectSession: voice.reconnectSession,
        resetSession: voice.resetSession,
        prefetchToken: voice.prefetchToken,
        bindVisualizerElement: voice.bindVisualizerElement,
        sendTextMessage: voice.sendTextMessage,
        sendVisualSnapshot: voice.sendVisualSnapshot,
        shareCurrentPageVisual,
        canSendPageVisual,
        messages: voice.messages,
        currentCaption: voice.currentCaption,
        errorMessage: voice.errorMessage,
        activeVisualTrigger: voice.activeVisualTrigger,
        activeToolStatus: voice.activeToolStatus,
        clearVisualTrigger: voice.clearVisualTrigger,
        voiceName,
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
            status === "speaking" ? "bg-[#43a08f]" : "bg-[#ff4c00] animate-pulse"
          }`}
        />
        <span className="truncate font-bold">
          Live Voice {status === "speaking" ? "Speaking" : "Active"} — Tap to return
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
