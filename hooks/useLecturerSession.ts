"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { useVoiceSession } from "@/components/reader/VoiceSessionContext";
import {
  useLessonAudioEngine,
  warmLessonAudioContext,
} from "@/hooks/useLessonAudioEngine";
import { parseLecturerNdjsonChunk } from "@/lib/lecturer/graph";
import type { StudyLanguage } from "@/lib/language";
import type { LessonVoiceSectionTrack } from "@/types/lesson-board";
import type {
  DetourNodeRecord,
  LectureOutlineItem,
  LectureScope,
  LectureSectionSpec,
  LecturerPermissions,
  LecturerViewport,
} from "@/types/lecturer";

export type LecturerPhase =
  | "idle"
  | "bootstrapping"
  | "playing"
  | "detour_live"
  | "error";

export interface LecturerBillingError {
  code?: "FREE_TRIAL_EXHAUSTED" | "INSUFFICIENT_CREDITS";
  message: string;
}

export function useLecturerSession(language: StudyLanguage, voiceId?: string) {
  const {
    bookId,
    currentPage,
    pdfViewerRef,
    setActiveLectureSessionId,
    lecturerViewport,
    setLecturerViewport,
    addAnnotation,
  } = useStudyWorkspace();

  const voiceSession = useVoiceSession();

  const [phase, setPhase] = useState<LecturerPhase>("idle");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [lessonBoardId, setLessonBoardId] = useState<string | null>(null);
  const [scope, setScope] = useState<LectureScope | null>(null);
  const [outline, setOutline] = useState<LectureOutlineItem[]>([]);
  const [sections, setSections] = useState<Array<LectureSectionSpec | undefined>>([]);
  const [detourNodes, setDetourNodes] = useState<DetourNodeRecord[]>([]);
  const [permissions, setPermissions] = useState<LecturerPermissions>({
    syncPdfPages: false,
    allowAiAnnotations: false,
  });
  const [isFreeTrial, setIsFreeTrial] = useState(false);
  const [billingError, setBillingError] = useState<LecturerBillingError | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isFollowing, setIsFollowing] = useState(true);
  const [isTextDetourOpen, setIsTextDetourOpen] = useState(false);
  const [isSubmittingDetour, setIsSubmittingDetour] = useState(false);

  const inFlightCompileRef = useRef<Set<number>>(new Set());
  const appliedAiNotesRef = useRef<Set<number>>(new Set());
  const stateSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortBootstrapRef = useRef<AbortController | null>(null);
  const latestStateRef = useRef({
    sessionId: null as string | null,
    currentSectionIndex: 0,
    currentOffsetMs: 0,
    viewport: lecturerViewport,
    permissions: { syncPdfPages: false, allowAiAnnotations: false },
  });

  const audioTracks = useMemo<LessonVoiceSectionTrack[]>(() => {
    return outline.map((_, idx) => {
      const sec = sections[idx];
      if (!sec) {
        return { status: "planned", cues: [] };
      }
      return {
        status: "ready",
        audioUrl: sec.audioUrl,
        audioDurationMs: sec.audioDurationMs,
        cues: (sec.cues || []).map((c) => ({
          segmentId: c.segmentId,
          nodeId: c.nodeId,
          text: c.text,
          startMs: c.startMs,
          endMs: c.endMs,
        })),
      };
    });
  }, [outline, sections]);

  const audioEngine = useLessonAudioEngine({
    sections: audioTracks,
    playbackSpeed: 1,
    isOverview: false,
    onReachEnd: () => {
      if (latestStateRef.current.sessionId) {
        void fetch(
          `/api/lecturer/sessions/${encodeURIComponent(latestStateRef.current.sessionId)}/state`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "completed" }),
          }
        ).catch(() => {});
      }
    },
  });

  // Sync latest state refs for debounced/unmount flush
  useEffect(() => {
    latestStateRef.current = {
      sessionId,
      currentSectionIndex: audioEngine.activeSectionIndex,
      currentOffsetMs: audioEngine.sectionElapsedMs,
      viewport: lecturerViewport,
      permissions,
    };
  }, [
    sessionId,
    audioEngine.activeSectionIndex,
    audioEngine.sectionElapsedMs,
    lecturerViewport,
    permissions,
  ]);

  const flushSessionState = useCallback(async () => {
    const snap = latestStateRef.current;
    if (!snap.sessionId) return;
    try {
      await fetch(`/api/lecturer/sessions/${encodeURIComponent(snap.sessionId)}/state`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentSectionIndex: snap.currentSectionIndex,
          currentOffsetMs: snap.currentOffsetMs,
          viewport: snap.viewport,
          permissions: snap.permissions,
        }),
      });
    } catch {
      // Best effort
    }
  }, []);

  // Debounced 1.5s state persistence
  useEffect(() => {
    if (!sessionId) return;
    if (stateSyncTimerRef.current) clearTimeout(stateSyncTimerRef.current);
    stateSyncTimerRef.current = setTimeout(() => {
      void flushSessionState();
    }, 1500);
    return () => {
      if (stateSyncTimerRef.current) clearTimeout(stateSyncTimerRef.current);
    };
  }, [
    sessionId,
    audioEngine.activeSectionIndex,
    lecturerViewport,
    permissions,
    flushSessionState,
  ]);

  const compileSection = useCallback(
    async (targetSessionId: string, targetIndex: number) => {
      if (targetIndex < 0) return null;
      if (inFlightCompileRef.current.has(targetIndex)) return null;
      inFlightCompileRef.current.add(targetIndex);

      try {
        const res = await fetch(
          `/api/lecturer/sessions/${encodeURIComponent(targetSessionId)}/compile-section`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sectionIndex: targetIndex }),
          }
        );
        if (!res.ok) return null;
        const data = await res.json();
        if (data?.section) {
          setSections((prev) => {
            const next = [...prev];
            next[targetIndex] = data.section as LectureSectionSpec;
            return next;
          });
          return data.section as LectureSectionSpec;
        }
      } catch {
        // Virtual cadence fallback handles uncompiled beats
      } finally {
        inFlightCompileRef.current.delete(targetSessionId ? targetIndex : -1);
      }
      return null;
    },
    []
  );

  // K=2 Sliding-window look-ahead compilation
  useEffect(() => {
    if (!sessionId || phase === "idle" || phase === "bootstrapping") return;
    let cancelled = false;
    const current = audioEngine.activeSectionIndex;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      for (const lookAhead of [current + 1, current + 2]) {
        if (lookAhead < outline.length && !sections[lookAhead]) {
          void compileSection(sessionId, lookAhead);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    sessionId,
    phase,
    audioEngine.activeSectionIndex,
    outline.length,
    sections,
    compileSection,
  ]);

  // Opt-in PDF page sync + opt-in AI high-yield note pinning
  useEffect(() => {
    if (phase !== "playing" && phase !== "detour_live") return;
    const idx = audioEngine.activeSectionIndex;
    const activeSec = sections[idx];
    if (!activeSec) return;

    if (permissions.syncPdfPages && activeSec.pageAnchor) {
      pdfViewerRef.current?.jumpToPage(activeSec.pageAnchor);
    }

    if (
      permissions.allowAiAnnotations &&
      !appliedAiNotesRef.current.has(idx) &&
      Array.isArray(activeSec.highYieldSuggestions) &&
      activeSec.highYieldSuggestions.length > 0
    ) {
      appliedAiNotesRef.current.add(idx);
      for (const suggestion of activeSec.highYieldSuggestions.slice(0, 2)) {
        void addAnnotation({
          anchorType: "pdf_page",
          pageNumber: suggestion.pageNumber,
          quote: suggestion.quote,
          content: suggestion.noteText,
          author: "ai",
          lectureSessionId: sessionId || undefined,
        });
      }
    }
  }, [
    phase,
    audioEngine.activeSectionIndex,
    sections,
    permissions.syncPdfPages,
    permissions.allowAiAnnotations,
    pdfViewerRef,
    addAnnotation,
    sessionId,
  ]);

  // Lifecycle cleanup on tab unmount and page visibility hidden
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        audioEngine.pause();
        voiceSession.disconnect();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      abortBootstrapRef.current?.abort();
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      audioEngine.pause();
      voiceSession.disconnect();
      void flushSessionState();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // External 15-second silence timer when in DETOUR_LIVE
  useEffect(() => {
    if (phase !== "detour_live") {
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      return;
    }

    if (voiceSession.status === "listening") {
      silenceTimerRef.current = setTimeout(() => {
        voiceSession.disconnect();
        setPhase("playing");
        audioEngine.togglePlay();
      }, 15_000);
    } else if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }

    return () => {
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
    };
  }, [phase, voiceSession, audioEngine]);

  const startSession = useCallback(
    async (requestedScope?: LectureScope) => {
      warmLessonAudioContext();
      abortBootstrapRef.current?.abort();
      const controller = new AbortController();
      abortBootstrapRef.current = controller;

      setPhase("bootstrapping");
      setBillingError(null);
      setErrorMessage(null);
      appliedAiNotesRef.current.clear();

      try {
        const res = await fetch("/api/lecturer/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            bookId,
            scope: requestedScope,
            currentPage,
            language,
            voiceId,
          }),
        });

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          if (res.status === 402 || res.status === 403) {
            setBillingError({
              code: errJson.errorCode,
              message: errJson.error || "Quota or trial limit reached.",
            });
          } else {
            setErrorMessage(errJson.error || "Failed to start AI lecture.");
          }
          setPhase("error");
          return;
        }

        if (!res.body) {
          throw new Error("Streaming response body missing");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          const { events, rest } = parseLecturerNdjsonChunk(buffer, chunk);
          buffer = rest;

          for (const ev of events) {
            if (ev.type === "outline_ready") {
              setSessionId(ev.sessionId);
              setActiveLectureSessionId(ev.sessionId);
              setLessonBoardId(ev.lessonBoardId);
              setScope(ev.scope);
              setOutline(ev.outline);
              setSections(new Array(ev.outline.length).fill(undefined));
              setPermissions(ev.permissions);
              setLecturerViewport(ev.viewport);
              setDetourNodes(ev.detourNodes || []);
              setIsFreeTrial(ev.isFreeTrial);
            } else if (ev.type === "section_ready") {
              setSections((prev) => {
                const next = [...prev];
                next[ev.sectionIndex] = ev.section;
                return next;
              });
              setPhase("playing");
            } else if (ev.type === "error") {
              setErrorMessage(ev.error);
              setPhase("error");
            }
          }
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") return;
        setErrorMessage(err instanceof Error ? err.message : "Failed to start lecture");
        setPhase("error");
      }
    },
    [
      bookId,
      currentPage,
      language,
      voiceId,
      setActiveLectureSessionId,
      setLecturerViewport,
    ]
  );

  const jumpToSection = useCallback(
    async (idx: number) => {
      if (!sessionId) return;
      if (!sections[idx]) {
        await compileSection(sessionId, idx);
      }
      audioEngine.selectSection(idx);
    },
    [sessionId, sections, compileSection, audioEngine]
  );

  const startDetour = useCallback(async () => {
    if (!sessionId) return;
    audioEngine.pause();
    setPhase("detour_live");
    const ok = await voiceSession.connect();
    if (!ok) {
      // Fallback gracefully to text detour if live voice quota is 0 or mic denied
      setIsTextDetourOpen(true);
    }
  }, [sessionId, audioEngine, voiceSession]);

  const endDetour = useCallback(() => {
    voiceSession.disconnect();
    setIsTextDetourOpen(false);
    setPhase("playing");
    if (!audioEngine.isPlaying) {
      audioEngine.togglePlay();
    }
  }, [voiceSession, audioEngine]);

  const submitTextDetour = useCallback(
    async (question: string) => {
      if (!sessionId || !question.trim()) return null;
      setIsSubmittingDetour(true);
      try {
        const res = await fetch(
          `/api/lecturer/sessions/${encodeURIComponent(sessionId)}/detour`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              parentSectionIndex: audioEngine.activeSectionIndex,
              question: question.trim(),
            }),
          }
        );
        const data = await res.json();
        if (res.ok && data?.detour) {
          setDetourNodes((prev) => [...prev, data.detour as DetourNodeRecord]);
          setIsTextDetourOpen(false);
          return data.detour as DetourNodeRecord;
        }
        if (data?.error) setErrorMessage(data.error);
      } catch {
        setErrorMessage("Could not submit detour question.");
      } finally {
        setIsSubmittingDetour(false);
      }
      return null;
    },
    [sessionId, audioEngine.activeSectionIndex]
  );

  const updatePermissions = useCallback(
    (patch: Partial<LecturerPermissions>) => {
      setPermissions((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  const updateViewport = useCallback(
    (vp: LecturerViewport) => {
      setLecturerViewport(vp);
    },
    [setLecturerViewport]
  );

  return {
    phase,
    sessionId,
    lessonBoardId,
    scope,
    outline,
    sections,
    detourNodes,
    permissions,
    isFreeTrial,
    billingError,
    errorMessage,
    isFollowing,
    setIsFollowing,
    isTextDetourOpen,
    setIsTextDetourOpen,
    isSubmittingDetour,
    audioEngine,
    voiceSession,
    startSession,
    jumpToSection,
    startDetour,
    endDetour,
    submitTextDetour,
    updatePermissions,
    updateViewport,
  };
}
