"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { warmLessonAudioContext } from "@/hooks/useLessonAudioEngine";
import { useLiveVoice } from "@/hooks/useLiveVoice";
import type { StudyLanguage } from "@/lib/language";
import {
  formatPrewarmedManifest,
  materializeArtifactFromToolCall,
} from "@/lib/lecturer/artifact-client";
import { DEFAULT_LECTURER_VOICE } from "@/lib/voice-config";
import type { InkStroke } from "@/lib/board/prng-sketch";
import type { BeatVectorData } from "@/types/whiteboard-video";
import type {
  ActiveLecturerQuestion,
  DoctorMood,
  LectureOutlineItem,
  LectureScope,
  LectureSectionSpec,
  LecturerPermissions,
  LecturerStageMode,
  LiveCanvasArtifact,
  PrewarmedAssetBank,
  ScopedPageDigest,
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

interface LectureSessionApiDTO {
  _id: string;
  clerkId: string;
  bookId: string;
  bookSlug: string;
  lessonBoardId?: string;
  pipelineVersion?: number;
  scopeHash: string;
  scope: LectureScope;
  language: StudyLanguage;
  voiceId: string;
  pinnedTtsModel?: string;
  currentSectionIndex: number;
  currentOffsetMs: number;
  stageMode?: LecturerStageMode;
  canvasItems?: LiveCanvasArtifact[];
  prewarmedAssets?: PrewarmedAssetBank | null;
  viewport: { x: number; y: number; zoom: number };
  permissions: LecturerPermissions;
  isFreeTrial: boolean;
  status: "bootstrapping" | "active" | "completed" | "failed";
  outline: LectureOutlineItem[];
  sections?: LectureSectionSpec[];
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
  }
  return { syncPdfPages: true, allowAiAnnotations: true };
}

function extractTrailingQuestion(text: string): string | null {
  const clean = text.trim();
  if (clean.length <= 18) return null;
  if (!/[?؟]$/.test(clean)) return null;
  const parts = clean.split(/(?<=[.!\n])\s+/);
  const last = (parts[parts.length - 1] || clean).trim();
  return last.length >= 12 ? last : clean;
}

function matchSpokenQuizOption(text: string, optionCount: number): number | null {
  const clean = text.trim().toLowerCase();
  if (!clean) return null;
  const letterMap: Record<string, number> = {
    a: 0,
    "1": 0,
    first: 0,
    "أ": 0,
    "ا": 0,
    "الأول": 0,
    "الاول": 0,
    b: 1,
    "2": 1,
    second: 1,
    "ب": 1,
    "التاني": 1,
    "الثاني": 1,
    c: 2,
    "3": 2,
    third: 2,
    "ج": 2,
    "التالت": 2,
    "الثالث": 2,
    d: 3,
    "4": 3,
    fourth: 3,
    "د": 3,
    "الرابع": 3,
    e: 4,
    "5": 4,
  };
  const stripped = clean.replace(/^(option|choice|answer|رقم|اختيار)\s+/i, "").replace(/[.!?؟]+$/, "");
  if (stripped in letterMap) {
    const idx = letterMap[stripped];
    return idx < optionCount ? idx : null;
  }
  return null;
}

export function useLecturerSession(
  language: StudyLanguage,
  voiceId = DEFAULT_LECTURER_VOICE,
  scopedSegments: ScopedPageDigest[] = []
) {
  const {
    bookId,
    bookTitle,
    currentPage,
    onNavigateToPage,
    pdfViewerRef,
    setActiveLectureSessionId,
    getLecturerViewport,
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
  const [activeQuestion, setActiveQuestion] = useState<ActiveLecturerQuestion | null>(null);
  const [questionWaitHint, setQuestionWaitHint] = useState(false);
  const [isLectureComplete, setIsLectureComplete] = useState(false);
  const [stepProgressByArtifactId, setStepProgressByArtifactId] = useState<
    Record<string, { maxStep: number; activeStep: number }>
  >({});
  const [activeMarkId, setActiveMarkId] = useState<string | null>(null);
  const [activePdfQuote, setActivePdfQuote] = useState<{
    pageNumber: number;
    quote: string;
  } | null>(null);
  const [isFollowing, setIsFollowing] = useState(true);
  const [isTextDetourOpen, setIsTextDetourOpen] = useState(false);
  const [isUserNoteOpen, setIsUserNoteOpen] = useState(false);
  const [pendingStudyPrompt, setPendingStudyPrompt] = useState<PendingStudyPrompt | null>(null);
  const [billingError, setBillingError] = useState<LecturerBillingError | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fallbackPageData, setFallbackPageData] = useState<{
    page: number;
    text: string;
  } | null>(null);
  const [clientScopedPages, setClientScopedPages] = useState<
    Array<{ pageNumber: number; content: string }>
  >([]);

  const prewarmedBankRef = useRef<PrewarmedAssetBank | null>(null);
  const continueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startWatchdogTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noiseRecoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const questionWaitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingContextQueueRef = useRef<string[]>([]);
  const turnsSinceLastVisualRef = useRef(0);
  const turnCountRef = useRef(0);
  const lastAiNoteAtRef = useRef(0);
  const hasModelActivityRef = useRef(false);
  const beatsWithVisualsRef = useRef<Set<number>>(new Set());
  const lastVisualSnapshotPageRef = useRef<number | null>(null);

  const sessionIdRef = useRef<string | null>(null);
  const scopeRef = useRef<LectureScope | null>(null);
  const outlineRef = useRef<LectureOutlineItem[]>([]);
  const activeBeatIndexRef = useRef<number>(0);
  const permissionsRef = useRef(permissions);
  const isPausedRef = useRef(isPaused);
  const activeQuestionRef = useRef<ActiveLecturerQuestion | null>(activeQuestion);
  const isCompleteRef = useRef(isLectureComplete);
  const phaseRef = useRef(phase);
  const canvasItemsRef = useRef(canvasItems);
  const stageModeRef = useRef(stageMode);
  const currentPageRef = useRef(currentPage);
  const scopedSegmentsRef = useRef(scopedSegments);
  const prevMicMutedRef = useRef<boolean>(true);
  const clientScopedPagesRef = useRef<Array<{ pageNumber: number; content: string }>>([]);

  useEffect(() => {
    sessionIdRef.current = sessionId;
    scopeRef.current = scope;
    outlineRef.current = outline;
    activeBeatIndexRef.current = activeBeatIndex;
    permissionsRef.current = permissions;
    isPausedRef.current = isPaused;
    activeQuestionRef.current = activeQuestion;
    isCompleteRef.current = isLectureComplete;
    phaseRef.current = phase;
    canvasItemsRef.current = canvasItems;
    stageModeRef.current = stageMode;
    currentPageRef.current = currentPage;
    scopedSegmentsRef.current = scopedSegments;
  }, [
    sessionId,
    scope,
    outline,
    activeBeatIndex,
    permissions,
    isPaused,
    activeQuestion,
    isLectureComplete,
    phase,
    canvasItems,
    stageMode,
    currentPage,
    scopedSegments,
  ]);

  const activeDigestText = useMemo(() => {
    const seg = scopedSegments.find((s) => s.pageNumber === currentPage);
    const fallback =
      fallbackPageData && fallbackPageData.page === currentPage
        ? fallbackPageData.text
        : "";
    return (seg?.textSnippet || fallback || "").trim();
  }, [scopedSegments, currentPage, fallbackPageData]);

  useEffect(() => {
    const seg = scopedSegments.find((s) => s.pageNumber === currentPage);
    if (seg?.textSnippet) {
      return;
    }
    let cancelled = false;
    void pdfViewerRef.current?.extractPageText(currentPage).then((txt) => {
      if (!cancelled && txt) {
        setFallbackPageData({ page: currentPage, text: txt.slice(0, 2000) });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentPage, scopedSegments, pdfViewerRef]);

  const extraDeclarations = useMemo(
    () => [] as ReadonlyArray<Record<string, unknown>>,
    []
  );

  const allTokenEndpointBody = useMemo(
    () => ({
      voiceName: voiceId,
      language,
      permissions,
      isMicMuted: true,
      clientScopedPages,
    }),
    [voiceId, language, permissions, clientScopedPages]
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

  const cancelNoiseRecoveryTimer = useCallback(() => {
    if (noiseRecoveryTimerRef.current) {
      clearTimeout(noiseRecoveryTimerRef.current);
      noiseRecoveryTimerRef.current = null;
    }
  }, []);

  const cancelQuestionWaitTimer = useCallback(() => {
    if (questionWaitTimerRef.current) {
      clearTimeout(questionWaitTimerRef.current);
      questionWaitTimerRef.current = null;
    }
    setQuestionWaitHint(false);
  }, []);

  const queueSilentContext = useCallback((memo: string) => {
    const clean = memo.trim();
    if (!clean) return;
    pendingContextQueueRef.current.push(clean);
    if (pendingContextQueueRef.current.length > 6) {
      pendingContextQueueRef.current.shift();
    }
  }, []);

  const sendCueWithContext = useCallback((cue: string) => {
    const queued = pendingContextQueueRef.current.splice(0);
    const fullMessage =
      queued.length > 0 ? `${queued.join("\n\n")}\n\n${cue}` : cue;
    return liveVoiceRef.current?.sendDirectorCue(fullMessage) ?? false;
  }, []);

  const setUserStageMode = useCallback((nextMode: LecturerStageMode) => {
    setStageModeState(nextMode);
    stageModeRef.current = nextMode;
    if (nextMode === "doctor_focus") {
      setIsDoctorSpotlight(false);
    }
  }, []);

  const pushPageSnapshotToDirector = useCallback(
    async (pageNum: number, cue?: string, force = false): Promise<boolean> => {
      if (!force && lastVisualSnapshotPageRef.current === pageNum) {
        return false;
      }
      const dataUrl = await pdfViewerRef.current?.capturePageRegion(pageNum, {
        xPct: 0,
        yPct: 0,
        widthPct: 1,
        heightPct: 1,
      });
      if (!dataUrl) return false;
      const sent = liveVoiceRef.current?.sendVisualSnapshot(dataUrl, cue) ?? false;
      if (sent) {
        lastVisualSnapshotPageRef.current = pageNum;
      }
      return sent;
    },
    [pdfViewerRef]
  );

  const capturePageForVoiceTool = useCallback(
    async (targetPage?: number): Promise<string | null> => {
      const pageNum = targetPage && targetPage >= 1 ? targetPage : currentPageRef.current;
      const dataUrl = await pdfViewerRef.current?.capturePageRegion(pageNum, {
        xPct: 0,
        yPct: 0,
        widthPct: 1,
        heightPct: 1,
      });
      return dataUrl ?? null;
    },
    [pdfViewerRef]
  );

  const clampPageToScope = useCallback((page: number): number => {
    const rounded = Math.max(1, Math.round(page));
    const sc = scopeRef.current;
    if (!sc) return rounded;
    return Math.max(sc.startPage, Math.min(sc.endPage, rounded));
  }, []);

  const syncPdfPageForAnchor = useCallback(
    (targetPage?: number) => {
      if (typeof targetPage !== "number" || targetPage < 1) {
        return;
      }
      const clampedPage = clampPageToScope(targetPage);
      if (clampedPage === currentPageRef.current) {
        return;
      }
      if (permissionsRef.current.syncPdfPages) {
        pdfViewerRef.current?.jumpToPage(clampedPage);
        onNavigateToPage(clampedPage);
      } else {
        setPendingStudyPrompt((prev) =>
          prev || {
            id: `prompt-${Date.now()}`,
            action: "flip_page",
            pageNumber: clampedPage,
          }
        );
      }
    },
    [clampPageToScope, onNavigateToPage, pdfViewerRef]
  );

  const ensureVisualForBeat = useCallback(
    (beatIdx: number): LiveCanvasArtifact | null => {
      if (beatsWithVisualsRef.current.has(beatIdx)) {
        return null;
      }

      const beat = outlineRef.current[beatIdx];
      const targetPage = beat?.pageAnchor || scopeRef.current?.startPage || currentPageRef.current;
      const usedIds = new Set(canvasItemsRef.current.map((item) => item.id));

      const prewarmedMatch =
        prewarmedBankRef.current?.assets.find(
          (a) => !usedIds.has(a.id) && a.pageAnchor === targetPage
        ) ||
        prewarmedBankRef.current?.assets.find((a) => !usedIds.has(a.id));

      let fallbackArtifact: LiveCanvasArtifact | null = null;
      if (prewarmedMatch) {
        fallbackArtifact = {
          ...prewarmedMatch,
          createdAt: new Date().toISOString(),
          status: prewarmedMatch.kind === "visual_sketch" && !prewarmedMatch.vectorData ? "loading" : "ready",
        };
      } else {
        const seg =
          scopedSegmentsRef.current.find((s) => s.pageNumber === targetPage) ||
          scopedSegmentsRef.current[0];
        const rawSnippet = (seg?.textSnippet || "").trim();
        const bulletSentences = rawSnippet
          .split(/(?<=[.!?؟])\s+|\n+/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 16)
          .slice(0, 4);

        const title = beat?.title || scopeRef.current?.topicTitle || `Page ${targetPage} Focus`;
        const summary =
          bulletSentences[0] ||
          (seg?.headings?.length ? seg.headings.join(" · ") : `Core mechanism and clinical reasoning from page ${targetPage}.`);

        fallbackArtifact = {
          id: `beat-card-${beatIdx}-${Date.now().toString(36).slice(-4)}`,
          kind: "clinical_card",
          cardVariant: beat?.clinicalPhase === "clinical_pearl" ? "pearl" : "summary",
          title,
          pageAnchor: targetPage,
          createdAt: new Date().toISOString(),
          status: "ready",
          summary,
          bullets: bulletSentences.slice(1),
        };
      }

      if (!fallbackArtifact) return null;

      beatsWithVisualsRef.current.add(beatIdx);
      turnsSinceLastVisualRef.current = 0;
      setIsDoctorSpotlight(false);
      setCanvasItems((prev) => [...prev, fallbackArtifact!]);
      canvasItemsRef.current = [...canvasItemsRef.current, fallbackArtifact];
      setActiveArtifactId(fallbackArtifact.id);
      setStageModeState("canvas_focus");
      stageModeRef.current = "canvas_focus";
      syncPdfPageForAnchor(fallbackArtifact.pageAnchor);
      return fallbackArtifact;
    },
    [syncPdfPageForAnchor]
  );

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
      __scheduling: "SILENT" | "WHEN_IDLE" | "INTERRUPT" | "AUTO_SPEAK_IF_SILENT";
      output: Record<string, unknown>;
    } | null> => {
      hasModelActivityRef.current = true;
      cancelStartWatchdog();
      cancelNoiseRecoveryTimer();
      const { name, args } = call;

      if (name === "set_lecturer_stage") {
        const requestedMode =
          args.mode === "canvas_focus" ? "canvas_focus" : "doctor_focus";
        if (typeof args.mood === "string") {
          setDoctorMood(args.mood as DoctorMood);
        }

        if (requestedMode === "doctor_focus" && canvasItemsRef.current.length > 0) {
          setIsDoctorSpotlight(true);
          return {
            __scheduling: "AUTO_SPEAK_IF_SILENT",
            output: {
              ok: true,
              stageMode: "canvas_focus",
              spotlight: true,
            },
          };
        }

        setIsDoctorSpotlight(false);
        setStageModeState(requestedMode);
        stageModeRef.current = requestedMode;
        return {
          __scheduling: "AUTO_SPEAK_IF_SILENT",
          output: {
            ok: true,
            stageMode: requestedMode,
          },
        };
      }

      if (name === "mark_lecture_progress") {
        const rawBeat = Number(args.beatIndex);
        if (Number.isFinite(rawBeat) && rawBeat >= 0) {
          const clamped = Math.round(rawBeat);
          setActiveBeatIndex(clamped);
          activeBeatIndexRef.current = clamped;
        }
        if (args.isLectureComplete === true) {
          setIsLectureComplete(true);
        }
        return {
          __scheduling: "SILENT",
          output: { ok: true },
        };
      }

      if (name === "focus_teaching_step") {
        const rawStep = Math.max(0, Math.round(Number(args.stepIndex) || 0));
        const requestedId =
          typeof args.artifactId === "string" && args.artifactId.trim()
            ? args.artifactId.trim()
            : "";
        const targetArtifact =
          (requestedId
            ? canvasItemsRef.current.find((a) => a.id === requestedId)
            : undefined) ||
          [...canvasItemsRef.current].reverse().find((a) => a.kind === "whiteboard") ||
          canvasItemsRef.current[canvasItemsRef.current.length - 1];

        if (targetArtifact) {
          setActiveArtifactId(targetArtifact.id);
          setStepProgressByArtifactId((prev) => {
            const cur = prev[targetArtifact.id];
            return {
              ...prev,
              [targetArtifact.id]: {
                maxStep: Math.max(cur?.maxStep ?? 0, rawStep),
                activeStep: rawStep,
              },
            };
          });
          setActiveMarkId(`${targetArtifact.id}-op-${rawStep}`);
        }

        const rawPage = Number(args.pdfPage);
        const quote = typeof args.pdfQuote === "string" ? args.pdfQuote.trim() : "";
        if (Number.isFinite(rawPage) && rawPage >= 1) {
          const clampedPage = clampPageToScope(rawPage);
          if (permissionsRef.current.syncPdfPages) {
            pdfViewerRef.current?.jumpToPage(clampedPage);
            onNavigateToPage(clampedPage);
          }
          if (quote) {
            setActivePdfQuote({ pageNumber: clampedPage, quote });
            pdfViewerRef.current?.highlightTemporaryQuote?.(clampedPage, quote);
          }
        } else if (quote) {
          setActivePdfQuote({ pageNumber: currentPageRef.current, quote });
          pdfViewerRef.current?.highlightTemporaryQuote?.(currentPageRef.current, quote);
        }

        return {
          __scheduling: "SILENT",
          output: {
            ok: true,
            artifactId: targetArtifact?.id || null,
            stepIndex: rawStep,
            activeMarkId: targetArtifact ? `${targetArtifact.id}-op-${rawStep}` : null,
          },
        };
      }

      if (name === "ask_student_question") {
        const question = String(args.question || "").trim();
        if (!question) {
          return {
            __scheduling: "AUTO_SPEAK_IF_SILENT",
            output: { ok: false, error: "Empty question" },
          };
        }
        const rawPage = Number(args.pageAnchor);
        const pageAnchor =
          Number.isFinite(rawPage) && rawPage >= 1
            ? Math.round(rawPage)
            : currentPageRef.current;

        const qObj: ActiveLecturerQuestion = {
          id: `oral-q-${Date.now()}`,
          kind: "oral",
          question,
          hint: typeof args.hint === "string" ? args.hint.trim() : undefined,
          pageAnchor,
          askedAt: Date.now(),
        };
        cancelContinueTimer();
        setActiveQuestion(qObj);
        activeQuestionRef.current = qObj;
        setQuestionWaitHint(false);
        setDoctorMood("questioning");

        const micMuted = liveVoiceRef.current?.isMuted ?? true;
        return {
          __scheduling: "AUTO_SPEAK_IF_SILENT",
          output: {
            ok: true,
            micStatus: micMuted ? "MUTED" : "OPEN",
            instruction:
              "Ask the student this question clearly aloud if you have not spoken it yet, tell them how to respond based on micStatus, then stop speaking and wait.",
          },
        };
      }

      if (name === "control_source_study") {
        const action = args.action === "pin_note" ? "pin_note" : "flip_page";
        const rawPage = Number(args.pageNumber);
        const pageNumber = clampPageToScope(
          Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : currentPageRef.current
        );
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
          await addAnnotation({
            anchorType: "pdf_page",
            pageNumber,
            quote: quote || undefined,
            content: noteText,
            author: "ai",
            lectureSessionId: sessionIdRef.current || undefined,
          });
          return {
            __scheduling: "SILENT",
            output: { ok: true, pinned: true, pageNumber },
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
          prewarmedBankRef.current,
          scopeRef.current
        );
        if (!rawArtifact) {
          return {
            __scheduling: "AUTO_SPEAK_IF_SILENT",
            output: { ok: false, error: "Could not materialize visual artifact." },
          };
        }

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
        beatsWithVisualsRef.current.add(activeBeatIndexRef.current);
        setIsDoctorSpotlight(false);
        setCanvasItems((prev) => [...prev, artifact]);
        canvasItemsRef.current = [...canvasItemsRef.current, artifact];
        setActiveArtifactId(artifact.id);
        setActiveMarkId(
          artifact.kind === "whiteboard" ? `${artifact.id}-op-0` : artifact.id
        );
        if (artifact.kind === "whiteboard") {
          setStepProgressByArtifactId((prev) => ({
            ...prev,
            [artifact.id]: { maxStep: 0, activeStep: 0 },
          }));
        }
        setStageModeState("canvas_focus");
        stageModeRef.current = "canvas_focus";

        if (name === "present_whiteboard") {
          setDoctorMood("drawing");
        } else if (name === "present_checkpoint_quiz" && artifact.quizSpec) {
          setDoctorMood("questioning");
          const qObj: ActiveLecturerQuestion = {
            id: `quiz-q-${artifact.id}`,
            kind: "quiz",
            artifactId: artifact.id,
            question: artifact.quizSpec.question,
            options: artifact.quizSpec.options,
            correctIndex: artifact.quizSpec.correctIndex,
            rationale: artifact.quizSpec.rationale,
            pageAnchor: artifact.pageAnchor,
            askedAt: Date.now(),
          };
          cancelContinueTimer();
          setActiveQuestion(qObj);
          activeQuestionRef.current = qObj;
          setQuestionWaitHint(false);
        } else {
          setDoctorMood("explaining");
        }

        syncPdfPageForAnchor(artifact.pageAnchor);

        if (
          artifact.kind === "visual_sketch" &&
          artifact.visualKind === "pdf_figure" &&
          artifact.figureRef?.pageNumber
        ) {
          void pushPageSnapshotToDirector(
            artifact.figureRef.pageNumber,
            `[Source PDF page ${artifact.figureRef.pageNumber} attached — inspect the figure and walk the student through its mechanism.]`
          );
        }

        if (
          artifact.kind === "clinical_card" &&
          artifact.cardVariant === "pearl" &&
          permissionsRef.current.allowAiAnnotations &&
          artifact.summary &&
          Date.now() - lastAiNoteAtRef.current > 20_000
        ) {
          lastAiNoteAtRef.current = Date.now();
          void addAnnotation({
            anchorType: "pdf_page",
            pageNumber: clampPageToScope(artifact.pageAnchor || currentPageRef.current),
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

        if (name === "present_checkpoint_quiz") {
          const micMuted = liveVoiceRef.current?.isMuted ?? true;
          return {
            __scheduling: "AUTO_SPEAK_IF_SILENT",
            output: {
              ok: true,
              displayedArtifactId: artifact.id,
              kind: artifact.kind,
              stageMode: "canvas_focus",
              micStatus: micMuted ? "MUTED" : "OPEN",
              instruction:
                "Ask the student this question clearly aloud if you have not spoken it yet, tell them how to respond based on micStatus, then stop speaking and wait.",
            },
          };
        }

        return {
          __scheduling: "AUTO_SPEAK_IF_SILENT",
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
      cancelContinueTimer,
      cancelNoiseRecoveryTimer,
      cancelStartWatchdog,
      clampPageToScope,
      pushPageSnapshotToDirector,
      syncPdfPageForAnchor,
      triggerAsyncVisualGeneration,
    ]
  );

  const handleTurnDrain = useCallback(
    (lastMentorText: string) => {
      hasModelActivityRef.current = true;
      cancelStartWatchdog();
      cancelContinueTimer();
      cancelNoiseRecoveryTimer();

      if (
        phaseRef.current !== "live" ||
        isPausedRef.current ||
        isCompleteRef.current
      ) {
        return;
      }

      if (activeQuestionRef.current) {
        cancelQuestionWaitTimer();
        questionWaitTimerRef.current = setTimeout(() => {
          questionWaitTimerRef.current = null;
          if (activeQuestionRef.current && phaseRef.current === "live") {
            setQuestionWaitHint(true);
          }
        }, 30_000);
        return;
      }

      const trailingQ = extractTrailingQuestion(lastMentorText);
      if (trailingQ) {
        const oralQ: ActiveLecturerQuestion = {
          id: `oral-auto-${Date.now()}`,
          kind: "oral",
          question: trailingQ,
          pageAnchor: currentPageRef.current,
          askedAt: Date.now(),
        };
        setActiveQuestion(oralQ);
        activeQuestionRef.current = oralQ;
        setDoctorMood("questioning");
        cancelQuestionWaitTimer();
        questionWaitTimerRef.current = setTimeout(() => {
          questionWaitTimerRef.current = null;
          if (activeQuestionRef.current && phaseRef.current === "live") {
            setQuestionWaitHint(true);
          }
        }, 30_000);
        return;
      }

      const completedTurnIdx = turnCountRef.current;
      turnCountRef.current += 1;
      turnsSinceLastVisualRef.current += 1;

      continueTimerRef.current = setTimeout(() => {
        continueTimerRef.current = null;
        const lv = liveVoiceRef.current;
        if (
          !lv ||
          phaseRef.current !== "live" ||
          isPausedRef.current ||
          activeQuestionRef.current ||
          isCompleteRef.current
        ) {
          return;
        }
        if (lv.status === "listening") {
          const outlineList = outlineRef.current;
          const curIdx = activeBeatIndexRef.current;
          const isOpeningTransition =
            completedTurnIdx === 0 && canvasItemsRef.current.length === 0;

          let targetBeatIdx = curIdx;
          if (!isOpeningTransition && outlineList.length > 0 && beatsWithVisualsRef.current.has(curIdx)) {
            targetBeatIdx = Math.min(outlineList.length - 1, curIdx + 1);
          }

          if (targetBeatIdx !== curIdx) {
            setActiveBeatIndex(targetBeatIdx);
            activeBeatIndexRef.current = targetBeatIdx;
          }

          if (
            isOpeningTransition ||
            turnsSinceLastVisualRef.current >= 1 ||
            canvasItemsRef.current.length === 0
          ) {
            ensureVisualForBeat(targetBeatIdx);
          }

          const beat = outlineList[targetBeatIdx];
          const beatPage = beat?.pageAnchor || currentPageRef.current;
          const segDigest = scopedSegmentsRef.current.find(
            (s) => s.pageNumber === beatPage
          );
          if (segDigest?.hasVisualHint) {
            void pushPageSnapshotToDirector(
              beatPage,
              `[Page ${beatPage} visual attached for Beat ${targetBeatIdx + 1}]`
            );
          }

          const isFinalBeat =
            outlineList.length > 0 &&
            targetBeatIdx >= outlineList.length - 1 &&
            beatsWithVisualsRef.current.has(targetBeatIdx);

          const syncNoteHint = permissionsRef.current.allowAiAnnotations
            ? " Pin any high-yield exam pearl via control_source_study if relevant."
            : "";

          const beatLabel = beat
            ? `Beat ${targetBeatIdx + 1}/${outlineList.length}: "${beat.title}" (p. ${beat.pageAnchor})`
            : `next concept`;

          const cue = isFinalBeat
            ? `[DIRECTOR_CONTINUE_LECTURE]: Wrap up ${beatLabel} with a high-yield clinical synthesis, project a final recall checkpoint via present_checkpoint_quiz, and mark mark_lecture_progress({ beatIndex: ${targetBeatIdx}, beatTitle: "${beat?.title || "Summary"}", isLectureComplete: true }).`
            : `[DIRECTOR_CONTINUE_LECTURE]: Teach ${beatLabel} deeply (intuition, step-by-step causal mechanism, and exam traps). Switch to canvas_focus and project a rich visual via present_whiteboard, present_clinical_card, present_infographic_chart, or present_visual_illustration.${syncNoteHint}`;

          sendCueWithContext(cue);
        }
      }, 950);
    },
    [
      cancelContinueTimer,
      cancelNoiseRecoveryTimer,
      cancelQuestionWaitTimer,
      cancelStartWatchdog,
      ensureVisualForBeat,
      pushPageSnapshotToDirector,
      sendCueWithContext,
    ]
  );

  const handleUserSpeechTurn = useCallback(
    (text: string) => {
      hasModelActivityRef.current = true;
      cancelNoiseRecoveryTimer();
      cancelContinueTimer();
      cancelStartWatchdog();

      const q = activeQuestionRef.current;
      if (!q) return;

      const clean = text.trim();
      if (q.kind === "quiz" && q.options && q.options.length > 0) {
        const matchedIdx = matchSpokenQuizOption(clean, q.options.length);
        if (matchedIdx !== null && q.artifactId) {
          cancelQuestionWaitTimer();
          setActiveQuestion(null);
          activeQuestionRef.current = null;
          setCanvasItems((prev) =>
            prev.map((item) =>
              item.id === q.artifactId ? { ...item, answeredIndex: matchedIdx } : item
            )
          );
          setDoctorMood(matchedIdx === q.correctIndex ? "emphasizing" : "explaining");
          return;
        }
      }

      if (clean.length < 3) {
        return;
      }

      cancelQuestionWaitTimer();
      setActiveQuestion(null);
      activeQuestionRef.current = null;
    },
    [
      cancelContinueTimer,
      cancelNoiseRecoveryTimer,
      cancelQuestionWaitTimer,
      cancelStartWatchdog,
    ]
  );

  const handleInterrupted = useCallback(() => {
    cancelContinueTimer();
    cancelNoiseRecoveryTimer();
    if (
      phaseRef.current !== "live" ||
      isPausedRef.current ||
      activeQuestionRef.current ||
      isCompleteRef.current
    ) {
      return;
    }
    noiseRecoveryTimerRef.current = setTimeout(() => {
      noiseRecoveryTimerRef.current = null;
      if (
        phaseRef.current === "live" &&
        !isPausedRef.current &&
        !activeQuestionRef.current &&
        !isCompleteRef.current &&
        liveVoiceRef.current?.status === "listening"
      ) {
        sendCueWithContext(
          "[DIRECTOR_RESUME_AFTER_NOISE]: Brief ambient noise interrupted playback. Continue seamlessly from where you stopped."
        );
      }
    }, 3500);
  }, [cancelContinueTimer, cancelNoiseRecoveryTimer, sendCueWithContext]);

  const studyScopeForVoice = useMemo(
    () =>
      scope
        ? {
            type: scope.type,
            startPage: scope.startPage,
            endPage: scope.endPage,
            topicTitle: scope.topicTitle,
          }
        : undefined,
    [scope]
  );

  const liveVoice = useLiveVoice({
    bookId,
    bookTitle,
    pageNumber: currentPage,
    pageText: activeDigestText,
    studyScope: studyScopeForVoice,
    language,
    voiceName: voiceId,
    teachingMode: "lecture",
    isMuted: true,
    isOutputMuted: isPaused,
    customTokenEndpoint: sessionId
      ? `/api/lecturer/sessions/${encodeURIComponent(sessionId)}/live-token`
      : undefined,
    customTokenBody: allTokenEndpointBody,
    extraToolDeclarations: extraDeclarations,
    onCustomToolCall: handleCustomToolCall,
    onCapturePageVisual: capturePageForVoiceTool,
    onNavigateToPage,
    allowMicFallback: true,
    onTurnDrain: handleTurnDrain,
    onUserSpeechTurn: handleUserSpeechTurn,
    onInterrupted: handleInterrupted,
  });

  useEffect(() => {
    liveVoiceRef.current = liveVoice;
  }, [liveVoice]);

  useEffect(() => {
    if (prevMicMutedRef.current === liveVoice.isMuted) return;
    prevMicMutedRef.current = liveVoice.isMuted;
    if (phaseRef.current === "live") {
      queueSilentContext(
        `[MIC STATUS]: Student microphone is now ${
          liveVoice.isMuted
            ? "MUTED (invite on-screen clicks/text or unmuting when asking a question)"
            : "LIVE (student can speak answers aloud or use on-screen controls)"
        }.`
      );
    }
  }, [liveVoice.isMuted, queueSilentContext]);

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
            currentSectionIndex: activeBeatIndexRef.current,
            viewport: getLecturerViewport(),
            permissions: permissionsRef.current,
            stageMode: stageModeRef.current,
            canvasItems: canvasItemsRef.current,
            status: isCompleteRef.current ? "completed" : "active",
          }),
        });
      } catch {
      }
    },
    [getLecturerViewport]
  );

  useEffect(() => {
    if (!sessionId || phase !== "live") return;
    if (stateSyncTimerRef.current) clearTimeout(stateSyncTimerRef.current);
    stateSyncTimerRef.current = setTimeout(() => {
      void flushSessionState(false);
    }, 2200);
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
    flushSessionState,
  ]);

  useEffect(() => {
    return () => {
      cancelContinueTimer();
      cancelStartWatchdog();
      cancelNoiseRecoveryTimer();
      cancelQuestionWaitTimer();
      liveVoiceRef.current?.disconnect();
      void flushSessionState(true);
    };
  }, [
    cancelContinueTimer,
    cancelNoiseRecoveryTimer,
    cancelQuestionWaitTimer,
    cancelStartWatchdog,
    flushSessionState,
  ]);

  const collectClientScopedPages = useCallback(
    async (
      targetScope: LectureScope
    ): Promise<Array<{ pageNumber: number; content: string }>> => {
      const extractor = pdfViewerRef.current?.extractPageText;
      if (!extractor) return [];
      const pagesToExtract: number[] = [];
      for (let p = targetScope.startPage; p <= targetScope.endPage; p++) {
        const seg = scopedSegmentsRef.current.find((s) => s.pageNumber === p);
        if (!seg || (seg.textSnippet || "").trim().length < 80) {
          pagesToExtract.push(p);
        }
        if (pagesToExtract.length >= 8) break;
      }
      if (pagesToExtract.length === 0) return [];
      const results = await Promise.all(
        pagesToExtract.map(async (pageNumber) => {
          try {
            const raw = await extractor(pageNumber);
            const content = String(raw || "").trim().slice(0, 3000);
            return content.length > 0 ? { pageNumber, content } : null;
          } catch {
            return null;
          }
        })
      );
      return results.filter(
        (item): item is { pageNumber: number; content: string } => item !== null
      );
    },
    [pdfViewerRef]
  );

  const triggerBackgroundPrewarm = useCallback(
    async (
      targetSessionId: string,
      clientScopedPages?: Array<{ pageNumber: number; content: string }>
    ) => {
      try {
        const res = await fetch(
          `/api/lecturer/sessions/${encodeURIComponent(targetSessionId)}/prewarm`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ clientScopedPages }),
          }
        );
        if (!res.ok) return;
        const data = await res.json();
        const bank = data?.prewarmedAssets as PrewarmedAssetBank | undefined;
        if (bank) {
          prewarmedBankRef.current = bank;
          if (Array.isArray(bank.roadmap) && bank.roadmap.length > 0) {
            setOutline(bank.roadmap);
            outlineRef.current = bank.roadmap;
          }
          queueSilentContext(
            `[SILENT ASSET BANK READY]\n${formatPrewarmedManifest(bank, bank.roadmap)}`
          );
        }
      } catch {
      }
    },
    [queueSilentContext]
  );

  const startSession = useCallback(
    async (requestedScope?: LectureScope, initialPermissions?: LecturerPermissions) => {
      warmLessonAudioContext();
      liveVoiceRef.current?.primeOutputAudio();
      cancelContinueTimer();
      cancelStartWatchdog();
      cancelNoiseRecoveryTimer();
      cancelQuestionWaitTimer();
      liveVoiceRef.current?.disconnect();

      sessionIdRef.current = null;
      pendingContextQueueRef.current = [];
      turnsSinceLastVisualRef.current = 0;
      turnCountRef.current = 0;
      lastAiNoteAtRef.current = 0;
      hasModelActivityRef.current = false;
      beatsWithVisualsRef.current = new Set();
      lastVisualSnapshotPageRef.current = null;

      setSessionId(null);
      setPhase("bootstrapping");
      phaseRef.current = "bootstrapping";
      setBillingError(null);
      setErrorMessage(null);
      setPendingStudyPrompt(null);
      setIsPaused(false);
      setActiveQuestion(null);
      activeQuestionRef.current = null;
      setQuestionWaitHint(false);
      setIsLectureComplete(false);
      setIsDoctorSpotlight(false);
      setActiveBeatIndex(0);
      activeBeatIndexRef.current = 0;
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
      }

      try {
        const res = await fetch("/api/lecturer/sessions", {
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
        const sessionDto = data.session as LectureSessionApiDTO | undefined;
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
        scopeRef.current = sessionDto.scope;
        setOutline(sessionDto.outline || []);
        outlineRef.current = sessionDto.outline || [];
        setCanvasItems(priorItems);
        canvasItemsRef.current = priorItems;
        setActiveArtifactId(
          priorItems.length > 0 ? priorItems[priorItems.length - 1].id : null
        );
        setStageModeState(initialStage);
        stageModeRef.current = initialStage;
        setDoctorMood("explaining");
        if (sessionDto.prewarmedAssets) {
          prewarmedBankRef.current = sessionDto.prewarmedAssets;
        }

        if (
          resolvedPermissions.syncPdfPages &&
          (currentPageRef.current < sessionDto.scope.startPage ||
            currentPageRef.current > sessionDto.scope.endPage)
        ) {
          pdfViewerRef.current?.jumpToPage(sessionDto.scope.startPage);
          onNavigateToPage(sessionDto.scope.startPage);
        }

        const clientPages = await collectClientScopedPages(sessionDto.scope);
        clientScopedPagesRef.current = clientPages;
        setClientScopedPages(clientPages);

        void triggerBackgroundPrewarm(sessionDto._id, clientPages);

        const ok = await liveVoiceRef.current?.connect({
          customTokenEndpoint: `/api/lecturer/sessions/${encodeURIComponent(
            sessionDto._id
          )}/live-token`,
          customTokenBody: {
            voiceName: voiceId,
            language,
            permissions: resolvedPermissions,
            isMicMuted: liveVoiceRef.current?.isMuted ?? true,
            clientScopedPages: clientPages,
          },
          forceFreshToken: true,
        });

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
            `[DIRECTOR_RESUME_LECTURE]: Welcome the student back warmly and continue teaching "${topicTitle}" deeply (${priorItems.length} visual(s) already on canvas).`
          );
        } else {
          sendCueWithContext(
            `[DIRECTOR_START_LECTURE]: Greet the student warmly in doctor_focus mode with a crisp 2-3 sentence clinical framing of "${topicTitle}", then pause cleanly so we transition into Beat 1 visuals.`
          );
        }

        startWatchdogTimerRef.current = setTimeout(() => {
          startWatchdogTimerRef.current = null;
          if (
            !hasModelActivityRef.current &&
            phaseRef.current === "live" &&
            !isPausedRef.current &&
            liveVoiceRef.current?.status === "listening"
          ) {
            sendCueWithContext(
              `[DIRECTOR_START_LECTURE]: Begin speaking your opening introduction to "${topicTitle}" aloud now.`
            );
          }
        }, 6000);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : "Failed to start lecture");
        setPhase("error");
        phaseRef.current = "error";
      }
    },
    [
      bookId,
      bookTitle,
      cancelContinueTimer,
      cancelNoiseRecoveryTimer,
      cancelQuestionWaitTimer,
      cancelStartWatchdog,
      collectClientScopedPages,
      language,
      onNavigateToPage,
      pdfViewerRef,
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
        isMicMuted: liveVoiceRef.current?.isMuted ?? true,
        clientScopedPages: clientScopedPagesRef.current,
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
    setIsPaused((prev) => {
      const next = !prev;
      if (next) {
        cancelContinueTimer();
        cancelNoiseRecoveryTimer();
        liveVoiceRef.current?.flushOutputAudio();
      } else if (!activeQuestionRef.current) {
        sendCueWithContext(
          "[DIRECTOR_RESUME_FROM_PAUSE]: Continue explaining cleanly from where you paused."
        );
      }
      return next;
    });
  }, [cancelContinueTimer, cancelNoiseRecoveryTimer, sendCueWithContext]);

  const askTypedQuestion = useCallback(
    (question: string) => {
      const clean = question.trim();
      if (!clean) return;
      cancelContinueTimer();
      cancelNoiseRecoveryTimer();
      cancelQuestionWaitTimer();
      setIsPaused(false);
      setActiveQuestion(null);
      activeQuestionRef.current = null;
      setIsTextDetourOpen(false);
      setDoctorMood("explaining");
      liveVoiceRef.current?.flushOutputAudio();
      const queued = pendingContextQueueRef.current.splice(0);
      const payload = queued.length > 0 ? `${queued.join("\n\n")}\n\n${clean}` : clean;
      liveVoiceRef.current?.sendTextMessage(payload);
    },
    [cancelContinueTimer, cancelNoiseRecoveryTimer, cancelQuestionWaitTimer]
  );

  const handleQuizAnswer = useCallback(
    (artifactId: string, selectedIndex: number, isCorrect: boolean, optionText: string) => {
      cancelContinueTimer();
      cancelNoiseRecoveryTimer();
      cancelQuestionWaitTimer();
      setActiveQuestion(null);
      activeQuestionRef.current = null;
      setCanvasItems((prev) =>
        prev.map((item) =>
          item.id === artifactId ? { ...item, answeredIndex: selectedIndex } : item
        )
      );
      setDoctorMood(isCorrect ? "emphasizing" : "explaining");
      sendCueWithContext(
        `[STUDENT_ANSWERED_QUIZ]: Student chose "${optionText}" (${
          isCorrect ? "CORRECT" : "INCORRECT"
        }). Acknowledge their answer warmly, explain the mechanism briefly, and advance the lecture.`
      );
    },
    [cancelContinueTimer, cancelNoiseRecoveryTimer, cancelQuestionWaitTimer, sendCueWithContext]
  );

  const submitQuestionAnswer = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      cancelContinueTimer();
      cancelNoiseRecoveryTimer();
      cancelQuestionWaitTimer();
      const currentQ = activeQuestionRef.current;
      setActiveQuestion(null);
      activeQuestionRef.current = null;
      setIsPaused(false);
      setDoctorMood("explaining");
      liveVoiceRef.current?.flushOutputAudio();
      sendCueWithContext(
        `[STUDENT_ANSWERED_CHECKPOINT]: For your question "${currentQ?.question || ""}", the student answered: "${clean}". Evaluate their reasoning warmly, reinforce or correct the mechanism concisely, and advance to the next beat.`
      );
    },
    [cancelContinueTimer, cancelNoiseRecoveryTimer, cancelQuestionWaitTimer, sendCueWithContext]
  );

  const requestQuestionHint = useCallback(() => {
    const currentQ = activeQuestionRef.current;
    if (!currentQ) return;
    cancelContinueTimer();
    cancelQuestionWaitTimer();
    setIsPaused(false);
    setDoctorMood("explaining");
    liveVoiceRef.current?.flushOutputAudio();
    sendCueWithContext(
      `[STUDENT_REQUESTED_HINT]: Give the student one concise clinical clue for "${currentQ.question}" without revealing the final answer, then stop and wait for their response.`
    );
  }, [cancelContinueTimer, cancelQuestionWaitTimer, sendCueWithContext]);

  const skipQuestionAndExplain = useCallback(() => {
    const currentQ = activeQuestionRef.current;
    cancelContinueTimer();
    cancelNoiseRecoveryTimer();
    cancelQuestionWaitTimer();
    setActiveQuestion(null);
    activeQuestionRef.current = null;
    setIsPaused(false);
    setDoctorMood("explaining");
    liveVoiceRef.current?.flushOutputAudio();
    sendCueWithContext(
      `[STUDENT_SKIPPED_QUESTION_EXPLAIN_NOW]: Explain the complete answer and underlying mechanism for "${
        currentQ?.question || "the checkpoint question"
      }" clearly, then proceed to the next teaching beat.`
    );
  }, [cancelContinueTimer, cancelNoiseRecoveryTimer, cancelQuestionWaitTimer, sendCueWithContext]);

  const reexplainConcept = useCallback(
    (artifact?: LiveCanvasArtifact) => {
      cancelContinueTimer();
      cancelNoiseRecoveryTimer();
      cancelQuestionWaitTimer();
      setActiveQuestion(null);
      activeQuestionRef.current = null;
      setIsPaused(false);
      setDoctorMood("explaining");
      if (artifact) {
        setActiveArtifactId(artifact.id);
        setStageModeState("canvas_focus");
        stageModeRef.current = "canvas_focus";
      }
      liveVoiceRef.current?.flushOutputAudio();
      const targetTitle =
        artifact?.title ||
        outlineRef.current[activeBeatIndexRef.current]?.title ||
        scopeRef.current?.topicTitle ||
        "this concept";
      const targetPage = artifact?.pageAnchor || currentPageRef.current;
      sendCueWithContext(
        `[DIRECTOR_REEXPLAIN_CONCEPT]: The student asked you to re-explain "${targetTitle}" (p. ${targetPage}). Slow down, build a fresh intuitive analogy, unpack the step-by-step causal mechanism from first principles, and project a clarifying whiteboard if helpful.`
      );
    },
    [cancelContinueTimer, cancelNoiseRecoveryTimer, cancelQuestionWaitTimer, sendCueWithContext]
  );

  const summarizeOnWhiteboard = useCallback(
    async (opts?: { artifact?: LiveCanvasArtifact; pageNumber?: number }) => {
      cancelContinueTimer();
      cancelNoiseRecoveryTimer();
      cancelQuestionWaitTimer();
      setActiveQuestion(null);
      activeQuestionRef.current = null;
      setIsPaused(false);
      setDoctorMood("drawing");
      setStageModeState("canvas_focus");
      stageModeRef.current = "canvas_focus";
      liveVoiceRef.current?.flushOutputAudio();

      const targetPage =
        opts?.artifact?.pageAnchor || opts?.pageNumber || currentPageRef.current;
      const subjectTitle =
        opts?.artifact?.title ||
        outlineRef.current[activeBeatIndexRef.current]?.title ||
        `Page ${targetPage}`;

      await pushPageSnapshotToDirector(
        targetPage,
        `[Source page ${targetPage} attached for whiteboard distillation of "${subjectTitle}"]`,
        true
      );

      sendCueWithContext(
        `[DIRECTOR_SUMMARIZE_ON_WHITEBOARD]: Immediately call present_whiteboard (drawKind: "flow", "compare", or "cycle") summarizing "${subjectTitle}" (p. ${targetPage}) into a clear, high-yield visual diagram on the Canvas, then walk the student through each step aloud.`
      );
    },
    [
      cancelContinueTimer,
      cancelNoiseRecoveryTimer,
      cancelQuestionWaitTimer,
      pushPageSnapshotToDirector,
      sendCueWithContext,
    ]
  );

  const explainPageFigure = useCallback(
    async (pageNumber?: number) => {
      const targetPage = pageNumber && pageNumber >= 1 ? pageNumber : currentPageRef.current;
      cancelContinueTimer();
      cancelNoiseRecoveryTimer();
      cancelQuestionWaitTimer();
      setActiveQuestion(null);
      activeQuestionRef.current = null;
      setIsPaused(false);
      setDoctorMood("explaining");
      liveVoiceRef.current?.flushOutputAudio();

      const figureArtifact: LiveCanvasArtifact = {
        id: `pdf-fig-${targetPage}-${Date.now().toString(36).slice(-4)}`,
        kind: "visual_sketch",
        visualKind: "pdf_figure",
        title: `Source Figure · Page ${targetPage}`,
        caption: `Inspecting diagram/figure from page ${targetPage}.`,
        pageAnchor: targetPage,
        figureRef: {
          pageNumber: targetPage,
          rectPct: { xPct: 0.04, yPct: 0.06, widthPct: 0.92, heightPct: 0.88 },
        },
        createdAt: new Date().toISOString(),
        status: "ready",
      };

      setCanvasItems((prev) => [...prev, figureArtifact]);
      canvasItemsRef.current = [...canvasItemsRef.current, figureArtifact];
      setActiveArtifactId(figureArtifact.id);
      setStageModeState("canvas_focus");
      stageModeRef.current = "canvas_focus";
      syncPdfPageForAnchor(targetPage);

      await pushPageSnapshotToDirector(
        targetPage,
        `[The student wants you to explain the figure/diagram on Page ${targetPage} attached here.]`,
        true
      );

      sendCueWithContext(
        `[DIRECTOR_EXPLAIN_PDF_FIGURE]: The student opened the figure/diagram on Page ${targetPage} on the Canvas. Examine the attached page image carefully and explain every arrow, curve, anatomical structure, and clinical mechanism shown.`
      );
    },
    [
      cancelContinueTimer,
      cancelNoiseRecoveryTimer,
      cancelQuestionWaitTimer,
      pushPageSnapshotToDirector,
      sendCueWithContext,
      syncPdfPageForAnchor,
    ]
  );

  const jumpToBeat = useCallback(
    (beatIndex: number) => {
      const list = outlineRef.current;
      if (list.length === 0) return;
      const clamped = Math.max(0, Math.min(list.length - 1, Math.round(beatIndex)));
      const beat = list[clamped];
      cancelContinueTimer();
      cancelNoiseRecoveryTimer();
      cancelQuestionWaitTimer();
      setActiveQuestion(null);
      activeQuestionRef.current = null;
      setIsPaused(false);
      setIsLectureComplete(false);
      setActiveBeatIndex(clamped);
      activeBeatIndexRef.current = clamped;
      setDoctorMood("explaining");
      liveVoiceRef.current?.flushOutputAudio();
      syncPdfPageForAnchor(beat.pageAnchor);
      ensureVisualForBeat(clamped);
      sendCueWithContext(
        `[DIRECTOR_JUMP_TO_BEAT]: Student jumped to Beat ${clamped + 1}/${list.length}: "${beat.title}" (p. ${beat.pageAnchor}). Teach this beat deeply from first principles with synchronized canvas visuals.`
      );
    },
    [
      cancelContinueTimer,
      cancelNoiseRecoveryTimer,
      cancelQuestionWaitTimer,
      ensureVisualForBeat,
      sendCueWithContext,
      syncPdfPageForAnchor,
    ]
  );

  const updatePermissions = useCallback(
    (patch: Partial<LecturerPermissions>) => {
      setPermissions((prev) => {
        const next = { ...prev, ...patch };
        permissionsRef.current = next;
        try {
          window.localStorage.setItem(PERMS_STORAGE_KEY, JSON.stringify(next));
        } catch {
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
    cancelContinueTimer();
    cancelStartWatchdog();
    cancelNoiseRecoveryTimer();
    cancelQuestionWaitTimer();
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
    outlineRef.current = [];
    setPendingStudyPrompt(null);
    setActiveQuestion(null);
    activeQuestionRef.current = null;
    setQuestionWaitHint(false);
    setIsDoctorSpotlight(false);
    setIsLectureComplete(false);
    setStepProgressByArtifactId({});
    setActiveMarkId(null);
    setActivePdfQuote(null);
    pdfViewerRef.current?.highlightTemporaryQuote?.(0, null);
  }, [
    cancelContinueTimer,
    cancelNoiseRecoveryTimer,
    cancelQuestionWaitTimer,
    cancelStartWatchdog,
    flushSessionState,
    setActiveLectureSessionId,
  ]);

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
    stepProgressByArtifactId,
    activeMarkId,
    activePdfQuote,
    isLectureComplete,
    permissions,
    updatePermissions,
    isPaused,
    togglePause,
    activeQuestion,
    questionWaitHint,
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
    submitQuestionAnswer,
    requestQuestionHint,
    skipQuestionAndExplain,
    reexplainConcept,
    summarizeOnWhiteboard,
    explainPageFigure,
    jumpToBeat,
    resetToTopicPicker,
  };
}
