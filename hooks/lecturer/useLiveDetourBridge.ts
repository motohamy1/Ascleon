"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useOptionalVoiceSession } from "@/components/reader/VoiceSessionContext";
import type { LiveVoiceStatus } from "@/hooks/useLiveVoice";
import { resolveProfessorVoiceId } from "@/lib/lecturer/professor-voices";
import type { BoardOp } from "@/types/lesson-board";
import type { LectureScope, LectureSectionSpec } from "@/types/lecturer";

export type LiveDetourMode = "inactive" | "connecting" | "live" | "fallback_text";

export interface UseLiveDetourBridgeOptions {
  sessionId: string | null;
  voiceId?: string;
  scope: LectureScope | null;
  activeSectionIndex: number;
  activeSection?: LectureSectionSpec;
  onPauseLecture: () => void;
  onResumeLecture: () => void;
  onPersistDetour: (
    parentSectionIndex: number,
    question: string,
    artifact?: { title: string; summary: string; boardOps?: BoardOp[] }
  ) => Promise<unknown>;
}

const SILENCE_TIMEOUT_MS = 15_000;

export function useLiveDetourBridge({
  sessionId,
  voiceId,
  scope,
  activeSectionIndex,
  activeSection,
  onPauseLecture,
  onResumeLecture,
  onPersistDetour,
}: UseLiveDetourBridgeOptions) {
  const voice = useOptionalVoiceSession();
  const [mode, setMode] = useState<LiveDetourMode>("inactive");

  const startMsgCountRef = useRef<number>(0);
  const modeRef = useRef<LiveDetourMode>("inactive");
  const activeBeatRef = useRef({
    index: activeSectionIndex,
    title: activeSection?.title || `Beat ${activeSectionIndex + 1}`,
  });
  const onPauseRef = useRef(onPauseLecture);
  const onResumeRef = useRef(onResumeLecture);
  const onPersistRef = useRef(onPersistDetour);

  modeRef.current = mode;
  activeBeatRef.current = {
    index: activeSectionIndex,
    title: activeSection?.title || `Beat ${activeSectionIndex + 1}`,
  };
  onPauseRef.current = onPauseLecture;
  onResumeRef.current = onResumeLecture;
  onPersistRef.current = onPersistDetour;

  const endLiveInterruption = useCallback(
    async (shouldResume = true) => {
      const currentMode = modeRef.current;
      if (currentMode === "inactive") return;

      const messages = voice?.messages || [];
      const newMessages = messages.slice(startMsgCountRef.current);
      const userMsgs = newMessages.filter((m) => m.role === "user" && m.text.trim());
      const mentorMsgs = newMessages.filter((m) => m.role === "mentor" && m.text.trim());

      const userQuestion =
        userMsgs[userMsgs.length - 1]?.text.trim() || "Live voice question";
      const mentorReply = mentorMsgs.map((m) => m.text.trim()).join("\n").trim();

      if (voice) {
        voice.disconnect();
      }
      modeRef.current = "inactive";
      setMode("inactive");

      if (mentorReply) {
        await onPersistRef.current(activeBeatRef.current.index, userQuestion, {
          title: `Live Q&A · ${activeBeatRef.current.title}`.slice(0, 140),
          summary: mentorReply.slice(0, 1800),
        });
      }

      if (shouldResume) {
        onResumeRef.current();
      }
    },
    [voice]
  );

  const startLiveInterruption = useCallback(async (): Promise<boolean> => {
    onPauseRef.current();

    if (!voice || !sessionId) {
      setMode("fallback_text");
      return false;
    }

    const pinnedVoice = resolveProfessorVoiceId(voiceId);
    voice.setVoiceName(pinnedVoice);
    startMsgCountRef.current = voice.messages.length;
    setMode("connecting");

    const ok = await voice.connect();
    if (!ok) {
      setMode("fallback_text");
      return false;
    }

    setMode("live");

    const beatTitle = activeSection?.title || `Beat ${activeSectionIndex + 1}`;
    const anchorPage = activeSection?.pageAnchor || scope?.startPage || 1;
    const scopePages = scope
      ? `pages ${scope.startPage}–${scope.endPage}`
      : `page ${anchorPage}`;
    voice.sendTextMessage(
      `[LECTURE_INTERRUPT] The student paused Beat ${activeSectionIndex + 1} ("${beatTitle}", p. ${anchorPage}) within locked scope (${scopePages}) to ask a quick question. Listen carefully, answer concisely in the active lecture language, and keep strictly within ${scopePages}.`
    );

    return true;
  }, [voice, sessionId, voiceId, activeSection, activeSectionIndex, scope]);

  const clearFallback = useCallback(() => {
    setMode("inactive");
  }, []);

  // 15-second silence watchdog during live listening
  useEffect(() => {
    if (mode !== "live" || !voice) return;
    if (voice.status !== "listening") return;

    const timer = window.setTimeout(() => {
      if (modeRef.current === "live") {
        void endLiveInterruption(true);
      }
    }, SILENCE_TIMEOUT_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [mode, voice?.status, voice?.messages.length, endLiveInterruption, voice]);

  // Pause & cleanly disconnect if browser tab becomes hidden
  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden) return;
      onPauseRef.current();
      if (modeRef.current === "live" || modeRef.current === "connecting") {
        void endLiveInterruption(false);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [endLiveInterruption]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (modeRef.current === "live" || modeRef.current === "connecting") {
        voice?.disconnect();
      }
    };
  }, [voice]);

  const voiceStatus: LiveVoiceStatus = voice?.status || "idle";

  return {
    mode,
    isLiveActive: mode === "live" || mode === "connecting",
    voiceStatus,
    isMuted: voice?.isMuted ?? true,
    toggleMute: voice?.toggleMute,
    currentCaption: voice?.currentCaption || "",
    errorMessage: voice?.errorMessage || null,
    startLiveInterruption,
    endLiveInterruption,
    clearFallback,
  };
}
