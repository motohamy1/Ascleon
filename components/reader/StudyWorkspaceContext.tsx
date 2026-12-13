"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { OriginalPdfViewerHandle } from "./OriginalPdfViewer";
import type {
  LecturerViewport,
  QuizAttemptRecord,
  StudyAnnotationRecord,
} from "@/types/lecturer";

export interface WeakTopicSummary {
  topicTitle: string;
  incorrectCount: number;
}

export interface AddAnnotationInput {
  anchorType: "pdf_page" | "canvas_node";
  pageNumber?: number;
  canvasNodeId?: string;
  quote?: string;
  content: string;
  extractedPearls?: string[];
  imageUrl?: string;
  author?: "user" | "ai";
  lectureSessionId?: string;
}

export interface RecordQuizAttemptInput {
  topicTitle: string;
  question: string;
  selectedIndex: number;
  isCorrect: boolean;
  source: "studio" | "lecturer";
  lectureSessionId?: string;
}

interface StudyWorkspaceContextValue {
  bookId: string;
  bookSlug: string;
  bookTitle: string;
  totalPages: number;
  currentPage: number;
  onNavigateToPage: (page: number) => void;
  pdfViewerRef: React.RefObject<OriginalPdfViewerHandle | null>;
  activeRightPanelTab: "studio" | "lecturer";
  setActiveRightPanelTab: (tab: "studio" | "lecturer") => void;
  activeLectureSessionId: string | null;
  setActiveLectureSessionId: (id: string | null) => void;
  lecturerViewport: LecturerViewport;
  setLecturerViewport: (vp: LecturerViewport) => void;
  annotations: StudyAnnotationRecord[];
  savingNotes: ReadonlySet<string>;
  failedNotes: string[];
  retryNote: (id: string) => void;
  pageAnnotationCounts: Record<number, number>;
  addAnnotation: (input: AddAnnotationInput) => Promise<StudyAnnotationRecord | null>;
  updateAnnotation: (annotationId: string, content: string) => Promise<void>;
  dismissAnnotation: (annotationId: string) => Promise<void>;
  refreshAnnotations: () => Promise<void>;
  quizAttempts: QuizAttemptRecord[];
  weakTopics: WeakTopicSummary[];
  recordQuizAttempt: (input: RecordQuizAttemptInput) => Promise<QuizAttemptRecord | null>;
}

const StudyWorkspaceContext = createContext<StudyWorkspaceContextValue | null>(null);

interface StudyWorkspaceProviderProps {
  children: React.ReactNode;
  bookId: string;
  bookSlug: string;
  bookTitle: string;
  totalPages: number;
  currentPage: number;
  onNavigateToPage: (page: number) => void;
  pdfViewerRef: React.RefObject<OriginalPdfViewerHandle | null>;
  activeRightPanelTab: "studio" | "lecturer";
  setActiveRightPanelTab: (tab: "studio" | "lecturer") => void;
  activeLectureSessionId: string | null;
  setActiveLectureSessionId: (id: string | null) => void;
}

export function StudyWorkspaceProvider(props: StudyWorkspaceProviderProps) {
  return <BookWorkspace key={`${props.bookId}:${props.bookSlug}`} {...props} />;
}

function BookWorkspace({
  children,
  bookId,
  bookSlug,
  bookTitle,
  totalPages,
  currentPage,
  onNavigateToPage,
  pdfViewerRef,
  activeRightPanelTab,
  setActiveRightPanelTab,
  activeLectureSessionId,
  setActiveLectureSessionId,
}: StudyWorkspaceProviderProps) {
  const [lecturerViewport, setLecturerViewport] = useState<LecturerViewport>({
    x: 0,
    y: 0,
    zoom: 0.85,
  });
  const [annotations, setAnnotations] = useState<StudyAnnotationRecord[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttemptRecord[]>([]);
  const [weakTopics, setWeakTopics] = useState<WeakTopicSummary[]>([]);

  const [failedNotes, setFailedNotes] = useState<string[]>([]);
  const pending = React.useRef(new Map<string, AddAnnotationInput>());
  const saving = React.useRef(new Set<string>());
  const [savingNotes, setSavingNotes] = useState<ReadonlySet<string>>(new Set());
  // Only the latest GET can apply. Protect IDs mutated during its lifetime,
  // including IDs absent from state because of an optimistic dismissal.
  const activeRefresh = React.useRef<Set<string> | null>(null);

  const setSaving = useCallback((id: string, busy: boolean) => {
    if (busy) {
      saving.current.add(id);
      activeRefresh.current?.add(id);
    } else {
      saving.current.delete(id);
    }
    setSavingNotes(new Set(saving.current));
  }, []);

  const refreshAnnotations = useCallback(async () => {
    if (!bookSlug) return;
    const protectedIds = new Set(saving.current);
    activeRefresh.current = protectedIds;
    try {
      const res = await fetch(
        `/api/annotations?bookSlug=${encodeURIComponent(bookSlug)}`
      );
      if (!res.ok) return;
      const data = await res.json();
      if (activeRefresh.current !== protectedIds || !Array.isArray(data?.annotations)) return;
      const incoming: StudyAnnotationRecord[] = data.annotations;
      setAnnotations(prev => [
        ...prev.filter(n => n._id.startsWith("local-") || protectedIds.has(n._id)),
        ...incoming.filter(n => !protectedIds.has(n._id)),
      ]);
    } catch {
      // Non-fatal in offline/unauthenticated mode
    } finally {
      if (activeRefresh.current === protectedIds) activeRefresh.current = null;
    }
  }, [bookSlug]);

  useEffect(() => {
    let cancelled = false;
    void refreshAnnotations();
    if (bookId) {
      void (async () => {
        try {
          const res = await fetch(
            `/api/qbank/attempts?bookId=${encodeURIComponent(bookId)}`
          );
          if (!res.ok || cancelled) return;
          const data = await res.json();
          if (!cancelled && Array.isArray(data?.attempts)) {
            setQuizAttempts(data.attempts);
          }
          if (!cancelled && Array.isArray(data?.weakTopics)) {
            setWeakTopics(data.weakTopics);
          }
        } catch {
          // Non-fatal
        }
      })();
    }
    return () => {
      cancelled = true;
      activeRefresh.current = null;
    };
  }, [bookId, refreshAnnotations]);

  const saveNote = useCallback(async (id: string): Promise<StudyAnnotationRecord | null> => {
    const input = pending.current.get(id);
    if (!input || saving.current.has(id)) return null;
    setSaving(id, true);
    setFailedNotes(prev => prev.filter(key => key !== id));
    try {
      const res = await fetch("/api/annotations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ bookId, bookSlug, ...input }),
      });
      const saved: StudyAnnotationRecord | undefined = res.ok ? (await res.json()).annotation : undefined;
      if (!saved?._id) throw new Error("Note not saved");
      activeRefresh.current?.add(saved._id);
      pending.current.delete(id);
      setAnnotations(prev => prev.filter(n => n._id !== saved._id).map(n => n._id === id ? saved : n));
      return saved;
    } catch {
      setFailedNotes(prev => [...prev, id]);
      return null;
    } finally {
      setSaving(id, false);
    }
  }, [bookId, bookSlug, setSaving]);

  const addAnnotation = useCallback(
    async (input: AddAnnotationInput): Promise<StudyAnnotationRecord | null> => {
      const optimisticId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date().toISOString();
      const optimistic: StudyAnnotationRecord = {
        _id: optimisticId,
        clerkId: "",
        bookId,
        bookSlug,
        anchorType: input.anchorType,
        pageNumber: input.pageNumber,
        canvasNodeId: input.canvasNodeId,
        quote: input.quote,
        content: input.content,
        extractedPearls: input.extractedPearls,
        imageUrl: input.imageUrl,
        author: input.author || "user",
        lectureSessionId: input.lectureSessionId,
        dismissed: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setAnnotations((prev) => [optimistic, ...prev]);

      pending.current.set(optimisticId, input);
      return saveNote(optimisticId);
    },
    [bookId, bookSlug, saveNote]
  );

  const patchNote = useCallback(async (
    annotationId: string,
    changes: { dismissed: true } | { content: string }
  ) => {
    setSaving(annotationId, true);
    try {
      await fetch(`/api/annotations/${encodeURIComponent(annotationId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
    } catch {
      // Ignore transient failure
    } finally {
      setSaving(annotationId, false);
    }
  }, [setSaving]);

  const dismissAnnotation = useCallback(async (annotationId: string) => {
    if (saving.current.has(annotationId)) return;
    pending.current.delete(annotationId);
    setFailedNotes(prev => prev.filter(key => key !== annotationId));
    setAnnotations((prev) => prev.filter((a) => a._id !== annotationId));
    if (annotationId.startsWith("local-")) return;
    await patchNote(annotationId, { dismissed: true });
  }, [patchNote]);

  const updateAnnotation = useCallback(async (annotationId: string, content: string) => {
    const clean = content.trim();
    if (!clean || saving.current.has(annotationId)) return;
    const draft = pending.current.get(annotationId);
    if (draft) pending.current.set(annotationId, { ...draft, content: clean });
    setAnnotations((prev) =>
      prev.map((a) => (a._id === annotationId ? { ...a, content: clean } : a))
    );
    if (annotationId.startsWith("local-")) return;
    await patchNote(annotationId, { content: clean });
  }, [patchNote]);

  const recordQuizAttempt = useCallback(
    async (input: RecordQuizAttemptInput): Promise<QuizAttemptRecord | null> => {
      try {
        const res = await fetch("/api/qbank/attempts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookId,
            bookSlug,
            ...input,
          }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (data?.attempt) {
          setQuizAttempts((prev) => [data.attempt, ...prev]);
          if (!input.isCorrect && input.topicTitle) {
            setWeakTopics((prev) => {
              const existing = prev.find((w) => w.topicTitle === input.topicTitle);
              if (existing) {
                return prev.map((w) =>
                  w.topicTitle === input.topicTitle
                    ? { ...w, incorrectCount: w.incorrectCount + 1 }
                    : w
                );
              }
              return [...prev, { topicTitle: input.topicTitle, incorrectCount: 1 }];
            });
          }
          return data.attempt as QuizAttemptRecord;
        }
      } catch {
        // Non-fatal
      }
      return null;
    },
    [bookId, bookSlug]
  );

  const pageAnnotationCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const ann of annotations) {
      if (!ann.dismissed && ann.anchorType === "pdf_page" && ann.pageNumber) {
        counts[ann.pageNumber] = (counts[ann.pageNumber] || 0) + 1;
      }
    }
    return counts;
  }, [annotations]);

  const value = useMemo<StudyWorkspaceContextValue>(
    () => ({
      bookId,
      bookSlug,
      bookTitle,
      totalPages,
      currentPage,
      onNavigateToPage,
      pdfViewerRef,
      activeRightPanelTab,
      setActiveRightPanelTab,
      activeLectureSessionId,
      setActiveLectureSessionId,
      lecturerViewport,
      setLecturerViewport,
      annotations,
      savingNotes,
      failedNotes,
      retryNote: saveNote,
      pageAnnotationCounts,
      addAnnotation,
      updateAnnotation,
      dismissAnnotation,
      refreshAnnotations,
      quizAttempts,
      weakTopics,
      recordQuizAttempt,
    }),
    [
      bookId,
      bookSlug,
      bookTitle,
      totalPages,
      currentPage,
      onNavigateToPage,
      pdfViewerRef,
      activeRightPanelTab,
      setActiveRightPanelTab,
      activeLectureSessionId,
      setActiveLectureSessionId,
      lecturerViewport,
      annotations,
      savingNotes,
      failedNotes,
      saveNote,
      pageAnnotationCounts,
      addAnnotation,
      updateAnnotation,
      dismissAnnotation,
      refreshAnnotations,
      quizAttempts,
      weakTopics,
      recordQuizAttempt,
    ]
  );

  return (
    <StudyWorkspaceContext.Provider value={value}>
      {children}
    </StudyWorkspaceContext.Provider>
  );
}

export function useStudyWorkspace() {
  const ctx = useContext(StudyWorkspaceContext);
  if (!ctx) {
    throw new Error("useStudyWorkspace must be used within StudyWorkspaceProvider");
  }
  return ctx;
}
