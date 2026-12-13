"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { warmLessonAudioContext } from "@/hooks/useLessonAudioEngine";
import { useLiveVoice } from "@/hooks/useLiveVoice";
import type { StudyLanguage } from "@/lib/language";
import {
  formatPrewarmedManifest,
  LECTURER_DIRECTOR_TOOL_DECLARATIONS,
  materializeArtifactFromToolCall,
} from "@/lib/lecturer/live-director";
import { DEFAULT_LIVE_VOICE } from "@/lib/voice-config";
import type { InkStroke } from "@/lib/board/prng-sketch";
import type { BeatVectorData } from "@/types/whiteboard-video";
import type {
  DoctorMood,
  LectureOutlineItem,
  LectureScope,
  LectureSessionDTO,
  LecturerPermissions,
  LecturerStageMode,
  LiveCanvasArtifact,
  PrewarmedAssetBank,
} from "@/types/lecturer";

export type LecturerPhase = "idle" | "bootstrapping" | "live" | "error";

export interface LecturerBillingError {
  code?: "FREE_TRIAL_EXHAUSTED" | "INSUFFICIENT_CREDITS";
  message: string;
}

export interface PendingStudyPrompt {
  id: string;
  action: "flip_page" | "pin_note";
  pageNumber: number;
  noteText?: string;
  quote?: string;
}

const PERMS_STORAGE_KEY = "ascleon_lecturer_permissions_v1";

function loadInitialPermissions(): LecturerPermissions {
  if (typeof window === "undefined") {
    return { syncPdfPages: true, allowAiAnnotations: true };
  }
  try {
    const raw = window.localStorage.getItem(PERMS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LecturerPermissions>;
      return {
        syncPdfPages:
          typeof parsed.syncPdfPages === "boolean" ? parsed.syncPdfPages : true,
        allowAiAnnotations:
          typeof parsed.allowAiAnnotations === "boolean"
            ? parsed.allowAiAnnotations
            : true,
      };
    }
  } catch {
    // Ignore storage errors
  }
  return { syncPdfPages: true, allowAiAnnotations: true };
}

export function useLecturerSession(language: StudyLanguage, voiceId = DEFAULT_LIVE_VOICE) {
  const {
    bookId,
    bookTitle,
    currentPage,
    onNavigateToPage,
    pdfViewerRef,
    setActiveLectureSessionId,
    lecturerViewport,
    addAnnotation,
  } = useStudyWorkspace();

  const [phase, setPhase] = useState<LecturerPhase>("idle");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [scope, setScope] = useState<LectureScope | null>(null);
  const [stageMode, setStageModeState] = useState<LecturerStageMode>("doctor_focus");
  const [isDoctorSpotlight, setIsDoctorSpotlight] = useState(false);
  const [doctorMood, setDoctorMood] = useState<DoctorMood>("explaining");
  const [outline, setOutline] = useState<LectureOutlineItem[]>([]);
  const [activeBeatIndex, setActiveBeatIndex] = useState(0);
  const [canvasItems, setCanvasItems] = useState<LiveCanvasArtifact[]>([]);
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<LecturerPermissions>(loadInitialPermissions);
  const [isPaused, setIsPaused] = useState(false);
  const [awaitingQuizAnswer, setAwaitingQuizAnswer] = useState(false);
  const [isLectureComplete, setIsLectureComplete] = useState(false);
  const [isFollowing, setIsFollowing] = useState(true);
  const [isTextDetourOpen, setIsTextDetourOpen] = useState(false);
  const [isUserNoteOpen, setIsUserNoteOpen] = useState(false);
  const [pendingStudyPrompt, setPendingStudyPrompt] = useState<PendingStudyPrompt | null>(null);
  const [billingError, setBillingError] = useState<LecturerBillingError | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const lifecycleRef = useRef(0);
  const prewarmedBankRef = useRef<PrewarmedAssetBank | null>(null);
  const continueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startWatchdogTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingContextQueueRef = useRef<string[]>([]);
  const turnsSinceLastVisualRef = useRef(0);
  const lastAiNoteAtRef = useRef(0);


  const sessionIdRef = useRef<string | null>(null);
  const permissionsRef = useRef(permissions);
  const isPausedRef = useRef(isPaused);
  const awaitingQuizRef = useRef(awaitingQuizAnswer);
  const isCompleteRef = useRef(isLectureComplete);
  const phaseRef = useRef(phase);
  const canvasItemsRef = useRef(canvasItems);
  const stageModeRef = useRef(stageMode);
  const currentPageRef = useRef(currentPage);

  useEffect(() => {
    sessionIdRef.current = sessionId;
    permissionsRef.current = permissions;
    isPausedRef.current = isPaused;
    awaitingQuizRef.current = awaitingQuizAnswer;
    isCompleteRef.current = isLectureComplete;
    phaseRef.current = phase;
    canvasItemsRef.current = canvasItems;
    stageModeRef.current = stageMode;
    currentPageRef.current = currentPage;
  }, [
    sessionId,
    permissions,
    isPaused,
    awaitingQuizAnswer,
    isLectureComplete,
    phase,
    canvasItems,
    stageMode,
    currentPage,
  ]);

  const extraDeclarations = useMemo(
    () =>
      LECTURER_DIRECTOR_TOOL_DECLARATIONS as ReadonlyArray<Record<string, unknown>>,
    []
  );

  const allTokenEndpointBody = useMemo(
    () => ({
      voiceName: voiceId,
      language,
      permissions,
    }),
    [voiceId, language, permissions]
  );

  const liveVoiceRef = useRef<ReturnType<typeof useLiveVoice> | null>(null);

  const cancelContinueTimer = useCallback(() => {
    if (continueTimerRef.current) {
      clearTimeout(continueTimerRef.current);
      continueTimerRef.current = null;
    }
  }, []);

  const cancelStartWatchdog = useCallback(() => {
    if (startWatchdogTimerRef.current) {
      clearTimeout(startWatchdogTimerRef.current);
      startWatchdogTimerRef.current = null;
    }
  }, []);

  const queueSilentContext = useCallback((memo: string) => {
    const clean = memo.trim();
    if (!clean) return;
    pendingContextQueueRef.current.push(clean);
    if (pendingContextQueueRef.current.length > 6) {
      pendingContextQueueRef.current.shift();
    }
  }, []);

  // Only audible playback proves the lecturer started. Tools can arrive in silence.
  const watchPlayback = useCallback((retry: boolean) => {
    cancelStartWatchdog();
    const check = () => {
      startWatchdogTimerRef.current = null;
      const voice = liveVoiceRef.current;
      if (!voice || phaseRef.current !== "live" || isPausedRef.current ||
          awaitingQuizRef.current || isCompleteRef.current || !voice.isConnected) return;
      if (retry && voice.status === "listening") {
        retry = false;
        voice.sendDirectorCue("[DIRECTOR_RESUME_LECTURE]: Speak the next explanation aloud now.");
        startWatchdogTimerRef.current = setTimeout(check, 16000);
      } else if (voice.status !== "reconnecting") voice.failPlayback();
    };
    startWatchdogTimerRef.current = setTimeout(check, retry ? 12000 : 20000);
  }, [cancelStartWatchdog]);

  const sendCueWithContext = useCallback((cue: string) => {
    const queued = pendingContextQueueRef.current.splice(0);
    const fullMessage =
      queued.length > 0 ? `${queued.join("\n\n")}\n\n${cue}` : cue;
    watchPlayback(true);
    return liveVoiceRef.current?.sendDirectorCue(fullMessage) ?? false;
  }, [watchPlayback]);

  const setUserStageMode = useCallback((nextMode: LecturerStageMode) => {
    setStageModeState(nextMode);
    if (nextMode === "doctor_focus") {
      setIsDoctorSpotlight(false);
    }
  }, []);

  const triggerAsyncVisualGeneration = useCallback(
    async (targetSessionId: string, artifactId: string, sketchPrompt: string) => {
      try {
        const res = await fetch(
          `/api/lecturer/sessions/${encodeURIComponent(targetSessionId)}/generate-visual`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ artifactId, sketchPrompt }),
          }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (sessionIdRef.current !== targetSessionId) return;
        if (data?.vectorData) {
          setCanvasItems((prev) =>
            prev.map((item) =>
              item.id === artifactId
                ? {
                    ...item,
                    vectorData: data.vectorData as BeatVectorData,
                    status: "ready",
                  }
                : item
            )
          );
        }
      } catch {
        if (sessionIdRef.current !== targetSessionId) return;
        setCanvasItems((prev) =>
          prev.map((item) =>
            item.id === artifactId ? { ...item, status: "ready" } : item
          )
        );
      }
    },
    []
  );

  const handleCustomToolCall = useCallback(
    async (call: {
      id: string;
      name: string;
      args: Record<string, unknown>;
    }): Promise<{
      __scheduling: "SILENT" | "WHEN_IDLE" | "INTERRUPT";
      output: Record<string, unknown>;
    } | null> => {
      if (isPausedRef.current) return { __scheduling: "SILENT", output: { paused: true } };
      const { name, args } = call;

      if (name === "set_lecturer_stage") {
        const requestedMode =
          args.mode === "canvas_focus" ? "canvas_focus" : "doctor_focus";
        if (typeof args.mood === "string") {
          setDoctorMood(args.mood as DoctorMood);
        }

        // Preserve Canvas visibility once visuals exist; spotlight Dr. Ascleon PiP instead of hiding cards
        if (requestedMode === "doctor_focus" && canvasItemsRef.current.length > 0) {
          setIsDoctorSpotlight(true);
          return {
            __scheduling: "SILENT",
            output: {
              ok: true,
              stageMode: "canvas_focus",
              spotlight: true,
            },
          };
        }

        setIsDoctorSpotlight(false);
        setStageModeState(requestedMode);
        return {
          __scheduling: "SILENT",
          output: {
            ok: true,
            stageMode: requestedMode,
          },
        };
      }

      if (name === "mark_lecture_progress") {
        const rawBeat = Number(args.beatIndex);
        if (Number.isFinite(rawBeat) && rawBeat >= 0) {
          setActiveBeatIndex(Math.round(rawBeat));
        }
        if (args.isLectureComplete === true) {
          setIsLectureComplete(true);
        }
        return {
          __scheduling: "SILENT",
          output: { ok: true },
        };
      }

      if (name === "control_source_study") {
        const action = args.action === "pin_note" ? "pin_note" : "flip_page";
        const rawPage = Number(args.pageNumber);
        const pageNumber =
          Number.isFinite(rawPage) && rawPage >= 1
            ? Math.round(rawPage)
            : currentPageRef.current;
        const noteText =
          typeof args.noteText === "string" ? args.noteText.trim() : "";
        const quote = typeof args.quote === "string" ? args.quote.trim() : "";

        if (action === "flip_page") {
          if (permissionsRef.current.syncPdfPages) {
            pdfViewerRef.current?.jumpToPage(pageNumber);
            onNavigateToPage(pageNumber);
            return {
              __scheduling: "SILENT",
              output: { ok: true, applied: true, pageNumber },
            };
          }
          setPendingStudyPrompt({
            id: `prompt-${Date.now()}`,
            action: "flip_page",
            pageNumber,
          });
          return {
            __scheduling: "SILENT",
            output: {
              ok: true,
              applied: false,
              requiresPermission: true,
              message: `Offered 1-click jump reminder for page ${pageNumber}.`,
            },
          };
        }

        if (permissionsRef.current.allowAiAnnotations && noteText) {
          lastAiNoteAtRef.current = Date.now();
          const saved = await addAnnotation({
            anchorType: "pdf_page",
            pageNumber,
            quote: quote || undefined,
            content: noteText,
            author: "ai",
            lectureSessionId: sessionIdRef.current || undefined,
          });
          return {
            __scheduling: "SILENT",
            output: { ok: Boolean(saved), pinned: Boolean(saved), pageNumber },
          };
        }

        setPendingStudyPrompt({
          id: `prompt-${Date.now()}`,
          action: "pin_note",
          pageNumber,
          noteText: noteText || quote || `Important exam pearl on p. ${pageNumber}`,
          quote: quote || undefined,
        });
        return {
          __scheduling: "SILENT",
          output: {
            ok: true,
            pinned: false,
            requiresPermission: true,
            message: `Displayed smart note reminder for page ${pageNumber} so user can approve or edit.`,
          },
        };
      }

      if (
        name === "present_whiteboard" ||
        name === "present_clinical_card" ||
        name === "present_infographic_chart" ||
        name === "present_visual_illustration" ||
        name === "present_checkpoint_quiz"
      ) {
        const rawArtifact = materializeArtifactFromToolCall(
          name,
          args,
          prewarmedBankRef.current
        );
        if (!rawArtifact) {
          return {
            __scheduling: "SILENT",
            output: { ok: false, error: "Could not materialize visual artifact." },
          };
        }

        // Prevent duplicate prewarmed assetIds from overwriting earlier items on the Canvas
        const existingId = canvasItemsRef.current.some(
          (p) => p.id === rawArtifact.id
        );
        const artifact: LiveCanvasArtifact = existingId
          ? {
              ...rawArtifact,
              id: `${rawArtifact.id}-${Date.now().toString(36).slice(-4)}`,
            }
          : rawArtifact;

        turnsSinceLastVisualRef.current = 0;
        setIsDoctorSpotlight(false);
        setCanvasItems((prev) => [...prev, artifact]);
        setActiveArtifactId(artifact.id);
        setStageModeState("canvas_focus");

        if (name === "present_whiteboard") setDoctorMood("drawing");
        else if (name === "present_checkpoint_quiz") {
          setDoctorMood("questioning");
          setAwaitingQuizAnswer(true);
        } else {
          setDoctorMood("explaining");
        }

        // Auto-sync Source Study PDF page (or show non-blocking jump prompt)
        const targetPage = artifact.pageAnchor;
        if (
          typeof targetPage === "number" &&
          targetPage >= 1 &&
          targetPage !== currentPageRef.current
        ) {
          if (permissionsRef.current.syncPdfPages) {
            pdfViewerRef.current?.jumpToPage(targetPage);
            onNavigateToPage(targetPage);
          } else {
            setPendingStudyPrompt((prev) =>
              prev || {
                id: `prompt-${Date.now()}`,
                action: "flip_page",
                pageNumber: targetPage,
              }
            );
          }
        }

        // Auto-pin high-yield pearl cards onto Source Study when AI note permission is granted
        if (
          artifact.kind === "clinical_card" &&
          (artifact.cardVariant === "pearl" || !lastAiNoteAtRef.current) &&
          permissionsRef.current.allowAiAnnotations &&
          artifact.summary &&
          Date.now() - lastAiNoteAtRef.current > 20_000
        ) {
          lastAiNoteAtRef.current = Date.now();
          void addAnnotation({
            anchorType: "pdf_page",
            pageNumber: artifact.pageAnchor || currentPageRef.current,
            quote: artifact.title,
            content: artifact.summary,
            author: "ai",
            lectureSessionId: sessionIdRef.current || undefined,
          });
        }

        if (
          artifact.kind === "visual_sketch" &&
          artifact.status === "loading" &&
          artifact.sketchPrompt &&
          sessionIdRef.current
        ) {
          void triggerAsyncVisualGeneration(
            sessionIdRef.current,
            artifact.id,
            artifact.sketchPrompt
          );
        }

        return {
          __scheduling: "SILENT",
          output: {
            ok: true,
            displayedArtifactId: artifact.id,
            kind: artifact.kind,
            stageMode: "canvas_focus",
          },
        };
      }

      return null;
    },
    [
      addAnnotation,
      onNavigateToPage,
      pdfViewerRef,
      triggerAsyncVisualGeneration,
    ]
  );

  const handleTurnDrain = useCallback(() => {
    cancelStartWatchdog();
    cancelContinueTimer();
    if (
      phaseRef.current !== "live" ||
      isPausedRef.current ||
      awaitingQuizRef.current ||
      isCompleteRef.current
    ) {
      return;
    }

    turnsSinceLastVisualRef.current += 1;

    continueTimerRef.current = setTimeout(() => {
      continueTimerRef.current = null;
      const lv = liveVoiceRef.current;
      if (
        !lv ||
        phaseRef.current !== "live" ||
        isPausedRef.current ||
        awaitingQuizRef.current ||
        isCompleteRef.current
      ) {
        return;
      }
      if (lv.status === "listening") {
        const needsVisual =
          canvasItemsRef.current.length === 0 ||
          turnsSinceLastVisualRef.current >= 2;
        const syncNoteHint = permissionsRef.current.allowAiAnnotations
          ? " Also pin a concise high-yield pearl via control_source_study if you haven't recently."
          : "";
        const cue = needsVisual
          ? `[DIRECTOR_CONTINUE_LECTURE]: Now project your next visual teaching board (present_whiteboard, present_clinical_card, present_infographic_chart, present_visual_illustration, or present_checkpoint_quiz) onto the Canvas as you explain the mechanism or clinical criteria.${syncNoteHint}`
          : `[DIRECTOR_CONTINUE_LECTURE]: Proceed smoothly to the next teaching point or visual demonstration in this lecture.${syncNoteHint}`;
        sendCueWithContext(cue);
      }
    }, liveVoiceRef.current?.isMuted ? 220 : 1100);
  }, [cancelContinueTimer, cancelStartWatchdog, sendCueWithContext]);

  const handleUserSpeechTurn = useCallback(() => {
    cancelContinueTimer();
    watchPlayback(true);
    if (awaitingQuizRef.current) {
      setAwaitingQuizAnswer(false);
    }
  }, [cancelContinueTimer, watchPlayback]);

  const liveVoice = useLiveVoice({
    bookId,
    bookTitle,
    pageNumber: currentPage,
    pageText: "",
    language,
    voiceName: voiceId,
    teachingMode: "lecture",
    isOutputMuted: isPaused,
    customTokenEndpoint: sessionId
      ? `/api/lecturer/sessions/${encodeURIComponent(sessionId)}/live-token`
      : undefined,
    customTokenBody: allTokenEndpointBody,
    extraToolDeclarations: extraDeclarations,
    onCustomToolCall: handleCustomToolCall,
    onNavigateToPage,
    allowMicFallback: true,
    lecturerEvents: {
      onPlayback: () => { cancelContinueTimer(); watchPlayback(false); },
      onSpeech: handleUserSpeechTurn,
      onReconnect: (queued) => {
        if (phaseRef.current !== "live" || isPausedRef.current || isCompleteRef.current || awaitingQuizRef.current) return;
        if (queued) watchPlayback(true);
        else sendCueWithContext("[DIRECTOR_RESUME_LECTURE]: Resume from your last teaching point.");
      },
      onExclusive: () => {
        if (phaseRef.current !== "live") return;
        isPausedRef.current = true;
        setIsPaused(true);
        cancelStartWatchdog();
        cancelContinueTimer();
        liveVoiceRef.current?.flushOutputAudio();
        if (!liveVoiceRef.current?.isMuted) liveVoiceRef.current?.toggleMute();
      },
    },
    onTurnDrain: handleTurnDrain,
    onUserSpeechTurn: handleUserSpeechTurn,
  });

  useEffect(() => {
    liveVoiceRef.current = liveVoice;
  }, [liveVoice]);

  const flushSessionState = useCallback(
    async (keepalive = false) => {
      const sid = sessionIdRef.current;
      if (!sid) return;
      try {
        await fetch(`/api/lecturer/sessions/${encodeURIComponent(sid)}/state`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          keepalive,
          body: JSON.stringify({
            currentSectionIndex: activeBeatIndex,
            viewport: lecturerViewport,
            permissions: permissionsRef.current,
            stageMode: stageModeRef.current,
            canvasItems: canvasItemsRef.current,
            status: isCompleteRef.current ? "completed" : "active",
          }),
        });
      } catch {
        // Best-effort persistence
      }
    },
    [activeBeatIndex, lecturerViewport]
  );

  // Debounced state persistence (300ms so cards/drawings survive fast tab switches)
  useEffect(() => {
    if (!sessionId || phase !== "live") return;
    if (stateSyncTimerRef.current) clearTimeout(stateSyncTimerRef.current);
    stateSyncTimerRef.current = setTimeout(() => {
      void flushSessionState(false);
    }, 300);
    return () => {
      if (stateSyncTimerRef.current) clearTimeout(stateSyncTimerRef.current);
    };
  }, [
    sessionId,
    phase,
    canvasItems,
    stageMode,
    permissions,
    activeBeatIndex,
    lecturerViewport,
    flushSessionState,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      // Invalidate the latest attempt, not the generation at mount.
      lifecycleRef.current += 1;
      cancelContinueTimer();
      cancelStartWatchdog();
      liveVoiceRef.current?.disconnect();
      void flushSessionState(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const triggerBackgroundPrewarm = useCallback(
    async (targetSessionId: string) => {
      try {
        const res = await fetch(
          `/api/lecturer/sessions/${encodeURIComponent(targetSessionId)}/prewarm`,
          { method: "POST" }
        );
        if (!res.ok) return;
        const data = await res.json();
        const bank = data?.prewarmedAssets as PrewarmedAssetBank | undefined;
        if (bank && sessionIdRef.current === targetSessionId) {
          prewarmedBankRef.current = bank;
          if (Array.isArray(bank.roadmap) && bank.roadmap.length > 0) {
            setOutline(bank.roadmap);
          }
          queueSilentContext(
            `[SILENT ASSET BANK READY]\n${formatPrewarmedManifest(bank)}`
          );
        }
      } catch {
        // Ad-hoc tool materialization works even without prewarm
      }
    },
    [queueSilentContext]
  );

  const startSession = useCallback(
    async (requestedScope?: LectureScope, initialPermissions?: LecturerPermissions) => {
      const lifecycle = ++lifecycleRef.current;
      warmLessonAudioContext();
      cancelContinueTimer();
      cancelStartWatchdog();
      liveVoiceRef.current?.resetSession();
      liveVoiceRef.current?.primeOutputAudio();

      sessionIdRef.current = null;
      pendingContextQueueRef.current = [];
      turnsSinceLastVisualRef.current = 0;
      lastAiNoteAtRef.current = 0;


      setSessionId(null);
      setPhase("bootstrapping");
      phaseRef.current = "bootstrapping";
      setBillingError(null);
      setErrorMessage(null);
      setPendingStudyPrompt(null);
      setIsPaused(false);
      setAwaitingQuizAnswer(false);
      setIsLectureComplete(false);
      setIsDoctorSpotlight(false);
      prewarmedBankRef.current = null;

      const resolvedPermissions = initialPermissions || permissionsRef.current;
      setPermissions(resolvedPermissions);
      permissionsRef.current = resolvedPermissions;
      try {
        window.localStorage.setItem(
          PERMS_STORAGE_KEY,
          JSON.stringify(resolvedPermissions)
        );
      } catch {
        // Ignore storage errors
      }

      try {
        const res = await fetch("/api/lecturer/sessions", {
          signal: AbortSignal.timeout(25_000),
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookId,
            scope: requestedScope,
            currentPage: currentPageRef.current,
            language,
            voiceId,
            mode: "live",
            permissions: resolvedPermissions,
          }),
        });

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          if (lifecycle !== lifecycleRef.current) return;
          liveVoiceRef.current?.disconnect();
          if (res.status === 402 || res.status === 403) {
            setBillingError({
              code: errJson.errorCode,
              message: errJson.error || "Quota limit reached for AI Lecturer.",
            });
          } else {
            setErrorMessage(errJson.error || "Could not start AI Lecture.");
          }
          setPhase("error");
          phaseRef.current = "error";
          return;
        }

        const data = await res.json();
        if (lifecycle !== lifecycleRef.current) return;
        const sessionDto = data.session as LectureSessionDTO | undefined;
        if (!sessionDto?._id) {
          throw new Error("Invalid lecture session returned from server.");
        }

        const priorItems = Array.isArray(sessionDto.canvasItems)
          ? sessionDto.canvasItems
          : [];
        const initialStage: LecturerStageMode =
          priorItems.length > 0 ? "canvas_focus" : sessionDto.stageMode || "doctor_focus";

        sessionIdRef.current = sessionDto._id;
        setSessionId(sessionDto._id);
        setActiveLectureSessionId(sessionDto._id);
        setScope(sessionDto.scope);
        setOutline(sessionDto.outline || []);
        setCanvasItems(priorItems);
        canvasItemsRef.current = priorItems;
        setStageModeState(initialStage);
        stageModeRef.current = initialStage;
        setDoctorMood("explaining");
        if (sessionDto.prewarmedAssets) {
          prewarmedBankRef.current = sessionDto.prewarmedAssets;
        }

        // Kick off background prewarm in parallel with live WebSocket connect
        void triggerBackgroundPrewarm(sessionDto._id);

        const ok = await liveVoiceRef.current?.connect({
          customTokenEndpoint: `/api/lecturer/sessions/${encodeURIComponent(
            sessionDto._id
          )}/live-token`,
          customTokenBody: {
            voiceName: voiceId,
            language,
            permissions: resolvedPermissions,
          },
          forceFreshToken: true,
        });

        if (lifecycle !== lifecycleRef.current) return;
        if (!ok) {
          setErrorMessage(
            liveVoiceRef.current?.getLastError() ||
              "Could not connect live audio to Dr. Ascleon."
          );
          setPhase("error");
          phaseRef.current = "error";
          return;
        }

        phaseRef.current = "live";
        setPhase("live");

        const topicTitle = sessionDto.scope.topicTitle || bookTitle;
        if (priorItems.length > 0) {
          sendCueWithContext(
            `[DIRECTOR_RESUME_LECTURE]: Welcome the student back briefly and continue teaching "${topicTitle}" seamlessly (${priorItems.length} visual(s) already on canvas).`
          );
        } else {
          sendCueWithContext(
            `[DIRECTOR_START_LECTURE]: Greet the student warmly in doctor_focus mode and deliver your voice-only opening introduction explaining what "${topicTitle}" is really about before projecting any canvas visuals.`
          );
        }

      } catch (err) {
        if (lifecycle !== lifecycleRef.current) return;
        liveVoiceRef.current?.disconnect();
        setErrorMessage(err instanceof Error ? err.message : "Failed to start lecture");
        setPhase("error");
        phaseRef.current = "error";
      }
    },
    [
      bookId,
      bookTitle,
      cancelContinueTimer,
      cancelStartWatchdog,
      language,
      sendCueWithContext,
      setActiveLectureSessionId,
      triggerBackgroundPrewarm,
      voiceId,
    ]
  );

  const reconnectLiveVoice = useCallback(async () => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    liveVoiceRef.current?.primeOutputAudio();
    const ok = await liveVoiceRef.current?.connect({
      customTokenEndpoint: `/api/lecturer/sessions/${encodeURIComponent(sid)}/live-token`,
      customTokenBody: {
        voiceName: voiceId,
        language,
        permissions: permissionsRef.current,
      },
      forceFreshToken: true,
    });
    if (ok) {
      setErrorMessage(null);
      setPhase("live");
      phaseRef.current = "live";
      sendCueWithContext(
        "[DIRECTOR_RESUME_LECTURE]: Connection restored. Continue explaining smoothly right from where you paused."
      );
    }
  }, [language, sendCueWithContext, voiceId]);

  const togglePause = useCallback(() => {
    const next = !isPausedRef.current;
    isPausedRef.current = next;
    setIsPaused(next);
    cancelContinueTimer();
    cancelStartWatchdog();
    if (next) liveVoiceRef.current?.flushOutputAudio();
    else {
      window.dispatchEvent(new CustomEvent("ascleon:audio-exclusive", { detail: { source: "live-voice", lecturer: true } }));
      sendCueWithContext("[DIRECTOR_RESUME_FROM_PAUSE]: Continue explaining from where you paused.");
    }
  }, [cancelContinueTimer, cancelStartWatchdog, sendCueWithContext]);

  const askTypedQuestion = useCallback(
    (question: string) => {
      const clean = question.trim();
      if (!clean) return;
      cancelContinueTimer();
      setIsPaused(false);
      setAwaitingQuizAnswer(false);
      setIsTextDetourOpen(false);
      setDoctorMood("explaining");
      liveVoiceRef.current?.flushOutputAudio();
      const queued = pendingContextQueueRef.current.splice(0);
      const payload = queued.length > 0 ? `${queued.join("\n\n")}\n\n${clean}` : clean;
      watchPlayback(true);
      liveVoiceRef.current?.sendTextMessage(payload);
    },
    [cancelContinueTimer, watchPlayback]
  );

  const handleQuizAnswer = useCallback(
    (artifactId: string, selectedIndex: number, isCorrect: boolean, optionText: string) => {
      cancelContinueTimer();
      setAwaitingQuizAnswer(false);
      setCanvasItems((prev) =>
        prev.map((item) =>
          item.id === artifactId ? { ...item, answeredIndex: selectedIndex } : item
        )
      );
      setDoctorMood(isCorrect ? "emphasizing" : "explaining");
      sendCueWithContext(
        `[STUDENT_ANSWERED_QUIZ]: Student chose "${optionText}" (${
          isCorrect ? "CORRECT" : "INCORRECT"
        }). Acknowledge their answer warmly, explain why briefly, and advance the lecture.`
      );
    },
    [cancelContinueTimer, sendCueWithContext]
  );

  const updatePermissions = useCallback(
    (patch: Partial<LecturerPermissions>) => {
      setPermissions((prev) => {
        const next = { ...prev, ...patch };
        permissionsRef.current = next;
        try {
          window.localStorage.setItem(PERMS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
        queueSilentContext(
          `[PERMISSION UPDATE]: syncPdfPages=${next.syncPdfPages ? "GRANTED" : "OFF"}, allowAiAnnotations=${
            next.allowAiAnnotations ? "GRANTED" : "OFF"
          }.`
        );
        return next;
      });
    },
    [queueSilentContext]
  );

  const approvePendingStudyPrompt = useCallback(
    async (alwaysAllow = false) => {
      const prompt = pendingStudyPrompt;
      if (!prompt) return;
      setPendingStudyPrompt(null);

      if (prompt.action === "flip_page") {
        if (alwaysAllow) {
          updatePermissions({ syncPdfPages: true });
        }
        pdfViewerRef.current?.jumpToPage(prompt.pageNumber);
        onNavigateToPage(prompt.pageNumber);
      } else {
        if (alwaysAllow) {
          updatePermissions({ allowAiAnnotations: true });
        }
        await addAnnotation({
          anchorType: "pdf_page",
          pageNumber: prompt.pageNumber,
          quote: prompt.quote,
          content: prompt.noteText || `High-yield pearl (p. ${prompt.pageNumber})`,
          author: "ai",
          lectureSessionId: sessionIdRef.current || undefined,
        });
      }
    },
    [addAnnotation, onNavigateToPage, pdfViewerRef, pendingStudyPrompt, updatePermissions]
  );

  const addUserNoteToStudy = useCallback(
    async (
      noteContent: string,
      pageNumber = currentPage,
      options?: { canvasNodeId?: string; quote?: string }
    ) => {
      const clean = noteContent.trim();
      if (!clean) return;
      await addAnnotation({
        anchorType: options?.canvasNodeId ? "canvas_node" : "pdf_page",
        pageNumber,
        canvasNodeId: options?.canvasNodeId,
        quote: options?.quote,
        content: clean,
        author: "user",
        lectureSessionId: sessionIdRef.current || undefined,
      });
      setIsUserNoteOpen(false);
      queueSilentContext(
        `[STUDENT PINNED NOTE on p.${pageNumber}${
          options?.quote ? ` (${options.quote})` : ""
        }]: "${clean}"`
      );
    },
    [addAnnotation, currentPage, queueSilentContext]
  );

  const updateArtifactPosition = useCallback(
    (artifactId: string, position: { x: number; y: number }) => {
      setCanvasItems((prev) =>
        prev.map((item) =>
          item.id === artifactId ? { ...item, position } : item
        )
      );
    },
    []
  );

  const updateArtifactInk = useCallback(
    (artifactId: string, strokes: InkStroke[]) => {
      setCanvasItems((prev) =>
        prev.map((item) =>
          item.id === artifactId ? { ...item, userInkStrokes: strokes } : item
        )
      );
    },
    []
  );

  const resetToTopicPicker = useCallback(() => {
    lifecycleRef.current++;
    cancelContinueTimer();
    cancelStartWatchdog();
    liveVoiceRef.current?.disconnect();
    void flushSessionState(false);
    setPhase("idle");
    phaseRef.current = "idle";
    setSessionId(null);
    sessionIdRef.current = null;
    setActiveLectureSessionId(null);
    setCanvasItems([]);
    canvasItemsRef.current = [];
    setOutline([]);
    setPendingStudyPrompt(null);
    setIsDoctorSpotlight(false);
  }, [cancelContinueTimer, cancelStartWatchdog, flushSessionState, setActiveLectureSessionId]);

  return {
    phase,
    sessionId,
    scope,
    stageMode,
    setStageMode: setUserStageMode,
    isDoctorSpotlight,
    doctorMood,
    outline,
    activeBeatIndex,
    canvasItems,
    activeArtifactId,
    setActiveArtifactId,
    permissions,
    updatePermissions,
    isPaused,
    togglePause,
    isFollowing,
    setIsFollowing,
    isTextDetourOpen,
    setIsTextDetourOpen,
    isUserNoteOpen,
    setIsUserNoteOpen,
    pendingStudyPrompt,
    dismissPendingStudyPrompt: () => setPendingStudyPrompt(null),
    approvePendingStudyPrompt,
    addUserNoteToStudy,
    updateArtifactPosition,
    updateArtifactInk,
    billingError,
    errorMessage,
    liveVoice,
    startSession,
    reconnectLiveVoice,
    askTypedQuestion,
    handleQuizAnswer,
    resetToTopicPicker,
  };
}