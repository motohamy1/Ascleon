"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
  getLecturerViewport: () => LecturerViewport;
  setLecturerViewport: (vp: LecturerViewport) => void;
  annotations: StudyAnnotationRecord[];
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

export function StudyWorkspaceProvider({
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
  const [lecturerViewport] = useState<LecturerViewport>({
    x: 0,
    y: 0,
    zoom: 0.85,
  });
  const lecturerViewportRef = useRef<LecturerViewport>({
    x: 0,
    y: 0,
    zoom: 0.85,
  });
  const setLecturerViewport = useCallback((vp: LecturerViewport) => {
    lecturerViewportRef.current = vp;
  }, []);
  const getLecturerViewport = useCallback(() => lecturerViewportRef.current, []);
  const [annotations, setAnnotations] = useState<StudyAnnotationRecord[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttemptRecord[]>([]);
  const [weakTopics, setWeakTopics] = useState<WeakTopicSummary[]>([]);

  const refreshAnnotations = useCallback(async () => {
    if (!bookSlug) return;
    try {
      const res = await fetch(
        `/api/annotations?bookSlug=${encodeURIComponent(bookSlug)}`
      );
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.annotations)) {
        setAnnotations(data.annotations);
      }
    } catch {
      // Non-fatal in offline/unauthenticated mode
    }
  }, [bookSlug]);

  useEffect(() => {
    let cancelled = false;
    if (bookSlug) {
      void (async () => {
        try {
          const res = await fetch(
            `/api/annotations?bookSlug=${encodeURIComponent(bookSlug)}`
          );
          if (!res.ok || cancelled) return;
          const data = await res.json();
          if (!cancelled && Array.isArray(data?.annotations)) {
            setAnnotations(data.annotations);
          }
        } catch {
          // Non-fatal in offline/unauthenticated mode
        }
      })();
    }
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
    };
  }, [bookSlug, bookId]);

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

      try {
        const res = await fetch("/api/annotations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookId,
            bookSlug,
            ...input,
          }),
        });
        if (!res.ok) return optimistic;
        const data = await res.json();
        if (data?.annotation) {
          setAnnotations((prev) =>
            prev.map((a) => (a._id === optimisticId ? data.annotation : a))
          );
          return data.annotation as StudyAnnotationRecord;
        }
      } catch {
        // Keep optimistic local annotation
      }
      return optimistic;
    },
    [bookId, bookSlug]
  );

  const dismissAnnotation = useCallback(async (annotationId: string) => {
    setAnnotations((prev) => prev.filter((a) => a._id !== annotationId));
    if (annotationId.startsWith("local-")) return;
    try {
      await fetch(`/api/annotations/${encodeURIComponent(annotationId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dismissed: true }),
      });
    } catch {
      // Ignore transient failure
    }
  }, []);

  const updateAnnotation = useCallback(async (annotationId: string, content: string) => {
    const clean = content.trim();
    if (!clean) return;
    setAnnotations((prev) =>
      prev.map((a) => (a._id === annotationId ? { ...a, content: clean } : a))
    );
    if (annotationId.startsWith("local-")) return;
    try {
      await fetch(`/api/annotations/${encodeURIComponent(annotationId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: clean }),
      });
    } catch {
      // Ignore transient failure
    }
  }, []);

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
      getLecturerViewport,
      setLecturerViewport,
      annotations,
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
      getLecturerViewport,
      setLecturerViewport,
      annotations,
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
