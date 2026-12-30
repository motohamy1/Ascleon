"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useOptionalVoiceSession } from "@/components/reader/VoiceSessionContext";
import type { LiveVoiceStatus } from "@/hooks/useLiveVoice";
import type { StudyLanguage } from "@/lib/language";
import { resolveProfessorVoiceId } from "@/lib/lecturer/professor-voices";
import {
  buildSilentLecturerContextPayload,
  classifyDetourOutcome,
  computeClauseResumeOffsetMs,
  type DetourSnapshot,
} from "@/lib/lecturer/professor/turns";
import type { BoardOp } from "@/types/lesson-board";
import type { LectureScope, LectureSectionSpec } from "@/types/lecturer";

export type LiveDetourMode = "inactive" | "connecting" | "live" | "fallback_text";

export interface UseLiveDetourBridgeOptions {
  sessionId: string | null;
  voiceId?: string;
  language?: StudyLanguage;
  scope: LectureScope | null;
  activeSectionIndex: number;
  activeSection?: LectureSectionSpec;
  activeOffsetMs?: number;
  playbackGeneration?: number;
  activeTargetId?: string | null;
  revealedMarkIds?: string[];
  pendingQuestionCueKey?: string | null;
  cameraOwnedByUser?: boolean;
  professorVoiceV2?: boolean;
  onPauseLecture: () => void;
  onResumeLecture: (resumeOffsetMs?: number) => void;
  onFallbackToText?: () => void;
  getLiveContext?: () => {
    activeTargetId: string | null;
    revealedMarkIds: string[];
    sourcePage?: number | null;
    sourceQuote?: string | null;
  };
  onPersistDetour: (
    parentSectionIndex: number,
    question: string,
    artifact?: { title: string; summary: string; boardOps?: BoardOp[] }
  ) => Promise<unknown>;
}

const THINKING_PAUSE_PROMPT_MS = 20_000;

export function useLiveDetourBridge({
  sessionId,
  voiceId,
  language = "en",
  scope,
  activeSectionIndex,
  activeSection,
  activeOffsetMs = 0,
  playbackGeneration = 0,
  activeTargetId = null,
  revealedMarkIds = [],
  pendingQuestionCueKey = null,
  cameraOwnedByUser = false,
  professorVoiceV2 = true,
  onPauseLecture,
  onResumeLecture,
  onFallbackToText,
  getLiveContext,
  onPersistDetour,
}: UseLiveDetourBridgeOptions) {
  const voice = useOptionalVoiceSession();
  const [mode, setMode] = useState<LiveDetourMode>("inactive");
  const [thinkingPausePrompt, setThinkingPausePrompt] = useState(false);
  const [snapshot, setSnapshot] = useState<DetourSnapshot | null>(null);

  const startMsgCountRef = useRef<number>(0);
  const modeRef = useRef<LiveDetourMode>("inactive");
  const bridgeGenerationRef = useRef<number>(0);
  const persistedForGenRef = useRef<number>(-1);
  const snapshotRef = useRef<DetourSnapshot | null>(null);
  const activeBeatRef = useRef({
    index: activeSectionIndex,
    title: activeSection?.title || `Beat ${activeSectionIndex + 1}`,
    anchorPage: activeSection?.pageAnchor || scope?.startPage || 1,
    offsetMs: activeOffsetMs,
    playbackGeneration,
    activeTargetId,
    revealedMarkIds,
    pendingQuestionCueKey,
    cameraOwnedByUser,
  });
  const onPauseRef = useRef(onPauseLecture);
  const onResumeRef = useRef(onResumeLecture);
  const onFallbackToTextRef = useRef(onFallbackToText);
  const getLiveContextRef = useRef(getLiveContext);
  const onPersistRef = useRef(onPersistDetour);

  useEffect(() => {
    modeRef.current = mode;
    snapshotRef.current = snapshot;
    activeBeatRef.current = {
      index: activeSectionIndex,
      title: activeSection?.title || `Beat ${activeSectionIndex + 1}`,
      anchorPage: activeSection?.pageAnchor || scope?.startPage || 1,
      offsetMs: activeOffsetMs,
      playbackGeneration,
      activeTargetId,
      revealedMarkIds,
      pendingQuestionCueKey,
      cameraOwnedByUser,
    };
    onPauseRef.current = onPauseLecture;
    onResumeRef.current = onResumeLecture;
    onFallbackToTextRef.current = onFallbackToText;
    getLiveContextRef.current = getLiveContext;
    onPersistRef.current = onPersistDetour;
  });

  const clearSnapshot = useCallback(() => {
    snapshotRef.current = null;
    setSnapshot(null);
  }, []);

  const endLiveInterruption = useCallback(
    async (shouldResume = true) => {
      const currentMode = modeRef.current;
      if (currentMode === "inactive") return;

      const closingGen = bridgeGenerationRef.current;
      bridgeGenerationRef.current += 1;
      const shouldPersist = persistedForGenRef.current !== closingGen;
      persistedForGenRef.current = closingGen;

      const messages = voice?.messages || [];
      const newMessages = messages.slice(startMsgCountRef.current);
      const userMsgs = newMessages.filter((m) => m.role === "user" && m.text.trim());
      const mentorMsgs = newMessages.filter((m) => m.role === "mentor" && m.text.trim());

      const userQuestion =
        userMsgs[userMsgs.length - 1]?.text.trim() || "Live voice question";
      const mentorReply = mentorMsgs.map((m) => m.text.trim()).join("\n").trim();

      const savedSnapshot = snapshotRef.current;
      voice?.flushOutputAudio();
      voice?.disconnect();

      modeRef.current = "inactive";
      setMode("inactive");
      setThinkingPausePrompt(false);

      if (!savedSnapshot?.pendingQuestionCueKey) {
        snapshotRef.current = null;
        setSnapshot(null);
      }

      if (shouldPersist && mentorReply) {
        await onPersistRef.current(activeBeatRef.current.index, userQuestion, {
          title: `Live Q&A · ${activeBeatRef.current.title}`.slice(0, 140),
          summary: mentorReply.slice(0, 1800),
        });
      }

      if (shouldResume) {
        if (savedSnapshot && savedSnapshot.sectionIndex === activeBeatRef.current.index) {
          const cues = activeSection?.teachingCues || [];
          const nextCue = cues[savedSnapshot.cueIndex + 1];
          const outcome = classifyDetourOutcome({
            question: userQuestion,
            reply: mentorReply,
            nextCueText: nextCue?.spokenText,
          });
          const resumeOffsetMs =
            outcome.skipNextCueIfAlreadyAnswered && nextCue
              ? cues[savedSnapshot.cueIndex + 2]?.startMs ?? nextCue.endMs
              : savedSnapshot.clauseResumeOffsetMs;
          onResumeRef.current(resumeOffsetMs);
        } else {
          onResumeRef.current(undefined);
        }
      }
    },
    [voice, activeSection]
  );

  const startLiveInterruption = useCallback(async (): Promise<boolean> => {
    onPauseRef.current();

    if (!voice || !sessionId) {
      setMode("fallback_text");
      onFallbackToTextRef.current?.();
      return false;
    }

    // Bump generation so stale async completions from prior attempts are ignored
    const myGen = ++bridgeGenerationRef.current;
    const pinnedVoice = resolveProfessorVoiceId(voiceId);

    const cues = activeSection?.teachingCues || [];
    const offset = activeBeatRef.current.offsetMs;
    const clauseResumeMs = computeClauseResumeOffsetMs(
      cues,
      offset,
      activeSection?.cueAnchorMap
    );
    let activeCueIdx = 0;
    for (let i = 0; i < cues.length; i++) {
      if (cues[i].startMs <= offset) activeCueIdx = i;
      else break;
    }
    const activeCue = cues[activeCueIdx];
    const liveCtx = getLiveContextRef.current?.();
    const resolvedRevealedMarkIds =
      liveCtx?.revealedMarkIds && liveCtx.revealedMarkIds.length > 0
        ? [...liveCtx.revealedMarkIds]
        : [...activeBeatRef.current.revealedMarkIds];
    const resolvedActiveTargetId =
      liveCtx?.activeTargetId !== undefined
        ? liveCtx.activeTargetId
        : activeBeatRef.current.activeTargetId;
    const resolvedSourcePage =
      liveCtx?.sourcePage !== undefined
        ? liveCtx.sourcePage
        : activeBeatRef.current.anchorPage;
    const resolvedSourceQuote =
      liveCtx?.sourceQuote !== undefined
        ? liveCtx.sourceQuote
        : activeCue?.pdfQuote || null;

    const nextSnapshot: DetourSnapshot = {
      id: `snap-${sessionId}-${myGen}`,
      sessionId,
      playbackGeneration: activeBeatRef.current.playbackGeneration,
      sectionIndex: activeSectionIndex,
      cueId: activeCue?.id ?? null,
      cueIndex: activeCueIdx,
      lastHeardOffsetMs: offset,
      clauseResumeOffsetMs: clauseResumeMs,
      lastHeardText: activeCue?.spokenText || activeSection?.explanationCard?.summary || "",
      revealedMarkIds: resolvedRevealedMarkIds,
      activeTargetId: resolvedActiveTargetId,
      pendingQuestionCueKey: activeBeatRef.current.pendingQuestionCueKey,
      cameraOwnedByUser: activeBeatRef.current.cameraOwnedByUser,
      sourcePage: resolvedSourcePage,
      sourceQuote: resolvedSourceQuote,
      createdAtMs: Date.now(),
    };
    snapshotRef.current = nextSnapshot;
    setSnapshot(nextSnapshot);
    setThinkingPausePrompt(false);

    startMsgCountRef.current = voice.messages.length;
    setMode("connecting");
    modeRef.current = "connecting";

    // Pre-pass pinned voice + Lecturer live-token endpoint so detours connect directly in <1.5s
    const lecturerTokenEndpoint = `/api/lecturer/sessions/${encodeURIComponent(sessionId)}/live-token`;
    const ok = await voice.connectWithOptions({
      voiceNameOverride: pinnedVoice,
      forceFreshToken: voice.voiceName !== pinnedVoice,
      customTokenEndpoint: lecturerTokenEndpoint,
      customTokenBody: {
        language,
        isMicMuted: false,
      },
    });

    // Discard stale completion if cancelled/stopped or interrupted again while connecting
    if (bridgeGenerationRef.current !== myGen) {
      if (ok) voice.disconnect();
      return false;
    }

    if (!ok) {
      modeRef.current = "fallback_text";
      setMode("fallback_text");
      onFallbackToTextRef.current?.();
      return false;
    }

    modeRef.current = "live";
    setMode("live");

    // Inject context silently (turnComplete: false) — never spoken or pushed as a student message
    const silentContext = buildSilentLecturerContextPayload({
      sectionIndex: activeSectionIndex,
      beatTitle: activeBeatRef.current.title,
      scope,
      anchorPage: activeBeatRef.current.anchorPage,
      lastHeardClaim: nextSnapshot.lastHeardText,
      openQuestion: activeCue?.socraticCheckIn?.prompt,
      activeTargetId: nextSnapshot.activeTargetId,
      verifiedSourceIds: activeCue?.evidenceIds,
      language,
    });
    voice.sendSilentContextUpdate(silentContext);

    return true;
  }, [voice, sessionId, voiceId, language, activeSection, activeSectionIndex, scope]);

  const interruptCurrentReply = useCallback(() => {
    voice?.flushOutputAudio();
  }, [voice]);

  const dismissThinkingPrompt = useCallback(() => {
    setThinkingPausePrompt(false);
  }, []);

  const clearFallback = useCallback(() => {
    setMode("inactive");
  }, []);

  const getLiveAudioLevels = useCallback(() => {
    if (!voice) {
      return { inputRms: 0, outputRms: 0, mouthOpen: 0 };
    }
    return voice.getAudioLevels();
  }, [voice]);

  // Pre-warm direct voice token while lecture is active so raising a hand connects fast
  useEffect(() => {
    if (!sessionId || !voice || mode !== "inactive") return;
    voice.prefetchToken();
  }, [sessionId, voice, mode]);

  // Non-destructive thinking-pause prompt instead of terminating a thoughtful pause
  useEffect(() => {
    if (!professorVoiceV2) return;
    if (mode !== "live" || !voice || voice.status !== "listening") return;
    const timer = window.setTimeout(() => {
      if (modeRef.current === "live") {
        setThinkingPausePrompt(true);
      }
    }, THINKING_PAUSE_PROMPT_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [professorVoiceV2, mode, voice, voice?.status, voice?.messages.length]);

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
        voice?.flushOutputAudio();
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
    activeTransport: voice?.activeTransport ?? "direct",
    confirmedVoiceName: voice?.confirmedVoiceName || resolveProfessorVoiceId(voiceId),
    thinkingPausePrompt: professorVoiceV2 ? thinkingPausePrompt : false,
    dismissThinkingPrompt,
    snapshot,
    clearSnapshot,
    getLiveAudioLevels,
    interruptCurrentReply,
    startLiveInterruption,
    endLiveInterruption,
    clearFallback,
  };
}
