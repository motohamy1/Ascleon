"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { warmLessonAudioContext } from "@/hooks/useLessonAudioEngine";
import type { ArabicDialect, StudyLanguage } from "@/lib/language";
import { resolveProfessorVoiceId } from "@/lib/lecturer/professor-voices";
import { parseLecturerNdjsonChunk } from "@/lib/lecturer/graph";
import { readLocalStorageProfessorFlagOverrides } from "@/lib/lecturer/professor/flags";
import type { BoardOp } from "@/types/lesson-board";
import type {
  DetourNodeRecord,
  LectureOutlineItem,
  LectureScope,
  LectureSectionSpec,
  LecturerPermissions,
} from "@/types/lecturer";

export type LecturePrepLifecycle = "idle" | "preparing" | "ready" | "error";
export type PrepStepStatus = "pending" | "active" | "done";
export type BeatCompileStatus = "pending" | "compiling" | "ready" | "failed";

export interface PrepChecklistState {
  scope_locked: PrepStepStatus;
  outline_ready: PrepStepStatus;
  beat0_ready: PrepStepStatus;
  beat1_ready: PrepStepStatus;
}

const INITIAL_CHECKLIST: PrepChecklistState = {
  scope_locked: "pending",
  outline_ready: "pending",
  beat0_ready: "pending",
  beat1_ready: "pending",
};

export interface UsePreloadQueueOptions {
  bookId: string;
  totalPages?: number;
  language: StudyLanguage;
  arabicDialect?: ArabicDialect;
  voiceId?: string;
  extractClientPages?: (
    startPage: number,
    endPage: number
  ) => Promise<Array<{ pageNumber: number; content: string }>>;
}

export function usePreloadQueue({
  bookId,
  totalPages,
  language,
  arabicDialect = "egyptian",
  voiceId,
  extractClientPages,
}: UsePreloadQueueOptions) {
  const [lifecycle, setLifecycle] = useState<LecturePrepLifecycle>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [scope, setScope] = useState<LectureScope | null>(null);
  const [permissions, setPermissions] = useState<LecturerPermissions>({
    syncPdfPages: true,
    allowAiAnnotations: true,
  });
  const [outline, setOutline] = useState<LectureOutlineItem[]>([]);
  const [sections, setSections] = useState<Array<LectureSectionSpec | undefined>>([]);
  const [sectionStatuses, setSectionStatuses] = useState<Record<number, BeatCompileStatus>>({});
  const [sectionErrors, setSectionErrors] = useState<Record<number, string>>({});
  const [detourNodes, setDetourNodes] = useState<DetourNodeRecord[]>([]);
  const [checklist, setChecklist] = useState<PrepChecklistState>(INITIAL_CHECKLIST);

  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<Set<number>>(new Set());
  const sectionsRef = useRef<Array<LectureSectionSpec | undefined>>([]);
  const sectionStatusesRef = useRef<Record<number, BeatCompileStatus>>({});
  const sectionErrorsRef = useRef<Record<number, string>>({});
  const outlineRef = useRef<LectureOutlineItem[]>([]);
  const sessionIdRef = useRef<string | null>(null);
  const bgPumpRunningRef = useRef<boolean>(false);
  const clientPagesRef = useRef<Array<{ pageNumber: number; content: string }>>([]);

  useEffect(() => {
    sectionsRef.current = sections;
    sectionStatusesRef.current = sectionStatuses;
    sectionErrorsRef.current = sectionErrors;
    outlineRef.current = outline;
    sessionIdRef.current = sessionId;
  }, [sections, sectionStatuses, sectionErrors, outline, sessionId]);

  const setBeatStatus = useCallback(
    (sectionIndex: number, status: BeatCompileStatus, error?: string) => {
      const nextStatuses = { ...sectionStatusesRef.current, [sectionIndex]: status };
      sectionStatusesRef.current = nextStatuses;
      setSectionStatuses(nextStatuses);

      if (error) {
        const nextErrors = { ...sectionErrorsRef.current, [sectionIndex]: error };
        sectionErrorsRef.current = nextErrors;
        setSectionErrors(nextErrors);
      } else if (sectionIndex in sectionErrorsRef.current) {
        const copy = { ...sectionErrorsRef.current };
        delete copy[sectionIndex];
        sectionErrorsRef.current = copy;
        setSectionErrors(copy);
      }
    },
    []
  );

  const compileSection = useCallback(
    async (
      targetSessionId: string,
      sectionIndex: number,
      signal?: AbortSignal,
      forceRetryAudio = false,
      maxAttempts = 2
    ): Promise<LectureSectionSpec | null> => {
      const existing = sectionsRef.current[sectionIndex];
      if (!forceRetryAudio && existing?.status === "ready" && existing.audioUrl) {
        setBeatStatus(sectionIndex, "ready");
        return existing;
      }
      if (inFlightRef.current.has(sectionIndex)) return null;
      if (sectionIndex < 0 || sectionIndex >= outlineRef.current.length) return null;

      inFlightRef.current.add(sectionIndex);
      setBeatStatus(sectionIndex, "compiling");

      let lastError = "Could not prepare this beat";
      try {
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          if (signal?.aborted) return null;
          try {
            const clientFlagOverrides = readLocalStorageProfessorFlagOverrides();
            const sendClientFlags =
              typeof clientFlagOverrides.professorVoiceV2 === "boolean" ||
              typeof clientFlagOverrides.professorPreciseTiming === "boolean"
                ? {
                    ...(typeof clientFlagOverrides.professorVoiceV2 === "boolean"
                      ? { professorVoiceV2: clientFlagOverrides.professorVoiceV2 }
                      : {}),
                    ...(typeof clientFlagOverrides.professorPreciseTiming === "boolean"
                      ? { professorPreciseTiming: clientFlagOverrides.professorPreciseTiming }
                      : {}),
                  }
                : undefined;
            const resp = await fetch(
              `/api/lecturer/sessions/${targetSessionId}/compile-section`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  sectionIndex,
                  ...(forceRetryAudio ? { forceRetryAudio: true } : {}),
                  ...(sendClientFlags ? { professorFlags: sendClientFlags } : {}),
                  ...(clientPagesRef.current.length > 0
                    ? { clientScopedPages: clientPagesRef.current }
                    : {}),
                }),
                signal,
              }
            );
            if (!resp.ok) {
              const errBody = await resp.json().catch(() => ({}));
              lastError =
                (errBody as { error?: string }).error ||
                `Server returned ${resp.status}`;
              if (resp.status >= 400 && resp.status < 500 && resp.status !== 429) {
                break;
              }
              if (attempt < maxAttempts - 1) {
                await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
                continue;
              }
              break;
            }
            const payload = (await resp.json()) as {
              section?: LectureSectionSpec;
              audioFailed?: boolean;
              error?: string;
            };
            if (payload.section) {
              const compiled: LectureSectionSpec = payload.audioFailed
                ? { ...payload.section, audioStatus: "failed" }
                : payload.section;
              setSections((prev) => {
                const next = [...prev];
                next[sectionIndex] = compiled;
                sectionsRef.current = next;
                return next;
              });
              setBeatStatus(sectionIndex, "ready");
              return compiled;
            }
            lastError = payload.error || "Empty beat response";
          } catch (err) {
            if (signal?.aborted) return null;
            lastError = err instanceof Error ? err.message : "Network error";
          }
          if (attempt < maxAttempts - 1) {
            await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
          }
        }
        setBeatStatus(sectionIndex, "failed", lastError);
        return null;
      } finally {
        inFlightRef.current.delete(sectionIndex);
      }
    },
    [setBeatStatus]
  );

  const retrySection = useCallback(
    async (sectionIndex: number): Promise<LectureSectionSpec | null> => {
      const sid = sessionIdRef.current;
      if (!sid) return null;
      return compileSection(sid, sectionIndex, abortRef.current?.signal, false, 2);
    },
    [compileSection]
  );

  const retrySectionAudio = useCallback(
    async (sectionIndex: number): Promise<LectureSectionSpec | null> => {
      const sid = sessionIdRef.current;
      if (!sid) return null;
      return compileSection(sid, sectionIndex, abortRef.current?.signal, true, 2);
    },
    [compileSection]
  );

  // Bounded background preload pump across ALL beats (not just +1/+2)
  const pumpBackgroundQueue = useCallback(
    (activeIndex: number) => {
      const sid = sessionIdRef.current;
      if (!sid || bgPumpRunningRef.current) return;
      const total = outlineRef.current.length;
      if (total <= 1) return;

      bgPumpRunningRef.current = true;
      const signal = abortRef.current?.signal;
      const concurrency = 2;

      const pickNext = (): number | null => {
        // Priority 1: forward from activeIndex
        for (let i = activeIndex + 1; i < total; i++) {
          const st = sectionStatusesRef.current[i];
          const sec = sectionsRef.current[i];
          if (
            !inFlightRef.current.has(i) &&
            st !== "failed" &&
            !(sec?.status === "ready" && sec.audioUrl)
          ) {
            return i;
          }
        }
        // Priority 2: any earlier unready beats
        for (let i = 0; i < activeIndex; i++) {
          const st = sectionStatusesRef.current[i];
          const sec = sectionsRef.current[i];
          if (
            !inFlightRef.current.has(i) &&
            st !== "failed" &&
            !(sec?.status === "ready" && sec.audioUrl)
          ) {
            return i;
          }
        }
        return null;
      };

      const runWorker = async () => {
        while (!signal?.aborted) {
          const nextIdx = pickNext();
          if (nextIdx === null) return;
          const activeSid = sessionIdRef.current;
          if (!activeSid) return;
          await compileSection(activeSid, nextIdx, signal, false, 2);
        }
      };

      void Promise.all(Array.from({ length: concurrency }, () => runWorker())).finally(
        () => {
          bgPumpRunningRef.current = false;
        }
      );
    },
    [compileSection]
  );

  const ensureLookahead = useCallback(
    (activeIndex: number) => {
      pumpBackgroundQueue(activeIndex);
    },
    [pumpBackgroundQueue]
  );

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    inFlightRef.current.clear();
    bgPumpRunningRef.current = false;
    sectionsRef.current = [];
    sectionStatusesRef.current = {};
    sectionErrorsRef.current = {};
    outlineRef.current = [];
    sessionIdRef.current = null;
    setLifecycle("idle");
    setErrorMessage(null);
    setSessionId(null);
    setScope(null);
    setOutline([]);
    setSections([]);
    setSectionStatuses({});
    setSectionErrors({});
    setDetourNodes([]);
    setChecklist(INITIAL_CHECKLIST);
  }, []);

  const startLecture = useCallback(
    async (requestedScope: LectureScope, nextPermissions: LecturerPermissions) => {
      warmLessonAudioContext();

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      inFlightRef.current.clear();

      setLifecycle("preparing");
      setErrorMessage(null);
      setScope(requestedScope);
      setPermissions(nextPermissions);
      setOutline([]);
      setSections([]);
      setSectionStatuses({});
      setSectionErrors({});
      setDetourNodes([]);
      bgPumpRunningRef.current = false;
      setChecklist({
        scope_locked: "done",
        outline_ready: "active",
        beat0_ready: "pending",
        beat1_ready: "pending",
      });

      try {
        // Extract real rendered PDF page text so sparse/shifted DB segments can never teach the wrong page
        let clientScopedPages: Array<{ pageNumber: number; content: string }> = [];
        if (extractClientPages) {
          try {
            clientScopedPages = await extractClientPages(
              requestedScope.startPage,
              requestedScope.endPage
            );
          } catch {
            clientScopedPages = [];
          }
        }
        clientPagesRef.current = clientScopedPages;

        const resp = await fetch("/api/lecturer/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookId,
            scope: requestedScope,
            currentPage: requestedScope.startPage,
            ...(totalPages ? { totalPages } : {}),
            language,
            arabicDialect,
            voiceId: resolveProfessorVoiceId(voiceId),
            mode: "legacy",
            permissions: nextPermissions,
            ...(clientScopedPages.length > 0 ? { clientScopedPages } : {}),
          }),
          signal: controller.signal,
        });

        if (!resp.ok) {
          const errBody = await resp.json().catch(() => ({}));
          throw new Error(
            (errBody as { error?: string }).error || "Failed to prepare lecture session"
          );
        }

        const reader = resp.body?.getReader();
        if (!reader) {
          throw new Error("Lecture stream could not be opened");
        }

        const decoder = new TextDecoder();
        let buffer = "";
        let resolvedSessionId: string | null = null;
        let resolvedOutline: LectureOutlineItem[] = [];
        const cachedReady = new Set<number>();

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (controller.signal.aborted) return;

          const chunk = decoder.decode(value, { stream: true });
          const parsed = parseLecturerNdjsonChunk(buffer, chunk);
          buffer = parsed.rest;

          for (const evt of parsed.events) {
            if (evt.type === "error") {
              throw new Error(evt.error || "Failed to compile opening beat");
            }
            if (evt.type === "outline_ready") {
              resolvedSessionId = evt.sessionId;
              resolvedOutline = evt.outline || [];
              setSessionId(evt.sessionId);
              sessionIdRef.current = evt.sessionId;
              setScope(evt.scope);
              setOutline(resolvedOutline);
              outlineRef.current = resolvedOutline;
              setDetourNodes(evt.detourNodes || []);
              setSections(new Array(resolvedOutline.length).fill(undefined));
              setChecklist((prev) => ({
                ...prev,
                outline_ready: "done",
                beat0_ready: "active",
              }));
            } else if (evt.type === "section_ready") {
              cachedReady.add(evt.sectionIndex);
              setSections((prev) => {
                const next = [...prev];
                next[evt.sectionIndex] = evt.section;
                sectionsRef.current = next;
                return next;
              });
              setBeatStatus(evt.sectionIndex, "ready");
              if (evt.sectionIndex === 0) {
                setChecklist((prev) => ({
                  ...prev,
                  beat0_ready: "done",
                  beat1_ready: resolvedOutline.length > 1 ? "active" : "done",
                }));
              } else if (evt.sectionIndex === 1) {
                setChecklist((prev) => ({
                  ...prev,
                  beat1_ready: "done",
                }));
              }
            }
          }
        }

        if (controller.signal.aborted) return;

        if (!resolvedSessionId) {
          throw new Error("Failed to initialize lecture session");
        }

        // Compile Beat 0 in its own dedicated /compile-section request (avoids 60s Vercel timeout
        // when outline + Beat 0 ran in the same function, and recovers cleanly on Retry Preparation)
        if (!cachedReady.has(0)) {
          setChecklist((prev) => ({ ...prev, beat0_ready: "active" }));
          const beat0 = await compileSection(resolvedSessionId, 0, controller.signal, false, 2);
          if (controller.signal.aborted) return;
          if (!beat0) {
            throw new Error(sectionErrorsRef.current[0] || "Opening beat failed to prepare");
          }
          if (!beat0.audioUrl) {
            await compileSection(resolvedSessionId, 0, controller.signal, true, 1);
            if (controller.signal.aborted) return;
          }
          cachedReady.add(0);
          setChecklist((prev) => ({
            ...prev,
            beat0_ready: "done",
            beat1_ready: resolvedOutline.length > 1 ? "active" : "done",
          }));
        }

        // Beat 0 + Beat 1 Readiness Gate: preload Beat 1 (with Beat 0 ledger) before opening the curtain
        if (resolvedOutline.length > 1 && !cachedReady.has(1)) {
          setChecklist((prev) => ({ ...prev, beat1_ready: "active" }));
          await compileSection(resolvedSessionId, 1, controller.signal, false, 2);
        }

        if (controller.signal.aborted) return;

        setChecklist({
          scope_locked: "done",
          outline_ready: "done",
          beat0_ready: "done",
          beat1_ready: "done",
        });
        setLifecycle("ready");
      } catch (err) {
        if (controller.signal.aborted) return;
        setErrorMessage(
          err instanceof Error ? err.message : "Could not prepare AI Lecture"
        );
        setLifecycle("error");
      }
    },
    [bookId, totalPages, language, arabicDialect, voiceId, extractClientPages, compileSection, setBeatStatus]
  );

  const askTextDetour = useCallback(
    async (
      parentSectionIndex: number,
      question: string,
      artifact?: { title: string; summary: string; boardOps?: BoardOp[] }
    ): Promise<DetourNodeRecord | null> => {
      const sid = sessionIdRef.current;
      if (!sid || !question.trim()) return null;

      try {
        const resp = await fetch(`/api/lecturer/sessions/${sid}/detour`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            parentSectionIndex,
            question: question.trim(),
            ...(artifact ? { artifact } : {}),
          }),
        });
        if (!resp.ok) return null;
        const payload = (await resp.json()) as { detour?: DetourNodeRecord };
        if (payload.detour) {
          setDetourNodes((prev) => [...prev, payload.detour!]);
          return payload.detour;
        }
        return null;
      } catch {
        return null;
      }
    },
    []
  );

  const persistPermissions = useCallback(
    (patch: Partial<LecturerPermissions>) => {
      setPermissions((prev) => {
        const next = { ...prev, ...patch };
        const sid = sessionIdRef.current;
        if (sid) {
          void fetch(`/api/lecturer/sessions/${sid}/state`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ permissions: next }),
          }).catch(() => {});
        }
        return next;
      });
    },
    []
  );

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
      inFlightRef.current.clear();
      bgPumpRunningRef.current = false;
    };
  }, []);

  return {
    lifecycle,
    errorMessage,
    sessionId,
    scope,
    permissions,
    setPermissions,
    persistPermissions,
    outline,
    sections,
    sectionStatuses,
    sectionErrors,
    detourNodes,
    checklist,
    startLecture,
    ensureLookahead,
    retrySection,
    retrySectionAudio,
    askTextDetour,
    reset,
  };
}
