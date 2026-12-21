"use client";

import { useCallback, useRef, useState } from "react";
import { warmLessonAudioContext } from "@/hooks/useLessonAudioEngine";
import type { StudyLanguage } from "@/lib/language";
import { resolveProfessorVoiceId } from "@/lib/lecturer/professor-voices";
import { parseLecturerNdjsonChunk } from "@/lib/lecturer/graph";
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
  voiceId?: string;
}

export function usePreloadQueue({
  bookId,
  totalPages,
  language,
  voiceId,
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
  const [detourNodes, setDetourNodes] = useState<DetourNodeRecord[]>([]);
  const [checklist, setChecklist] = useState<PrepChecklistState>(INITIAL_CHECKLIST);

  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<Set<number>>(new Set());
  const sectionsRef = useRef<Array<LectureSectionSpec | undefined>>([]);
  const outlineRef = useRef<LectureOutlineItem[]>([]);
  const sessionIdRef = useRef<string | null>(null);

  sectionsRef.current = sections;
  outlineRef.current = outline;
  sessionIdRef.current = sessionId;

  const compileSection = useCallback(
    async (
      targetSessionId: string,
      sectionIndex: number,
      signal?: AbortSignal,
      forceRetryAudio = false
    ): Promise<LectureSectionSpec | null> => {
      const existing = sectionsRef.current[sectionIndex];
      if (!forceRetryAudio && existing?.status === "ready" && existing.audioUrl) {
        return existing;
      }
      if (inFlightRef.current.has(sectionIndex)) return null;
      if (sectionIndex < 0 || sectionIndex >= outlineRef.current.length) return null;

      inFlightRef.current.add(sectionIndex);
      try {
        const resp = await fetch(
          `/api/lecturer/sessions/${targetSessionId}/compile-section`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sectionIndex,
              ...(forceRetryAudio ? { forceRetryAudio: true } : {}),
            }),
            signal,
          }
        );
        if (!resp.ok) return null;
        const payload = (await resp.json()) as {
          section?: LectureSectionSpec;
          audioFailed?: boolean;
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
          return compiled;
        }
        return null;
      } catch {
        return null;
      } finally {
        inFlightRef.current.delete(sectionIndex);
      }
    },
    []
  );

  const retrySectionAudio = useCallback(
    async (sectionIndex: number): Promise<LectureSectionSpec | null> => {
      const sid = sessionIdRef.current;
      if (!sid) return null;
      return compileSection(sid, sectionIndex, abortRef.current?.signal, true);
    },
    [compileSection]
  );

  const ensureLookahead = useCallback(
    (activeIndex: number) => {
      const sid = sessionIdRef.current;
      if (!sid) return;
      const total = outlineRef.current.length;
      for (const offset of [1, 2]) {
        const target = activeIndex + offset;
        if (target < total && sectionsRef.current[target]?.status !== "ready") {
          void compileSection(sid, target, abortRef.current?.signal);
        }
      }
    },
    [compileSection]
  );

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    inFlightRef.current.clear();
    setLifecycle("idle");
    setErrorMessage(null);
    setSessionId(null);
    setScope(null);
    setOutline([]);
    setSections([]);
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
      setDetourNodes([]);
      setChecklist({
        scope_locked: "done",
        outline_ready: "active",
        beat0_ready: "pending",
        beat1_ready: "pending",
      });

      try {
        const resp = await fetch("/api/lecturer/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookId,
            scope: requestedScope,
            currentPage: requestedScope.startPage,
            ...(totalPages ? { totalPages } : {}),
            language,
            voiceId: resolveProfessorVoiceId(voiceId),
            mode: "legacy",
            permissions: nextPermissions,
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

        if (!resolvedSessionId || !cachedReady.has(0)) {
          throw new Error("Opening beat failed to prepare");
        }

        // Beat 0 + Beat 1 Readiness Gate: preload Beat 1 before opening the curtain
        if (resolvedOutline.length > 1 && !cachedReady.has(1)) {
          setChecklist((prev) => ({ ...prev, beat1_ready: "active" }));
          await compileSection(resolvedSessionId, 1, controller.signal);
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
    [bookId, totalPages, language, voiceId, compileSection]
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
    detourNodes,
    checklist,
    startLecture,
    ensureLookahead,
    retrySectionAudio,
    askTextDetour,
    reset,
  };
}
