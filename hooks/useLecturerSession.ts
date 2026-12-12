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
import { VOICE_LIVE_TOOL_DECLARATIONS } from "@/lib/voice/mentor-engine";
import { DEFAULT_LIVE_VOICE } from "@/lib/voice-config";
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
  const [stageMode, setStageMode] = useState<LecturerStageMode>("doctor_focus");
  const [doctorMood, setDoctorMood] = useState<DoctorMood>("explaining");
  const [outline, setOutline] = useState<LectureOutlineItem[]>([]);
  const [activeBeatIndex, setActiveBeatIndex] = useState(0);
  const [canvasItems, setCanvasItems] = useState<LiveCanvasArtifact[]>([]);
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<LecturerPermissions>({
    syncPdfPages: false,
    allowAiAnnotations: false,
  });
  const [isPaused, setIsPaused] = useState(false);
  const [awaitingQuizAnswer, setAwaitingQuizAnswer] = useState(false);
  const [isLectureComplete, setIsLectureComplete] = useState(false);
  const [isFollowing, setIsFollowing] = useState(true);
  const [isTextDetourOpen, setIsTextDetourOpen] = useState(false);
  const [isUserNoteOpen, setIsUserNoteOpen] = useState(false);
  const [pendingStudyPrompt, setPendingStudyPrompt] = useState<PendingStudyPrompt | null>(null);
  const [billingError, setBillingError] = useState<LecturerBillingError | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const prewarmedBankRef = useRef<PrewarmedAssetBank | null>(null);
  const continueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingConnectRef = useRef<{
    sessionId: string;
    hasPriorCanvas: boolean;
    priorCount: number;
    topicTitle: string;
  } | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const permissionsRef = useRef(permissions);
  const isPausedRef = useRef(isPaused);
  const awaitingQuizRef = useRef(awaitingQuizAnswer);
  const isCompleteRef = useRef(isLectureComplete);
  const phaseRef = useRef(phase);
  const canvasItemsRef = useRef(canvasItems);
  const stageModeRef = useRef(stageMode);

  useEffect(() => {
    sessionIdRef.current = sessionId;
    permissionsRef.current = permissions;
    isPausedRef.current = isPaused;
    awaitingQuizRef.current = awaitingQuizAnswer;
    isCompleteRef.current = isLectureComplete;
    phaseRef.current = phase;
    canvasItemsRef.current = canvasItems;
    stageModeRef.current = stageMode;
  }, [
    sessionId,
    permissions,
    isPaused,
    awaitingQuizAnswer,
    isLectureComplete,
    phase,
    canvasItems,
    stageMode,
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
        // Leave graceful visual caption if sketch endpoint fails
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
    }): Promise<Record<string, unknown> | null> => {
      const { name, args } = call;

      if (name === "set_lecturer_stage") {
        const requestedMode =
          args.mode === "canvas_focus" ? "canvas_focus" : "doctor_focus";
        setStageMode(requestedMode);
        if (typeof args.mood === "string") {
          setDoctorMood(args.mood as DoctorMood);
        }
        return {
          ok: true,
          stageMode: requestedMode,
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
        return { ok: true };
      }

      if (name === "control_source_study") {
        const action = args.action === "pin_note" ? "pin_note" : "flip_page";
        const rawPage = Number(args.pageNumber);
        const pageNumber =
          Number.isFinite(rawPage) && rawPage >= 1
            ? Math.round(rawPage)
            : currentPage;
        const noteText =
          typeof args.noteText === "string" ? args.noteText.trim() : "";
        const quote = typeof args.quote === "string" ? args.quote.trim() : "";

        if (action === "flip_page") {
          if (permissionsRef.current.syncPdfPages) {
            pdfViewerRef.current?.jumpToPage(pageNumber);
            onNavigateToPage(pageNumber);
            return { ok: true, applied: true, pageNumber };
          }
          setPendingStudyPrompt({
            id: `prompt-${Date.now()}`,
            action: "flip_page",
            pageNumber,
          });
          return {
            ok: true,
            applied: false,
            requiresPermission: true,
            message: `Offered 1-click jump reminder for page ${pageNumber}.`,
          };
        }

        if (permissionsRef.current.allowAiAnnotations && noteText) {
          await addAnnotation({
            anchorType: "pdf_page",
            pageNumber,
            quote: quote || undefined,
            content: noteText,
            author: "ai",
            lectureSessionId: sessionIdRef.current || undefined,
          });
          return { ok: true, pinned: true, pageNumber };
        }

        setPendingStudyPrompt({
          id: `prompt-${Date.now()}`,
          action: "pin_note",
          pageNumber,
          noteText: noteText || quote || `Important exam pearl on p. ${pageNumber}`,
          quote: quote || undefined,
        });
        return {
          ok: true,
          pinned: false,
          requiresPermission: true,
          message: `Displayed smart note reminder for page ${pageNumber} so user can approve or edit.`,
        };
      }

      if (
        name === "present_whiteboard" ||
        name === "present_clinical_card" ||
        name === "present_infographic_chart" ||
        name === "present_visual_illustration" ||
        name === "present_checkpoint_quiz"
      ) {
        const artifact = materializeArtifactFromToolCall(
          name,
          args,
          prewarmedBankRef.current
        );
        if (!artifact) {
          return { ok: false, error: "Could not materialize visual artifact." };
        }

        setCanvasItems((prev) => {
          const exists = prev.some((p) => p.id === artifact.id);
          return exists
            ? prev.map((p) => (p.id === artifact.id ? artifact : p))
            : [...prev, artifact];
        });
        setActiveArtifactId(artifact.id);
        setStageMode("canvas_focus");

        if (name === "present_whiteboard") setDoctorMood("drawing");
        else if (name === "present_checkpoint_quiz") {
          setDoctorMood("questioning");
          setAwaitingQuizAnswer(true);
        } else {
          setDoctorMood("explaining");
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
          ok: true,
          displayedArtifactId: artifact.id,
          kind: artifact.kind,
          stageMode: "canvas_focus",
        };
      }

      return null;
    },
    [addAnnotation, currentPage, onNavigateToPage, pdfViewerRef, triggerAsyncVisualGeneration]
  );

  const handleTurnDrain = useCallback(() => {
    cancelContinueTimer();
    if (
      phaseRef.current !== "live" ||
      isPausedRef.current ||
      awaitingQuizRef.current ||
      isCompleteRef.current
    ) {
      return;
    }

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
        lv.sendDirectorCue(
          "[DIRECTOR_CONTINUE_LECTURE]: Proceed smoothly to the next teaching point or visual demonstration in this lecture, or return to doctor_focus when transitioning to a clinical story."
        );
      }
    }, 1500);
  }, [cancelContinueTimer]);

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
    extraToolDeclarations: [
      ...(VOICE_LIVE_TOOL_DECLARATIONS as ReadonlyArray<Record<string, unknown>>),
      ...extraDeclarations,
    ].slice(VOICE_LIVE_TOOL_DECLARATIONS.length),
    onCustomToolCall: handleCustomToolCall,
    allowMicFallback: true,
    onTurnDrain: handleTurnDrain,
  });

  useEffect(() => {
    liveVoiceRef.current = liveVoice;
  }, [liveVoice]);

  const flushSessionState = useCallback(async () => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    try {
      await fetch(`/api/lecturer/sessions/${encodeURIComponent(sid)}/state`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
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
  }, [activeBeatIndex, lecturerViewport]);

  // Debounced state persistence
  useEffect(() => {
    if (!sessionId || phase !== "live") return;
    if (stateSyncTimerRef.current) clearTimeout(stateSyncTimerRef.current);
    stateSyncTimerRef.current = setTimeout(() => {
      void flushSessionState();
    }, 1500);
    return () => {
      if (stateSyncTimerRef.current) clearTimeout(stateSyncTimerRef.current);
    };
  }, [sessionId, phase, canvasItems, stageMode, permissions, activeBeatIndex, lecturerViewport, flushSessionState]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cancelContinueTimer();
      liveVoiceRef.current?.disconnect();
      void flushSessionState();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const triggerBackgroundPrewarm = useCallback(async (targetSessionId: string) => {
    try {
      const res = await fetch(
        `/api/lecturer/sessions/${encodeURIComponent(targetSessionId)}/prewarm`,
        { method: "POST" }
      );
      if (!res.ok) return;
      const data = await res.json();
      const bank = data?.prewarmedAssets as PrewarmedAssetBank | undefined;
      if (bank) {
        prewarmedBankRef.current = bank;
        if (Array.isArray(bank.roadmap) && bank.roadmap.length > 0) {
          setOutline(bank.roadmap);
        }
        liveVoiceRef.current?.sendSilentContextUpdate(
          `[SILENT ASSET BANK READY]\n${formatPrewarmedManifest(bank)}`
        );
      }
    } catch {
      // Ad-hoc tool materialization works even without prewarm
    }
  }, []);

  const startSession = useCallback(
    async (requestedScope?: LectureScope, initialPermissions?: LecturerPermissions) => {
      warmLessonAudioContext();
      cancelContinueTimer();
      liveVoiceRef.current?.disconnect();

      pendingConnectRef.current = null;
      sessionIdRef.current = null;
      setSessionId(null);
      setPhase("bootstrapping");
      setBillingError(null);
      setErrorMessage(null);
      setPendingStudyPrompt(null);
      setIsPaused(false);
      setAwaitingQuizAnswer(false);
      setIsLectureComplete(false);
      prewarmedBankRef.current = null;

      const resolvedPermissions = initialPermissions || permissionsRef.current;
      setPermissions(resolvedPermissions);

      try {
        const res = await fetch("/api/lecturer/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookId,
            scope: requestedScope,
            currentPage,
            language,
            voiceId,
            mode: "live",
            permissions: resolvedPermissions,
          }),
        });

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          if (res.status === 402 || res.status === 403) {
            setBillingError({
              code: errJson.errorCode,
              message: errJson.error || "Quota limit reached for AI Lecturer.",
            });
          } else {
            setErrorMessage(errJson.error || "Could not start AI Lecture.");
          }
          setPhase("error");
          return;
        }

        const data = await res.json();
        const sessionDto = data.session as LectureSessionDTO | undefined;
        if (!sessionDto?._id) {
          throw new Error("Invalid lecture session returned from server.");
        }

        const priorItems = Array.isArray(sessionDto.canvasItems)
          ? sessionDto.canvasItems
          : [];

        pendingConnectRef.current = {
          sessionId: sessionDto._id,
          hasPriorCanvas: priorItems.length > 0,
          priorCount: priorItems.length,
          topicTitle: sessionDto.scope.topicTitle || bookTitle,
        };

        sessionIdRef.current = sessionDto._id;
        setSessionId(sessionDto._id);
        setActiveLectureSessionId(sessionDto._id);
        setScope(sessionDto.scope);
        setPermissions(sessionDto.permissions || resolvedPermissions);
        setOutline(sessionDto.outline || []);
        setCanvasItems(priorItems);
        setStageMode(sessionDto.stageMode || "doctor_focus");
        setDoctorMood("explaining");
        if (sessionDto.prewarmedAssets) {
          prewarmedBankRef.current = sessionDto.prewarmedAssets;
        }

        // Kick off background prewarm immediately in parallel with live WebSocket connect
        void triggerBackgroundPrewarm(sessionDto._id);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : "Failed to start lecture");
        setPhase("error");
      }
    },
    [
      bookId,
      bookTitle,
      cancelContinueTimer,
      currentPage,
      language,
      setActiveLectureSessionId,
      triggerBackgroundPrewarm,
      voiceId,
    ]
  );

  // Connect live WebSocket after React commits sessionId & customTokenEndpoint
  useEffect(() => {
    const pending = pendingConnectRef.current;
    if (!sessionId || !pending || pending.sessionId !== sessionId) return;
    pendingConnectRef.current = null;

    let cancelled = false;
    void (async () => {
      const ok = await liveVoiceRef.current?.connect();
      if (cancelled) return;
      if (!ok) {
        setErrorMessage(
          liveVoiceRef.current?.errorMessage ||
            "Could not connect live audio to Dr. Ascleon."
        );
        setPhase("error");
        return;
      }

      setPhase("live");

      if (pending.hasPriorCanvas) {
        liveVoiceRef.current?.sendDirectorCue(
          `[DIRECTOR_RESUME_LECTURE]: Welcome the student back briefly in doctor_focus mode, recap where we reached (${pending.priorCount} visual(s) already on canvas), and continue smoothly.`
        );
      } else {
        liveVoiceRef.current?.sendDirectorCue(
          `[DIRECTOR_START_LECTURE]: Greet the student warmly in doctor_focus mode and deliver your voice-only opening introduction explaining what "${pending.topicTitle}" is really about before projecting any canvas visuals.`
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  // Connect live session automatically once sessionId changes only when started via startSession
  const togglePause = useCallback(() => {
    setIsPaused((prev) => {
      const next = !prev;
      if (next) {
        cancelContinueTimer();
        liveVoiceRef.current?.flushOutputAudio();
      } else {
        liveVoiceRef.current?.sendDirectorCue(
          "[DIRECTOR_RESUME_FROM_PAUSE]: Continue explaining cleanly from where you paused."
        );
      }
      return next;
    });
  }, [cancelContinueTimer]);

  const askTypedQuestion = useCallback(
    (question: string) => {
      const clean = question.trim();
      if (!clean) return;
      cancelContinueTimer();
      setIsPaused(false);
      setIsTextDetourOpen(false);
      setDoctorMood("explaining");
      liveVoiceRef.current?.flushOutputAudio();
      liveVoiceRef.current?.sendTextMessage(clean);
    },
    [cancelContinueTimer]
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
      liveVoiceRef.current?.sendDirectorCue(
        `[STUDENT_ANSWERED_QUIZ]: Student chose "${optionText}" (${
          isCorrect ? "CORRECT" : "INCORRECT"
        }). Acknowledge their answer warmly, explain why briefly, and advance the lecture.`
      );
    },
    [cancelContinueTimer]
  );

  const updatePermissions = useCallback((patch: Partial<LecturerPermissions>) => {
    setPermissions((prev) => ({ ...prev, ...patch }));
  }, []);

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
    async (noteContent: string, pageNumber = currentPage) => {
      const clean = noteContent.trim();
      if (!clean) return;
      await addAnnotation({
        anchorType: "pdf_page",
        pageNumber,
        content: clean,
        author: "user",
        lectureSessionId: sessionIdRef.current || undefined,
      });
      setIsUserNoteOpen(false);
      liveVoiceRef.current?.sendSilentContextUpdate(
        `[SILENT STUDENT ACTION]: Student pinned their own note on page ${pageNumber}: "${clean}"`
      );
    },
    [addAnnotation, currentPage]
  );

  const resetToTopicPicker = useCallback(() => {
    cancelContinueTimer();
    liveVoiceRef.current?.disconnect();
    void flushSessionState();
    setPhase("idle");
    setSessionId(null);
    sessionIdRef.current = null;
    setActiveLectureSessionId(null);
    setCanvasItems([]);
    setOutline([]);
    setPendingStudyPrompt(null);
  }, [cancelContinueTimer, flushSessionState, setActiveLectureSessionId]);

  return {
    phase,
    sessionId,
    scope,
    stageMode,
    setStageMode,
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
    billingError,
    errorMessage,
    liveVoice,
    startSession,
    askTypedQuestion,
    handleQuizAnswer,
    resetToTopicPicker,
  };
}
