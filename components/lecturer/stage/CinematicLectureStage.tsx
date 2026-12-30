"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  type Node,
  type NodeChangeset,
  type NodeTypes,
  type OnNodesChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  BookOpen,
  Captions,
  CornerDownLeft,
  Eraser,
  Highlighter,
  Loader2,
  Map as MapIcon,
  MessageCircleQuestion,
  Mic,
  MicOff,
  Pause,
  Pen,
  PhoneOff,
  Play,
  Send,
  Sparkles,
  Undo2,
  Volume2,
  X,
} from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import {
  HandwrittenBoardSurface,
  type HandwrittenBoardSurfaceHandle,
  type InkTool,
} from "@/components/board/HandwrittenBoardSurface";
import { layoutBoardOps } from "@/lib/board/ops-layout";
import type { ArabicDialect, StudyLanguage } from "@/lib/language";
import {
  buildSpatialStageGraph,
  type QuizAnswerPayload,
} from "@/lib/lecturer/spatial-stage";
import { clampPageToScope, MAX_LECTURER_PAGE_SPAN } from "@/lib/lecturer/scope";
import {
  getProfessorFlagsClientSnapshot,
  getProfessorFlagsServerSnapshot,
} from "@/lib/lecturer/professor/flags";
import {
  collectSectionClaimSurfaces,
  sanitizeSectionWithClaimGuard,
  validateTeachingClaims,
} from "@/lib/lecturer/professor/claims";
import {
  detectUserManualPdfMove,
  type ScopedEvidencePage,
} from "@/lib/lecturer/professor/evidence";
import { gradeMultipleChoiceAnswer } from "@/lib/lecturer/professor/grading";
import { resolveProfessorPerformance } from "@/lib/lecturer/professor/performance";
import {
  projectProfessorStageState,
  type SectionQuizResolution,
} from "@/lib/lecturer/professor/project";
import { buildProfessorRecap } from "@/lib/lecturer/professor/recap";
import { useDirectorClock } from "@/hooks/lecturer/useDirectorClock";
import { useLiveDetourBridge } from "@/hooks/lecturer/useLiveDetourBridge";
import { usePreloadQueue } from "@/hooks/lecturer/usePreloadQueue";
import { BiDiText } from "@/components/ui/BiDiText";
import type { LessonSection } from "@/types/lesson-board";
import type {
  DoctorGestureKind,
  DoctorMood,
  LectureScope,
  LecturerPermissions,
  ScopedPageDigest,
} from "@/types/lecturer";
import { DoctorRoamer, type DoctorPointerTelemetry } from "../DoctorRoamer";
import { TopicScopeGate } from "../TopicScopeGate";
import { DetourNode } from "../nodes/DetourNode";
import { ExplanationCardNode } from "../nodes/ExplanationCardNode";
import { InfographicChartNode } from "../nodes/InfographicChartNode";
import { LayeredExhibitNode } from "../nodes/LayeredExhibitNode";
import { QuizNode } from "../nodes/QuizNode";
import { StationHeaderNode } from "../nodes/StationHeaderNode";
import { WhiteboardNode } from "../nodes/WhiteboardNode";
import { BackstagePrepLobby } from "./BackstagePrepLobby";
import { LecturerRightDock } from "./LecturerRightDock";
import { ProfessorBoard } from "./ProfessorBoard";
import { ProfessorQuestion } from "./ProfessorQuestion";
import { ProfessorReview } from "./ProfessorReview";
import { VirtualCameraRig } from "./VirtualCameraRig";

const STAGE_NODE_TYPES = {
  stationHeader: StationHeaderNode,
  whiteboard: WhiteboardNode,
  explanationCard: ExplanationCardNode,
  layeredExhibit: LayeredExhibitNode,
  infographicChart: InfographicChartNode,
  quiz: QuizNode,
  detour: DetourNode,
} as unknown as NodeTypes;

const SPEEDS = [1, 1.25, 1.5] as const;
const subscribeNoop = () => () => {};

function gestureToDoctorMood(gesture: DoctorGestureKind): DoctorMood {
  switch (gesture) {
    case "thinking_bubble":
      return "thinking";
    case "point_board":
      return "drawing";
    case "ask_student":
      return "questioning";
    case "podium_talk":
    case "celebrate":
      return "storytelling";
    default:
      return "explaining";
  }
}

export interface CinematicLectureStageProps {
  language: StudyLanguage;
  arabicDialect?: ArabicDialect;
  voiceId?: string;
  blueprint?: { topicMap?: { topics?: unknown }; chapterMap?: unknown } | null;
  initialStudyScope?: {
    type: "page" | "range" | "topic";
    startPage: number;
    endPage: number;
    topicTitle?: string;
  };
  scopedSegments?: ScopedPageDigest[];
  requestedExternalScope?: LectureScope | null;
  onActiveScopeChange?: (scope: LectureScope | null) => void;
  onLanguageChange?: (lang: StudyLanguage) => void;
  onArabicDialectChange?: (dialect: ArabicDialect) => void;
  onVoiceChange?: (voiceId: string) => void;
}

function CinematicLectureStageInner({
  language,
  arabicDialect = "egyptian",
  voiceId,
  blueprint,
  initialStudyScope,
  scopedSegments = [],
  requestedExternalScope,
  onActiveScopeChange,
  onLanguageChange,
  onArabicDialectChange,
  onVoiceChange,
}: CinematicLectureStageProps) {
  const {
    bookId,
    bookTitle,
    totalPages,
    currentPage,
    onNavigateToPage,
    pdfViewerRef,
    setActiveLectureSessionId,
    recordQuizAttempt,
  } = useStudyWorkspace();

  const [pdfOwnedByUser, setPdfOwnedByUser] = useState(false);
  const [lastAutoSyncedPdfPage, setLastAutoSyncedPdfPage] = useState<number | null>(null);
  const [, setHighlightApplied] = useState(false);
  const prevObservedPdfPageRef = useRef<number | null>(null);
  const lastAutoSyncedPageRef = useRef<number | null>(null);

  const professorFlags = useSyncExternalStore(
    subscribeNoop,
    getProfessorFlagsClientSnapshot,
    getProfessorFlagsServerSnapshot
  );
  const extractClientPages = useCallback(
    async (startPage: number, endPage: number) => {
      const viewer = pdfViewerRef.current;
      if (!viewer?.extractPageText) return [];
      const clampedStart = Math.max(1, Math.round(startPage));
      const clampedEnd = Math.min(
        clampedStart + MAX_LECTURER_PAGE_SPAN - 1,
        Math.max(clampedStart, Math.round(endPage))
      );
      const pages: Array<{ pageNumber: number; content: string }> = [];
      for (let p = clampedStart; p <= clampedEnd; p++) {
        try {
          const text = (await viewer.extractPageText(p)).trim();
          if (text.length >= 20) {
            pages.push({ pageNumber: p, content: text.slice(0, 3500) });
          }
        } catch {
          // Skip unreadable pages cleanly
        }
      }
      return pages;
    },
    [pdfViewerRef]
  );

  const preload = usePreloadQueue({
    bookId,
    totalPages,
    language,
    arabicDialect,
    voiceId,
    extractClientPages,
  });
  const guardedSections = useMemo(() => {
    if (!professorFlags.professorStage) return preload.sections;
    return preload.sections.map((sec) => {
      if (!sec || !sec.professorClaims || sec.professorClaims.length === 0) return sec;
      const report = validateTeachingClaims({
        claims: sec.professorClaims,
        evidence: sec.professorEvidence || [],
        surfaces: collectSectionClaimSurfaces(sec),
      });
      return sanitizeSectionWithClaimGuard(sec, report);
    });
  }, [professorFlags.professorStage, preload.sections]);
  const clockSections = useMemo(
    () => (preload.lifecycle === "ready" ? guardedSections : []),
    [preload.lifecycle, guardedSections]
  );
  const clock = useDirectorClock({
    sections: clockSections,
    autoOverviewOnEnd: !professorFlags.professorStage,
    enablePreciseTiming: professorFlags.professorPreciseTiming,
  });
  const [isRetryingVoice, setIsRetryingVoice] = useState(false);
  const [retryFeedback, setRetryFeedback] = useState<string | null>(null);
  const [handsFree, setHandsFree] = useState(false);
  const [activeCheckInCueKey, setActiveCheckInCueKey] = useState<string | null>(null);
  const [dismissedCheckInKeys, setDismissedCheckInKeys] = useState<string[]>([]);
  const [checkInFeedback, setCheckInFeedback] = useState<{
    cueKey: string;
    tone: "correct" | "incorrect" | "recorded" | "skip";
    text: string;
  } | null>(null);
  const triggeredCheckInsRef = useRef<Set<string>>(new Set());
  const autoPausedQuizSectionsRef = useRef<Set<number>>(new Set());
  const [sectionQuizStates, setSectionQuizStates] = useState<
    Record<number, SectionQuizResolution>
  >({});

  const [isFreeRoam, setIsFreeRoam] = useState(false);
  const [focusBoardIndex, setFocusBoardIndex] = useState<number | null>(null);
  const [inkTool, setInkTool] = useState<InkTool>("pen");
  const focusSurfaceRef = useRef<HandwrittenBoardSurfaceHandle | null>(null);

  const [isAskOpen, setIsAskOpen] = useState(false);
  const [askDraft, setAskDraft] = useState("");
  const [isAskingDetour, setIsAskingDetour] = useState(false);
  const [remediationPrompt, setRemediationPrompt] =
    useState<QuizAnswerPayload | null>(null);
  const [isGeneratingRemediation, setIsGeneratingRemediation] = useState(false);
  const [clueHighlightMarkId, setClueHighlightMarkId] = useState<string | null>(null);
  const [pointerFallbackHighlightMarkId, setPointerFallbackHighlightMarkId] =
    useState<string | null>(null);
  const [, setPointerTelemetry] = useState<DoctorPointerTelemetry | null>(null);
  const [showTextOutlineView] = useState(false);
  const [showRecapOverride, setShowRecapOverride] = useState(false);
  const [returnedFromRecap, setReturnedFromRecap] = useState(false);
  const [showCaptions, setShowCaptions] = useState(false);
  const [pageFlipState, setPageFlipState] = useState<{
    lastPage: number | null;
    prevPage: number | null;
    flipCount: number;
  }>({ lastPage: null, prevPage: null, flipCount: 0 });
  const liveContextRef = useRef<{
    activeTargetId: string | null;
    revealedMarkIds: string[];
    sourcePage: number | null;
    sourceQuote: string | null;
  }>({
    activeTargetId: null,
    revealedMarkIds: [],
    sourcePage: null,
    sourceQuote: null,
  });

  const liveBridge = useLiveDetourBridge({
    sessionId: preload.sessionId,
    voiceId,
    language,
    scope: preload.scope,
    activeSectionIndex: clock.activeSectionIndex,
    activeSection: clock.activeSection,
    activeOffsetMs: clock.sectionElapsedMs,
    playbackGeneration: clock.playbackGeneration,
    activeTargetId: clock.directorState.focusTarget,
    pendingQuestionCueKey: activeCheckInCueKey,
    cameraOwnedByUser: isFreeRoam,
    professorVoiceV2: professorFlags.professorVoiceV2,
    onPauseLecture: clock.pause,
    onResumeLecture: (resumeOffsetMs) => {
      if (typeof resumeOffsetMs === "number" && Number.isFinite(resumeOffsetMs)) {
        clock.seekTo(resumeOffsetMs);
      }
      if (!clock.isPlaying) clock.togglePlay();
    },
    onFallbackToText: () => {
      setIsAskOpen(true);
    },
    getLiveContext: () => liveContextRef.current,
    onPersistDetour: preload.askTextDetour,
  });

  const lastStartArgsRef = useRef<{
    scope: LectureScope;
    permissions: LecturerPermissions;
  } | null>(null);
  const lastExternalScopeKeyRef = useRef<string>("");
  const lastSyncedPageRef = useRef<number | null>(null);

  useEffect(() => {
    onActiveScopeChange?.(preload.scope);
  }, [preload.scope, onActiveScopeChange]);

  useEffect(() => {
    setActiveLectureSessionId(preload.sessionId);
  }, [preload.sessionId, setActiveLectureSessionId]);

  useEffect(() => {
    if (preload.lifecycle !== "ready") return;
    preload.ensureLookahead(clock.activeSectionIndex);
  }, [preload.lifecycle, clock.activeSectionIndex, preload.ensureLookahead]);

  useEffect(() => {
    if (!requestedExternalScope) return;
    const key = `${requestedExternalScope.type}:${requestedExternalScope.startPage}-${requestedExternalScope.endPage}:${requestedExternalScope.topicTitle || ""}`;
    if (lastExternalScopeKeyRef.current === key) return;
    lastExternalScopeKeyRef.current = key;
    lastStartArgsRef.current = {
      scope: requestedExternalScope,
      permissions: preload.permissions,
    };
    setIsFreeRoam(false);
    void preload.startLecture(requestedExternalScope, preload.permissions);
  }, [requestedExternalScope, preload.permissions, preload.startLecture]);

  const scopedEvidencePages = useMemo<ScopedEvidencePage[]>(
    () =>
      scopedSegments.map((seg) => ({
        physicalPageIndex: seg.pageNumber,
        displayedPageLabel: String(seg.pageNumber),
        text: seg.textSnippet || "",
      })),
    [scopedSegments]
  );

  const handledCheckInKeySet = useMemo(
    () => new Set(dismissedCheckInKeys),
    [dismissedCheckInKeys]
  );

  const professorProjection = useMemo(
    () =>
      projectProfessorStageState({
        sessionId: preload.sessionId,
        playbackGeneration: clock.playbackGeneration,
        outline: preload.outline,
        sections: guardedSections,
        activeSectionIndex: clock.activeSectionIndex,
        sectionElapsedMs: clock.sectionElapsedMs,
        sectionDurationMs: clock.sectionDurationMs,
        playbackStatus: clock.playbackStatus,
        timingConfidence: clock.timingConfidence,
        isPlaying: clock.isPlaying,
        isLiveActive: liveBridge.isLiveActive,
        isOverview: clock.isOverview,
        isFreeRoam,
        activeCheckInCueKey,
        handledCheckInKeys: handledCheckInKeySet,
        detourSnapshot: liveBridge.snapshot,
        sectionQuizResolution: sectionQuizStates[clock.activeSectionIndex] ?? null,
        scopedPages: scopedEvidencePages,
        scope: preload.scope,
        syncPdfPages: preload.permissions.syncPdfPages,
        currentPdfPage: currentPage,
        lastAutoSyncedPdfPage,
        pdfOwnedByUser,
      }),
    [
      preload.sessionId,
      clock.playbackGeneration,
      preload.outline,
      guardedSections,
      clock.activeSectionIndex,
      clock.sectionElapsedMs,
      clock.sectionDurationMs,
      clock.playbackStatus,
      clock.timingConfidence,
      clock.isPlaying,
      liveBridge.isLiveActive,
      clock.isOverview,
      isFreeRoam,
      activeCheckInCueKey,
      handledCheckInKeySet,
      liveBridge.snapshot,
      sectionQuizStates,
      scopedEvidencePages,
      preload.scope,
      preload.permissions.syncPdfPages,
      currentPage,
      lastAutoSyncedPdfPage,
      pdfOwnedByUser,
    ]
  );

  const composedBoard = professorProjection.composedBoard;

  useEffect(() => {
    liveContextRef.current = {
      activeTargetId: professorFlags.professorStage
        ? professorProjection.activeMarkId
        : clock.directorState.focusTarget,
      revealedMarkIds: professorProjection.revealedMarkIds,
      sourcePage: professorProjection.pdfIntent.targetPage,
      sourceQuote: professorProjection.pdfIntent.quote,
    };
  }, [
    professorFlags.professorStage,
    professorProjection.activeMarkId,
    professorProjection.revealedMarkIds,
    professorProjection.pdfIntent.targetPage,
    professorProjection.pdfIntent.quote,
    clock.directorState.focusTarget,
  ]);

  const projectedTargetPage = professorProjection.pdfIntent.targetPage;
  useEffect(() => {
    if (!professorFlags.professorStage || projectedTargetPage === null) return;
    const raf = window.requestAnimationFrame(() => {
      setPageFlipState((prev) => {
        if (prev.lastPage === projectedTargetPage) return prev;
        const nextCount =
          prev.lastPage !== null && prev.lastPage !== projectedTargetPage
            ? prev.flipCount + 1
            : prev.flipCount;
        return {
          lastPage: projectedTargetPage,
          prevPage: prev.lastPage,
          flipCount: nextCount,
        };
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [professorFlags.professorStage, projectedTargetPage]);

  const professorPerformance = useMemo(
    () =>
      resolveProfessorPerformance({
        stageMode: professorProjection.mode,
        cue: professorProjection.confirmedCue,
        activeMarkId: professorProjection.activeMarkId,
        sourcePage: projectedTargetPage,
        prevSourcePage: pageFlipState.prevPage,
        prevFlipCount: pageFlipState.flipCount,
        timingConfidence: clock.timingConfidence,
        isPaused: !clock.isPlaying && !liveBridge.isLiveActive,
        isLiveActive: liveBridge.isLiveActive,
        liveVoiceStatus: liveBridge.voiceStatus,
      }),
    [
      professorProjection.mode,
      professorProjection.confirmedCue,
      professorProjection.activeMarkId,
      projectedTargetPage,
      pageFlipState.prevPage,
      pageFlipState.flipCount,
      clock.timingConfidence,
      clock.isPlaying,
      liveBridge.isLiveActive,
      liveBridge.voiceStatus,
    ]
  );

  const professorRecap = useMemo(
    () =>
      buildProfessorRecap({
        outline: preload.outline,
        sections: guardedSections,
        sectionStatuses: preload.sectionStatuses,
        playbackStatus: clock.playbackStatus,
      }),
    [preload.outline, guardedSections, preload.sectionStatuses, clock.playbackStatus]
  );

  useEffect(() => {
    if (!professorFlags.professorStage || preload.lifecycle !== "ready") return;
    const prevPage = prevObservedPdfPageRef.current;
    prevObservedPdfPageRef.current = currentPage;
    if (
      detectUserManualPdfMove({
        currentPdfPage: currentPage,
        lastAutoSyncedPage: lastAutoSyncedPageRef.current,
        prevObservedPdfPage: prevPage,
      })
    ) {
      const raf = window.requestAnimationFrame(() => setPdfOwnedByUser(true));
      return () => window.cancelAnimationFrame(raf);
    }
  }, [professorFlags.professorStage, preload.lifecycle, currentPage]);

  useEffect(() => {
    if (!professorFlags.professorStage || preload.lifecycle !== "ready") return;
    const intent = professorProjection.pdfIntent;
    const viewer = pdfViewerRef.current;
    let rafId = 0;

    if (intent.action === "navigate" && intent.targetPage !== null) {
      lastAutoSyncedPageRef.current = intent.targetPage;
      lastSyncedPageRef.current = intent.targetPage;
      onNavigateToPage(intent.targetPage);
      rafId = window.requestAnimationFrame(() => {
        setLastAutoSyncedPdfPage(intent.targetPage);
        const applied = intent.quote
          ? Boolean(viewer?.highlightTemporaryQuote?.(intent.targetPage!, intent.quote))
          : false;
        setHighlightApplied(applied);
      });
    } else if (
      intent.evidenceStatus === "verified" &&
      intent.targetPage !== null &&
      intent.quote &&
      intent.targetPage === currentPage
    ) {
      rafId = window.requestAnimationFrame(() => {
        const applied = Boolean(
          viewer?.highlightTemporaryQuote?.(intent.targetPage!, intent.quote)
        );
        setHighlightApplied(applied);
      });
    } else {
      rafId = window.requestAnimationFrame(() => {
        viewer?.highlightTemporaryQuote?.(currentPage, null);
        setHighlightApplied(false);
      });
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    professorFlags.professorStage,
    preload.lifecycle,
    professorProjection.pdfIntent,
    currentPage,
    onNavigateToPage,
    pdfViewerRef,
  ]);

  useEffect(() => {
    const viewerRef = pdfViewerRef;
    return () => {
      viewerRef.current?.highlightTemporaryQuote?.(0, null);
    };
  }, [pdfViewerRef]);

  useEffect(() => {
    if (professorFlags.professorStage) return;
    if (preload.lifecycle !== "ready" || !preload.permissions.syncPdfPages) return;
    if (!preload.scope) return;
    const rawAnchor =
      clock.activeSection?.pageAnchor ||
      preload.outline[clock.activeSectionIndex]?.pageAnchor;
    if (!rawAnchor) return;
    const anchor = clampPageToScope(rawAnchor, preload.scope);
    if (lastSyncedPageRef.current !== anchor) {
      lastSyncedPageRef.current = anchor;
      onNavigateToPage(anchor);
    }
  }, [
    professorFlags.professorStage,
    preload.lifecycle,
    preload.permissions.syncPdfPages,
    preload.scope,
    clock.activeSection?.pageAnchor,
    clock.activeSectionIndex,
    preload.outline,
    onNavigateToPage,
  ]);

  // Proactive Socratic Check-In auto-pause: trigger strictly AFTER the professor
  // finishes speaking the full vignette & question (near cue.endMs), NEVER at cue.startMs!
  useEffect(() => {
    if (handsFree || preload.lifecycle !== "ready" || liveBridge.isLiveActive) return;
    const checkIn = clock.directorState.socraticCheckIn;
    const cue = clock.directorState.activeTeachingCue;
    if (!checkIn || !cue || !clock.isPlaying) return;
    const triggerAtMs = Math.max(cue.startMs + 800, cue.endMs - 250);
    if (clock.sectionElapsedMs < triggerAtMs) return;
    const key = `${clock.activeSectionIndex}:${cue.id}`;
    if (triggeredCheckInsRef.current.has(key) || handledCheckInKeySet.has(key)) return;
    triggeredCheckInsRef.current.add(key);
    clock.pause();
    setCheckInFeedback(null);
    setActiveCheckInCueKey(key);
  }, [
    handsFree,
    preload.lifecycle,
    liveBridge.isLiveActive,
    clock.directorState.socraticCheckIn,
    clock.directorState.activeTeachingCue,
    clock.activeSectionIndex,
    clock.sectionElapsedMs,
    clock.isPlaying,
    clock.pause,
    handledCheckInKeySet,
  ]);

  // Auto-pause near the end of a section that has an unanswered interactive section quiz
  useEffect(() => {
    if (
      !professorFlags.professorStage ||
      handsFree ||
      preload.lifecycle !== "ready" ||
      liveBridge.isLiveActive ||
      !clock.isPlaying
    ) {
      return;
    }
    const activeSec = guardedSections[clock.activeSectionIndex];
    if (!activeSec?.quizSpec) return;
    const status = sectionQuizStates[clock.activeSectionIndex]?.status ?? "idle";
    if (status !== "idle") return;
    if (autoPausedQuizSectionsRef.current.has(clock.activeSectionIndex)) return;
    const pauseAtMs = Math.max(
      clock.sectionDurationMs - 350,
      clock.sectionDurationMs * 0.94
    );
    if (clock.sectionElapsedMs < pauseAtMs) return;
    autoPausedQuizSectionsRef.current.add(clock.activeSectionIndex);
    clock.pause();
  }, [
    professorFlags.professorStage,
    handsFree,
    preload.lifecycle,
    liveBridge.isLiveActive,
    clock.isPlaying,
    clock.activeSectionIndex,
    clock.sectionElapsedMs,
    clock.sectionDurationMs,
    clock.pause,
    guardedSections,
    sectionQuizStates,
  ]);

  const handleStartFromGate = useCallback(
    (nextScope: LectureScope, nextPermissions: LecturerPermissions) => {
      lastStartArgsRef.current = { scope: nextScope, permissions: nextPermissions };
      lastSyncedPageRef.current = null;
      triggeredCheckInsRef.current.clear();
      autoPausedQuizSectionsRef.current.clear();
      setDismissedCheckInKeys([]);
      setSectionQuizStates({});
      setClueHighlightMarkId(null);
      setPointerFallbackHighlightMarkId(null);
      liveBridge.clearSnapshot?.();
      setActiveCheckInCueKey(null);
      setRetryFeedback(null);
      setIsFreeRoam(false);
      setFocusBoardIndex(null);
      void preload.startLecture(nextScope, nextPermissions);
    },
    [preload.startLecture, liveBridge.clearSnapshot]
  );

  const handleRetryPrep = useCallback(() => {
    if (!lastStartArgsRef.current) {
      preload.reset();
      return;
    }
    void preload.startLecture(
      lastStartArgsRef.current.scope,
      lastStartArgsRef.current.permissions
    );
  }, [preload.reset, preload.startLecture]);

  const handleAskSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!askDraft.trim() || isAskingDetour) return;
      setIsAskingDetour(true);
      const q = askDraft.trim();
      setAskDraft("");
      const created = await preload.askTextDetour(clock.activeSectionIndex, q);
      setIsAskingDetour(false);
      if (created) {
        setIsAskOpen(false);
      }
    },
    [askDraft, isAskingDetour, preload.askTextDetour, clock.activeSectionIndex]
  );

  const handleAnswerSectionQuiz = useCallback(
    (payload: QuizAnswerPayload) => {
      if (!payload.isCorrect) {
        clock.pause();
        setRemediationPrompt(payload);
      } else {
        setRemediationPrompt(null);
      }
    },
    [clock.pause]
  );

  const handleAdaptiveReexplain = useCallback(async () => {
    if (!remediationPrompt || isGeneratingRemediation) return;
    setIsGeneratingRemediation(true);
    const question = `I missed the checkpoint "${remediationPrompt.question}" by choosing "${remediationPrompt.selectedOption}". Please re-explain this simply with an intuitive clinical analogy.`;
    await preload.askTextDetour(remediationPrompt.sectionIndex, question);
    setIsGeneratingRemediation(false);
    setRemediationPrompt(null);
  }, [remediationPrompt, isGeneratingRemediation, preload.askTextDetour]);

  const getAudioLevels = useCallback(() => {
    if (liveBridge.isLiveActive) {
      return liveBridge.getLiveAudioLevels();
    }
    return clock.getLiveAudioLevels();
  }, [liveBridge.isLiveActive, liveBridge.getLiveAudioLevels, clock.getLiveAudioLevels]);

  const handleReconnectVoice = useCallback(async () => {
    if (isRetryingVoice) return;
    setIsRetryingVoice(true);
    setRetryFeedback(null);
    const oldUrl = clock.activeSection?.audioUrl;
    try {
      const updated = await preload.retrySectionAudio(clock.activeSectionIndex);
      if (updated?.audioUrl && updated.audioStatus !== "failed") {
        clock.clearFailedUrl(oldUrl);
        clock.clearFailedUrl(updated.audioUrl);
        clock.retryPlayback();
        setRetryFeedback(null);
      } else {
        setRetryFeedback("Voice server is temporarily busy. Please try again in a moment.");
      }
    } catch {
      setRetryFeedback("Could not reconnect voice right now.");
    } finally {
      setIsRetryingVoice(false);
    }
  }, [
    isRetryingVoice,
    clock.activeSection?.audioUrl,
    clock.activeSectionIndex,
    clock.clearFailedUrl,
    clock.retryPlayback,
    preload.retrySectionAudio,
  ]);

  const quantizedFraction = Math.round(clock.fraction * 40) / 40;
  const activeTeachingCue = clock.directorState.activeTeachingCue;
  const activeCueProgress = useMemo(() => {
    // When audio is paused at 0ms or unavailable, show the active step clearly instead of a half-typed fragment
    if (!clock.isPlaying && clock.sectionElapsedMs < 200) return 1;
    if (clock.audioError) return 1;
    if (!activeTeachingCue) return quantizedFraction;
    const span = Math.max(450, activeTeachingCue.endMs - activeTeachingCue.startMs);
    const raw = (clock.sectionElapsedMs - activeTeachingCue.startMs) / span;
    return Math.max(0.22, Math.min(1, Math.round(raw * 30) / 30));
  }, [activeTeachingCue, clock.sectionElapsedMs, clock.isPlaying, clock.audioError, quantizedFraction]);

  const { nodes: graphNodes, edges } = useMemo(
    () =>
      buildSpatialStageGraph({
        outline: preload.outline,
        sections: guardedSections,
        detourNodes: preload.detourNodes,
        activeSectionIndex: clock.activeSectionIndex,
        activeFraction: quantizedFraction,
        activeCueProgress,
        activeFocusTarget: clock.directorState.focusTarget,
        isOverview: clock.isOverview,
        activeRevealedOpCount: clock.directorState.revealedOpCount,
        activeRevealedOpIndices: professorFlags.professorStage
          ? professorProjection.revealedOpIndices
          : null,
        activeOpIndex: professorFlags.professorStage
          ? professorProjection.activeOpIndex
          : null,
        activeMarkIdsByOpIndex: professorFlags.professorStage
          ? composedBoard.markIdsByOpIndex
          : undefined,
        hideFutureAnswers: professorFlags.professorStage
          ? professorProjection.hideFutureAnswers
          : false,
        embeddedTeachingMode: professorFlags.professorStage,
        isPlaying: clock.isPlaying,
        sessionId: preload.sessionId,
        allowAiAnnotations: preload.permissions.allowAiAnnotations,
        topicTitle: preload.scope?.topicTitle || bookTitle,
        onExpandBoard: (idx) => setFocusBoardIndex(idx),
        onJumpToSection: (idx) => {
          setIsFreeRoam(false);
          clock.selectSection(idx);
        },
        onAnswerSectionQuiz: handleAnswerSectionQuiz,
      }),
    [
      preload.outline,
      guardedSections,
      preload.detourNodes,
      preload.sessionId,
      preload.permissions.allowAiAnnotations,
      preload.scope?.topicTitle,
      bookTitle,
      clock.activeSectionIndex,
      quantizedFraction,
      activeCueProgress,
      clock.directorState.focusTarget,
      clock.isOverview,
      clock.directorState.revealedOpCount,
      professorFlags.professorStage,
      professorProjection.revealedOpIndices,
      professorProjection.activeOpIndex,
      composedBoard.markIdsByOpIndex,
      professorProjection.hideFutureAnswers,
      clock.isPlaying,
      clock.selectSection,
      handleAnswerSectionQuiz,
    ]
  );

  const [nodeOverrides, setNodeOverrides] = useState<
    Record<string, Pick<Node, "measured" | "width" | "height" | "selected">>
  >({});

  const flowNodes = useMemo(
    () =>
      graphNodes.map((next) => {
        const existing = nodeOverrides[next.id];
        if (!existing) return next;
        return {
          ...next,
          measured: existing.measured,
          width: existing.width,
          height: existing.height,
          selected: existing.selected,
        };
      }),
    [graphNodes, nodeOverrides]
  );

  const flowNodesRef = useRef<Node[]>([]);
  useEffect(() => {
    flowNodesRef.current = flowNodes;
  }, [flowNodes]);

  const handleNodesChange: OnNodesChange<Node> = useCallback(
    (changes: NodeChangeset<Node>) => {
      const updated = changes.applyTo(flowNodesRef.current);
      flowNodesRef.current = updated;
      setNodeOverrides((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const n of updated) {
          const cur = prev[n.id];
          if (
            !cur ||
            cur.width !== n.width ||
            cur.height !== n.height ||
            cur.selected !== n.selected ||
            cur.measured?.width !== n.measured?.width ||
            cur.measured?.height !== n.measured?.height
          ) {
            next[n.id] = {
              measured: n.measured,
              width: n.width,
              height: n.height,
              selected: n.selected,
            };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    []
  );

  const focusSection =
    focusBoardIndex !== null ? preload.sections[focusBoardIndex] : undefined;
  const focusLayout = useMemo(() => {
    if (!focusSection || focusBoardIndex === null) return null;
    const sec: LessonSection = {
      id: `focus-board-${focusBoardIndex}`,
      title: focusSection.title,
      kind: "mechanism",
      nodes: [],
      script: [],
      ops: focusSection.boardOps || [],
    };
    return layoutBoardOps({
      lessonId: `lecturer-focus-${focusBoardIndex}`,
      section: sec,
      sectionIndex: focusBoardIndex,
      links: [],
    });
  }, [focusSection, focusBoardIndex]);

  if (preload.lifecycle === "idle") {
    return (
      <TopicScopeGate
        bookTitle={bookTitle}
        totalPages={totalPages}
        currentPage={currentPage}
        language={language}
        arabicDialect={arabicDialect}
        voiceId={voiceId}
        blueprint={blueprint}
        segments={scopedSegments}
        initialStudyScope={initialStudyScope}
        initialPermissions={preload.permissions}
        isBootstrapping={false}
        onLanguageChange={onLanguageChange}
        onArabicDialectChange={onArabicDialectChange}
        onVoiceChange={onVoiceChange}
        onStart={handleStartFromGate}
      />
    );
  }

  if (preload.lifecycle === "preparing" || preload.lifecycle === "error") {
    return (
      <BackstagePrepLobby
        scope={preload.scope}
        voiceId={voiceId}
        checklist={preload.checklist}
        outline={preload.outline}
        errorMessage={preload.errorMessage}
        onCancel={preload.reset}
        onRetry={handleRetryPrep}
      />
    );
  }

  const nextSpeed = () => {
    const idx = SPEEDS.indexOf(clock.playbackSpeed as (typeof SPEEDS)[number]);
    clock.setPlaybackSpeed(SPEEDS[(idx + 1) % SPEEDS.length]);
  };

  const activeCheckIn =
    activeCheckInCueKey !== null ? clock.directorState.socraticCheckIn : null;
  const activeCheckInFeedback =
    checkInFeedback && checkInFeedback.cueKey === activeCheckInCueKey
      ? checkInFeedback
      : null;
  const isDirectTalkMode =
    !professorFlags.professorStage &&
    !clock.isOverview &&
    !isFreeRoam &&
    (liveBridge.isLiveActive ||
      Boolean(activeCheckIn) ||
      clock.directorState.stageMode === "direct_talk");
  const activeThoughtBubble = professorFlags.professorStage
    ? !activeCheckIn && !liveBridge.isLiveActive
      ? professorProjection.thoughtAnnotation
      : null
    : isDirectTalkMode && !activeCheckIn && !liveBridge.isLiveActive
      ? clock.directorState.activeThoughtBubble
      : null;
  const hasRightPanelCard = Boolean(activeThoughtBubble || activeCheckIn);

  return (
    <div className="relative flex h-full w-full flex-row overflow-hidden bg-[var(--study-canvas-bg)] text-[var(--study-text)]">
      <div className="relative flex flex-1 flex-col min-w-0 min-h-0">
        {professorFlags.professorStage && !clock.isOverview ? (
          <>
            {/* Unified compact Journey Header Bar (replaces stacked ProfessorSource + floating thought banners) */}
            <div className="z-20 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--study-border)] bg-[var(--study-surface-solid)]/96 px-3 py-1.5 backdrop-blur-md">
              <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
                {preload.outline.map((item, idx) => {
                  const isCurrent = idx === clock.activeSectionIndex;
                  const isPast = idx < clock.activeSectionIndex;
                  const isReady = preload.sections[idx]?.status === "ready";
                  return (
                    <button
                      key={item.sectionIndex}
                      type="button"
                      onClick={() => {
                        setIsFreeRoam(false);
                        setClueHighlightMarkId(null);
                        liveBridge.clearSnapshot?.();
                        setActiveCheckInCueKey(null);
                        clock.selectSection(idx);
                      }}
                      title={`${idx + 1}. ${item.title} (p. ${item.pageAnchor})`}
                      className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                        isCurrent
                          ? "border-[color:var(--orange)] bg-[color:var(--orange)] text-[color:var(--ink)] shadow-xs"
                          : isPast
                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : isReady
                              ? "border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] hover:border-[color:var(--orange)]"
                              : "border-[var(--study-border)] bg-[var(--study-surface-muted)]/50 text-[var(--study-text-muted)]"
                      }`}
                    >
                      <span>{idx + 1}</span>
                      {isCurrent && (
                        <span className="max-w-[140px] truncate">{item.title}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {professorProjection.pdfIntent.targetPage !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setPdfOwnedByUser(true);
                      onNavigateToPage(professorProjection.pdfIntent.targetPage!);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[color:var(--orange)]/45 bg-[color:var(--orange)]/10 px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--orange)] hover:bg-[color:var(--orange)]/20"
                  >
                    <BookOpen className="size-3" />
                    <span>p. {professorProjection.pdfIntent.targetPage}</span>
                  </button>
                )}
                {pdfOwnedByUser && professorProjection.pdfIntent.targetPage !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = professorProjection.pdfIntent.targetPage!;
                      setPdfOwnedByUser(false);
                      lastAutoSyncedPageRef.current = target;
                      setLastAutoSyncedPdfPage(target);
                      onNavigateToPage(target);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--ink)]"
                    title="Jump PDF back to professor's page"
                  >
                    <CornerDownLeft className="size-3" />
                    <span>Sync PDF</span>
                  </button>
                )}
                {returnedFromRecap &&
                  professorProjection.mode !== "completed_recap" &&
                  !showRecapOverride && (
                    <button
                      type="button"
                      onClick={() => {
                        clock.pause();
                        setShowRecapOverride(true);
                      }}
                      className="cursor-pointer rounded-full border border-[color:var(--orange)]/50 px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--orange)]"
                    >
                      Recap
                    </button>
                  )}
              </div>
            </div>
            {clock.needsAudioUnlock && (
              <div className="mx-4 mt-2 flex shrink-0 items-center justify-between gap-2 rounded-xl border border-[color:var(--orange)]/50 bg-[color:var(--orange)]/10 px-3 py-1.5 text-[14px]">
                <span className="font-medium text-[var(--study-text)]">
                  Professor voice is ready
                </span>
                <button
                  type="button"
                  onClick={clock.togglePlay}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[color:var(--orange)] px-3.5 py-1 text-[14px] font-bold text-[color:var(--ink)]"
                >
                  <Volume2 className="size-3.5" />
                  <span>Tap to enable professor voice</span>
                </button>
              </div>
            )}
            {!clock.needsAudioUnlock &&
              (clock.audioError || clock.isVirtualClock) &&
              clock.activeSection && (
                <div className="mx-3 mt-1.5 flex shrink-0 items-center justify-between gap-2 rounded-xl border border-amber-500/45 bg-amber-500/10 px-3 py-1 text-[11.5px]">
                  <span className="min-w-0 truncate font-medium text-[var(--study-text-soft)]">
                    {retryFeedback
                      ? retryFeedback
                      : clock.isVirtualClock
                        ? "Silent reading mode"
                        : "Voice unavailable for this beat"}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRetryingVoice}
                      onClick={() => void handleReconnectVoice()}
                      className="flex cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--ink)] disabled:opacity-60"
                    >
                      {isRetryingVoice && <Loader2 className="size-3 animate-spin" />}
                      <span>Reconnect</span>
                    </button>
                    {clock.audioError && !clock.isVirtualClock && (
                      <button
                        type="button"
                        onClick={clock.enableSilentMode}
                        className="cursor-pointer rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--study-text-muted)] hover:bg-[var(--study-glass-hover)]"
                      >
                        Silent
                      </button>
                    )}
                  </div>
                </div>
              )}
            {professorProjection.statusNotice && !clock.audioError && !clock.isVirtualClock && (
              <div
                role="status"
                className={`mx-3 mt-1.5 rounded-xl border px-3 py-1 text-[11.5px] font-medium ${
                  professorProjection.statusNotice.tone === "warning"
                    ? "border-amber-500/50 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                    : "border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text-soft)]"
                }`}
              >
                {professorProjection.statusNotice.message}
              </div>
            )}
            {professorProjection.mode === "completed_recap" || showRecapOverride ? (
              <ProfessorReview
                recap={professorRecap}
                sessionId={preload.sessionId}
                topicTitle={preload.scope?.topicTitle || bookTitle}
                onReplayLesson={() => {
                  setShowRecapOverride(false);
                  setReturnedFromRecap(false);
                  setIsFreeRoam(false);
                  triggeredCheckInsRef.current.clear();
                  autoPausedQuizSectionsRef.current.clear();
                  setDismissedCheckInKeys([]);
                  setSectionQuizStates({});
                  setClueHighlightMarkId(null);
                  setPointerFallbackHighlightMarkId(null);
                  liveBridge.clearSnapshot?.();
                  setActiveCheckInCueKey(null);
                  setCheckInFeedback(null);
                  clock.restart();
                }}
                onExploreConceptMap={() => {
                  setShowRecapOverride(false);
                  setReturnedFromRecap(true);
                  clock.setIsOverview(true);
                }}
                onChangeScope={() => {
                  setShowRecapOverride(false);
                  setReturnedFromRecap(false);
                  clock.pause();
                  preload.reset();
                }}
                onRevisitSection={(idx) => {
                  setShowRecapOverride(false);
                  setReturnedFromRecap(true);
                  setIsFreeRoam(false);
                  setClueHighlightMarkId(null);
                  liveBridge.clearSnapshot?.();
                  setActiveCheckInCueKey(null);
                  setCheckInFeedback(null);
                  clock.selectSection(idx);
                }}
                onJumpToSourcePage={(page) => {
                  setPdfOwnedByUser(true);
                  onNavigateToPage(page);
                }}
              />
            ) : showTextOutlineView ? (
              <ProfessorBoard
                composed={composedBoard}
                isPlaying={clock.isPlaying}
                isPaused={!clock.isPlaying && !liveBridge.isLiveActive}
                fallbackHighlightMarkId={
                  clueHighlightMarkId || pointerFallbackHighlightMarkId
                }
                quizActionable={professorProjection.quizActionable}
                sectionQuizResolution={sectionQuizStates[clock.activeSectionIndex]}
                sourcePage={professorProjection.pdfIntent.targetPage}
                sectionTitle={clock.activeSection?.title || bookTitle}
                onUpdateSectionQuiz={(next) => {
                  setSectionQuizStates((prev) => ({
                    ...prev,
                    [clock.activeSectionIndex]: next,
                  }));
                }}
                onRecordQuizAttempt={(args) => {
                  void recordQuizAttempt({
                    topicTitle: args.topicTitle,
                    question: args.question,
                    selectedIndex: args.selectedIndex,
                    isCorrect: args.isCorrect,
                    source: "lecturer",
                    lectureSessionId: preload.sessionId || undefined,
                  });
                }}
                onAnswerSectionQuiz={handleAnswerSectionQuiz}
                onContinueAfterQuiz={() => {
                  setRemediationPrompt(null);
                  setClueHighlightMarkId(null);
                  if (!clock.isPlaying) {
                    const nextIdx = clock.activeSectionIndex + 1;
                    if (
                      clock.sectionElapsedMs >= clock.sectionDurationMs - 400 &&
                      nextIdx < preload.outline.length
                    ) {
                      clock.selectSection(nextIdx);
                    } else {
                      clock.togglePlay();
                    }
                  }
                }}
                onShowQuizClue={(markId, page) => {
                  setClueHighlightMarkId(markId);
                  if (page !== null) {
                    setPdfOwnedByUser(false);
                    lastAutoSyncedPageRef.current = page;
                    setLastAutoSyncedPdfPage(page);
                    onNavigateToPage(page);
                  }
                }}
                onOpenExpandedWhiteboard={() => setFocusBoardIndex(clock.activeSectionIndex)}
                onSelectPriorSection={(idx) => {
                  setIsFreeRoam(false);
                  setClueHighlightMarkId(null);
                  liveBridge.clearSnapshot?.();
                  setActiveCheckInCueKey(null);
                  setCheckInFeedback(null);
                  clock.selectSection(idx);
                }}
              />
            ) : (
              <div className="relative flex-1 min-h-0">
                <ReactFlow
                  className="lecturer-react-flow"
                  nodes={flowNodes}
                  edges={edges}
                  nodeTypes={STAGE_NODE_TYPES}
                  onNodesChange={handleNodesChange}
                  minZoom={0.28}
                  maxZoom={1.7}
                  onMoveStart={(event) => {
                    if (event) setIsFreeRoam(true);
                  }}
                  proOptions={{ hideAttribution: true }}
                >
                  <Background
                    variant={BackgroundVariant.Dots}
                    gap={22}
                    size={1.2}
                    color="var(--study-canvas-dot)"
                  />
                  <Controls showInteractive={false} position="top-left" />
                  <VirtualCameraRig
                    shot={clock.directorState.shot}
                    focusTarget={clock.directorState.focusTarget}
                    sectionIndex={clock.activeSectionIndex}
                    totalBeats={preload.outline.length}
                    hasThought={Boolean(clock.activeSection?.thoughtWidget)}
                    hasQuiz={Boolean(clock.activeSection?.quizSpec)}
                    hasExhibit={Boolean(clock.activeSection?.layeredExhibit)}
                    isOverview={clock.isOverview}
                    isFreeRoam={isFreeRoam}
                    isPaused={!clock.isPlaying && !liveBridge.isLiveActive}
                    onResumeFollow={() => {
                      clock.setIsOverview(false);
                      setIsFreeRoam(false);
                    }}
                  />
                </ReactFlow>
              </div>
            )}
          </>
        ) : (
          <>
            {/* Clean studio backdrop revealed smoothly during Direct Talk Mode */}
            <div
              className={`pointer-events-none absolute inset-0 z-0 transition-opacity duration-500 ${
                isDirectTalkMode ? "opacity-100" : "opacity-0"
              }`}
              style={{
                background:
                  "radial-gradient(circle at 38% 55%, rgba(249,115,22,0.11), transparent 58%), radial-gradient(circle at 80% 35%, rgba(148,163,184,0.1), transparent 52%), var(--study-canvas-bg)",
              }}
            />

            <div
              className={`absolute inset-0 z-10 transition-all duration-500 ease-out scale-100 opacity-100`}
            >
              <ReactFlow
                className="lecturer-react-flow"
                nodes={flowNodes}
                edges={edges}
                nodeTypes={STAGE_NODE_TYPES}
                onNodesChange={handleNodesChange}
                minZoom={0.28}
                maxZoom={1.7}
                onMoveStart={(event) => {
                  if (event) setIsFreeRoam(true);
                }}
                proOptions={{ hideAttribution: true }}
              >
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={22}
                  size={1.2}
                  color="var(--study-canvas-dot)"
                />
                <Controls showInteractive={false} position="top-left" />
                <VirtualCameraRig
                  shot={clock.directorState.shot}
                  focusTarget={clock.directorState.focusTarget}
                  sectionIndex={clock.activeSectionIndex}
                  totalBeats={preload.outline.length}
                  hasThought={Boolean(clock.activeSection?.thoughtWidget)}
                  hasQuiz={Boolean(clock.activeSection?.quizSpec)}
                  hasExhibit={Boolean(clock.activeSection?.layeredExhibit)}
                  isOverview={clock.isOverview}
                  isFreeRoam={isFreeRoam}
                  isPaused={!clock.isPlaying && !liveBridge.isLiveActive}
                  onResumeFollow={() => {
                    clock.setIsOverview(false);
                    setIsFreeRoam(false);
                  }}
                />
              </ReactFlow>
            </div>

            {professorFlags.professorStage && clock.isOverview && (
              <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center">
                <button
                  type="button"
                  onClick={() => clock.setIsOverview(false)}
                  className="pointer-events-auto cursor-pointer rounded-full bg-[color:var(--orange)] px-4 py-1.5 text-[14px] font-bold text-[color:var(--ink)] shadow-[var(--study-shadow-lg)]"
                >
                  Back to Active Board
                </button>
              </div>
            )}
          </>
        )}

        <DoctorRoamer
          mode={isDirectTalkMode ? "doctor_focus" : "canvas_focus"}
          mood={
            liveBridge.isLiveActive
              ? liveBridge.voiceStatus === "speaking"
                ? "explaining"
                : "listening"
              : gestureToDoctorMood(clock.directorState.gesture)
          }
          status={
            liveBridge.isLiveActive
              ? liveBridge.voiceStatus
              : clock.isPlaying
                ? "speaking"
                : "idle"
          }
          isPaused={!clock.isPlaying && !liveBridge.isLiveActive}
          isMuted={liveBridge.isLiveActive ? liveBridge.isMuted : false}
          targetNodeId={clock.directorState.focusTarget}
          gesture={clock.directorState.gesture}
          pointerFraction={clock.fraction}
          hasThoughtBubble={hasRightPanelCard}
          professorMode={professorFlags.professorStage && !clock.isOverview}
          useRigV2={professorFlags.professorRigV2}
          activeMarkId={professorProjection.activeMarkId}
          precisionGesturesAllowed={professorProjection.precisionGesturesAllowed}
          safeAreaInsets={
            professorFlags.professorStage && !clock.isOverview
              ? { bottom: 58, right: 18, left: 12, top: 52 }
              : undefined
          }
          performanceState={
            professorFlags.professorStage ? professorPerformance : null
          }
          onPointerTelemetry={
            professorFlags.professorStage ? setPointerTelemetry : undefined
          }
          onFallbackTargetHighlight={
            professorFlags.professorStage ? setPointerFallbackHighlightMarkId : undefined
          }
          getAudioLevels={getAudioLevels}
        />

        {professorFlags.professorStage && !clock.isOverview && (
          <ProfessorQuestion
            cueKey={professorProjection.pendingCheckIn?.cueKey ?? activeCheckInCueKey}
            checkIn={professorProjection.pendingCheckIn?.spec ?? activeCheckIn}
            sectionTitle={clock.activeSection?.title || bookTitle}
            sessionId={preload.sessionId}
            sourcePage={professorProjection.pdfIntent.targetPage}
            activeMarkId={professorProjection.activeMarkId}
            isLiveActive={liveBridge.isLiveActive}
            liveMode={liveBridge.mode}
            liveVoiceStatus={liveBridge.voiceStatus}
            liveCaption={liveBridge.currentCaption}
            isMuted={liveBridge.isMuted}
            activeTransport={liveBridge.activeTransport}
            confirmedVoiceName={liveBridge.confirmedVoiceName}
            thinkingPausePrompt={liveBridge.thinkingPausePrompt}
            onToggleMute={liveBridge.toggleMute}
            onInterruptReply={liveBridge.interruptCurrentReply}
            onStartVoiceAnswer={() => void liveBridge.startLiveInterruption()}
            onOpenTextAsk={() => setIsAskOpen(true)}
            onResumeLecture={() => void liveBridge.endLiveInterruption(true)}
            onEndLiveAside={() => void liveBridge.endLiveInterruption(true)}
            onDismissThinkingPrompt={liveBridge.dismissThinkingPrompt}
            onDismissCheckIn={(outcome, resumePlayback) => {
              const cueKey = professorProjection.pendingCheckIn?.cueKey ?? activeCheckInCueKey;
              if (resumePlayback || outcome === "correct" || outcome === "skipped") {
                if (cueKey) {
                  setDismissedCheckInKeys((prev) =>
                    prev.includes(cueKey) ? prev : [...prev, cueKey]
                  );
                }
                if (cueKey && liveBridge.snapshot?.pendingQuestionCueKey === cueKey) {
                  liveBridge.clearSnapshot?.();
                }
                setActiveCheckInCueKey(null);
                setCheckInFeedback(null);
                setClueHighlightMarkId(null);
                if (resumePlayback && !clock.isPlaying) clock.togglePlay();
              }
            }}
            onFocusMissedMark={(markId, page) => {
              setClueHighlightMarkId(markId);
              if (page !== null) {
                setPdfOwnedByUser(false);
                lastAutoSyncedPageRef.current = page;
                setLastAutoSyncedPdfPage(page);
                onNavigateToPage(page);
              }
            }}
          />
        )}

        {professorFlags.professorStage && !clock.isOverview && (
          <div className="z-30 flex shrink-0 flex-col border-t border-[var(--study-border)] bg-[var(--study-surface-solid)]/96 px-3 py-2 backdrop-blur-md">
            {/* Optional 1-line CC caption strictly inside the bottom dock (OFF by default) */}
            {showCaptions && (liveBridge.currentCaption || clock.activeCue?.text) && (
              <div
                data-professor-cc-bar="true"
                className="mb-1.5 truncate rounded-lg bg-[var(--study-surface-muted)] px-3 py-1 text-center text-xs font-medium text-[var(--study-text)]"
                title={liveBridge.currentCaption || clock.activeCue?.text || ""}
              >
                <BiDiText text={liveBridge.currentCaption || clock.activeCue?.text || ""} />
              </div>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={clock.togglePlay}
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[color:var(--orange)] text-[color:var(--ink)] shadow-xs hover:brightness-105"
                title={clock.isPlaying ? "Pause lecture" : "Play lecture"}
              >
                {clock.isBuffering ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : clock.isPlaying ? (
                  <Pause className="size-4" />
                ) : (
                  <Play className="size-4" />
                )}
              </button>

              <input
                type="range"
                min={0}
                max={Math.max(1000, clock.sectionDurationMs)}
                value={Math.min(Math.max(1000, clock.sectionDurationMs), Math.max(0, clock.sectionElapsedMs))}
                onChange={(e) => clock.seekTo(Number(e.target.value))}
                aria-label="Lecture progress"
                className="h-1.5 flex-1 cursor-pointer accent-[color:var(--orange)]"
              />

              <button
                type="button"
                onClick={nextSpeed}
                className="shrink-0 cursor-pointer rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-2.5 py-1 text-[11px] font-bold text-[var(--study-text)] hover:border-[color:var(--orange)]"
                title="Change playback speed"
              >
                {clock.playbackSpeed}x
              </button>

              <button
                type="button"
                onClick={() =>
                  liveBridge.isLiveActive
                    ? void liveBridge.endLiveInterruption(true)
                    : void liveBridge.startLiveInterruption()
                }
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                  liveBridge.isLiveActive
                    ? "border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                    : "border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[color:var(--orange)] hover:border-[color:var(--orange)]"
                }`}
                title="Interrupt by voice"
              >
                <Mic className="size-3.5" />
                <span className="hidden sm:inline">
                  {liveBridge.isLiveActive ? "Resume" : "Voice"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setIsAskOpen((prev) => !prev)}
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] hover:border-[color:var(--orange)]"
                title="Ask a question"
              >
                <MessageCircleQuestion className="size-4 text-[color:var(--orange)]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsFreeRoam(false);
                  clock.toggleOverview();
                }}
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] hover:border-[color:var(--orange)]"
                title="Journey map overview"
              >
                <MapIcon className="size-4 text-[color:var(--orange)]" />
              </button>

              <button
                type="button"
                onClick={() => setShowCaptions((prev) => !prev)}
                aria-pressed={showCaptions}
                className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-bold ${
                  showCaptions
                    ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                    : "border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                }`}
                title="Toggle single-line closed captions"
              >
                <Captions className="size-3.5" />
                <span>CC</span>
              </button>
            </div>
          </div>
        )}

        {/* Right-panel Thought Bubble shown smoothly in Direct Talk Mode */}
        {!professorFlags.professorStage && activeThoughtBubble && (
          <div className="pointer-events-none absolute right-6 top-1/2 z-30 hidden w-[min(360px,42%)] -translate-y-1/2 animate-in fade-in slide-in-from-right-4 duration-500 sm:block">
            <div className="pointer-events-auto rounded-3xl border-2 border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]/95 p-5 shadow-[var(--study-shadow-lg)] backdrop-blur-xl">
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[color:var(--orange)]/40 bg-[color:var(--orange)]/12 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[color:var(--orange)]">
                <Sparkles className="size-3" />
                <span>{activeThoughtBubble.label}</span>
              </div>
              <p className="text-sm font-medium leading-relaxed text-[var(--study-text)]">
                <BiDiText text={activeThoughtBubble.insight} />
              </p>
            </div>
          </div>
        )}

        {/* Proactive Socratic Check-In card in Direct Talk Mode */}
        {!professorFlags.professorStage && activeCheckIn && (
          <div className="pointer-events-none absolute right-4 top-1/2 z-30 w-[min(380px,90%)] -translate-y-1/2 animate-in fade-in slide-in-from-right-4 duration-300 sm:right-6">
            <div className="pointer-events-auto space-y-3 rounded-3xl border-2 border-[color:var(--orange)] bg-[var(--study-surface-solid)]/98 p-5 shadow-[var(--study-shadow-lg)] backdrop-blur-xl">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[color:var(--orange)]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[color:var(--orange)]">
                  <MessageCircleQuestion className="size-3" />
                  <span>Dr. Ascleon Check-In</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const msg =
                      activeCheckIn.feedbackSkip ||
                      "Let's walk through the clinical reasoning together.";
                    setCheckInFeedback({
                      cueKey: activeCheckInCueKey || "",
                      tone: "skip",
                      text: msg,
                    });
                    setTimeout(() => {
                      setActiveCheckInCueKey(null);
                      setCheckInFeedback(null);
                      if (!clock.isPlaying) clock.togglePlay();
                    }, 900);
                  }}
                  className="cursor-pointer text-[11px] font-semibold text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                >
                  Skip
                </button>
              </div>
              <p className="text-sm font-semibold leading-relaxed text-[var(--study-text)]">
                <BiDiText text={activeCheckIn.prompt} />
              </p>
              {activeCheckInFeedback && (
                <div
                  className={`space-y-2 rounded-xl border px-3 py-2 text-xs font-medium leading-relaxed ${
                    activeCheckInFeedback.tone === "correct"
                      ? "border-emerald-500/50 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                      : activeCheckInFeedback.tone === "incorrect"
                        ? "border-amber-500/50 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                        : "border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text-soft)]"
                  }`}
                >
                  <p>
                    <BiDiText text={activeCheckInFeedback.text} />
                  </p>
                  {activeCheckInFeedback.tone === "incorrect" && (
                    <button
                      type="button"
                      onClick={() => setCheckInFeedback(null)}
                      className="cursor-pointer rounded-lg border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-2.5 py-1 text-[11px] font-semibold text-[var(--study-text)]"
                    >
                      Try again
                    </button>
                  )}
                </div>
              )}
              {activeCheckIn.options &&
                activeCheckIn.options.length > 0 &&
                !activeCheckInFeedback && (
                <div className="space-y-1.5">
                  {activeCheckIn.options.map((opt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        const graded = gradeMultipleChoiceAnswer({
                          selectedIndex: idx,
                          correctIndex: activeCheckIn.correctIndex,
                          optionsLength: activeCheckIn.options?.length ?? 0,
                        });
                        if (graded.isGraded) {
                          void recordQuizAttempt({
                            topicTitle: clock.activeSection?.title || bookTitle,
                            question: activeCheckIn.prompt,
                            selectedIndex: idx,
                            isCorrect: graded.isCorrect,
                            source: "lecturer",
                            lectureSessionId: preload.sessionId || undefined,
                          });
                          setCheckInFeedback({
                            cueKey: activeCheckInCueKey || "",
                            tone: graded.isCorrect ? "correct" : "incorrect",
                            text: graded.isCorrect
                              ? activeCheckIn.feedbackCorrect ||
                                activeCheckIn.expectedInsight ||
                                "Strong clinical reasoning."
                              : activeCheckIn.feedbackIncorrect ||
                                activeCheckIn.expectedInsight ||
                                "Close — watch the clinical trap here.",
                          });
                        } else {
                          setCheckInFeedback({
                            cueKey: activeCheckInCueKey || "",
                            tone: "recorded",
                            text:
                              activeCheckIn.expectedInsight ||
                              "Thought noted — let's walk through the clinical reasoning together.",
                          });
                        }
                      }}
                      className="w-full cursor-pointer rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-3 py-2 text-left text-xs font-medium transition hover:border-[color:var(--orange)]"
                    >
                      <BiDiText text={opt} />
                    </button>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveCheckInCueKey(null);
                    setCheckInFeedback(null);
                    void liveBridge.startLiveInterruption();
                  }}
                  className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[color:var(--orange)] px-3 py-2 text-xs font-bold text-[color:var(--ink)]"
                >
                  <Mic className="size-3.5" />
                  <span>Answer by Voice</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveCheckInCueKey(null);
                    setCheckInFeedback(null);
                    if (!clock.isPlaying) clock.togglePlay();
                  }}
                  className="cursor-pointer rounded-xl border border-[var(--study-border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--study-glass-hover)]"
                >
                  Continue
                </button>
              </div>
            </div>
          </div>
        )}

        {!professorFlags.professorStage && liveBridge.isLiveActive && (
          <div className="pointer-events-none absolute inset-x-4 top-3 z-30 flex justify-center">
            <div className="pointer-events-auto flex max-w-md items-center gap-2.5 rounded-2xl border border-[color:var(--orange)] bg-[var(--study-surface-solid)]/95 px-3.5 py-2 text-xs shadow-[var(--study-shadow-lg)] backdrop-blur-md">
              <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-emerald-500" />
              <div className="min-w-0 flex-1">
                <p className="font-bold text-[color:var(--orange)]">
                  {liveBridge.mode === "connecting"
                    ? "Connecting Dr. Ascleon Live..."
                    : liveBridge.voiceStatus === "speaking"
                      ? "Dr. Ascleon is answering..."
                      : "Listening — ask your question"}
                </p>
                {liveBridge.currentCaption && (
                  <p className="truncate text-[11px] text-[var(--study-text-soft)]">
                    <BiDiText text={liveBridge.currentCaption} />
                  </p>
                )}
              </div>
              {liveBridge.toggleMute && (
                <button
                  type="button"
                  onClick={liveBridge.toggleMute}
                  className="cursor-pointer rounded-full border border-[var(--study-border)] p-1.5 hover:bg-[var(--study-glass-hover)]"
                  title={liveBridge.isMuted ? "Unmute mic" : "Mute mic"}
                >
                  {liveBridge.isMuted ? (
                    <MicOff className="size-3.5 text-rose-500" />
                  ) : (
                    <Mic className="size-3.5 text-emerald-500" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => void liveBridge.endLiveInterruption(true)}
                className="flex cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-3 py-1 text-[11px] font-bold text-[color:var(--ink)]"
              >
                <PhoneOff className="size-3" />
                <span>Resume</span>
              </button>
            </div>
          </div>
        )}

        {remediationPrompt && (
          <div className="pointer-events-none absolute inset-x-4 bottom-4 z-30 flex justify-center">
            <div className="pointer-events-auto flex max-w-lg items-center gap-3 rounded-2xl border border-amber-500/60 bg-[var(--study-surface-solid)]/95 px-4 py-2.5 text-xs shadow-[var(--study-shadow-lg)] backdrop-blur-md">
              <Sparkles className="size-4 shrink-0 text-amber-500" />
              <span className="flex-1 font-medium">
                Tricky concept! Want Dr. Ascleon to explain this differently with an analogy?
              </span>
              <button
                type="button"
                onClick={() => void handleAdaptiveReexplain()}
                disabled={isGeneratingRemediation}
                className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-[color:var(--orange)] px-3 py-1.5 text-[11px] font-bold text-[color:var(--ink)] disabled:opacity-50"
              >
                {isGeneratingRemediation && <Loader2 className="size-3 animate-spin" />}
                <span>Re-explain Simply</span>
              </button>
              <button
                type="button"
                onClick={() => setRemediationPrompt(null)}
                className="cursor-pointer rounded p-1 text-[var(--study-text-muted)] hover:bg-[var(--study-glass-hover)]"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        )}

        {(!professorFlags.professorStage || clock.isOverview) && clock.needsAudioUnlock && (
          <div className="pointer-events-none absolute inset-x-0 top-14 z-30 flex justify-center">
            <button
              type="button"
              onClick={clock.togglePlay}
              className="pointer-events-auto flex cursor-pointer items-center gap-2 rounded-full bg-[color:var(--orange)] px-4 py-1.5 text-xs font-bold text-[color:var(--ink)] shadow-[var(--study-shadow-lg)]"
            >
              <Volume2 className="size-3.5" />
              <span>Tap to enable professor voice</span>
            </button>
          </div>
        )}

        {(!professorFlags.professorStage || clock.isOverview) &&
          !clock.needsAudioUnlock &&
          (clock.audioError || clock.isVirtualClock) &&
          clock.activeSection && (
            <div className="pointer-events-none absolute inset-x-0 top-14 z-30 flex justify-center px-3">
              <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-amber-500/60 bg-[var(--study-surface-solid)]/95 px-3.5 py-2 text-xs shadow-[var(--study-shadow-lg)] backdrop-blur-md">
                <span className="font-medium text-[var(--study-text-soft)]">
                  {retryFeedback
                    ? retryFeedback
                    : clock.isVirtualClock
                      ? "Reading silently (user opt-in)"
                      : "Voice paused — audio unavailable for this beat"}
                </span>
                <button
                  type="button"
                  disabled={isRetryingVoice}
                  onClick={() => void handleReconnectVoice()}
                  className="flex cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-3 py-1 text-[11px] font-bold text-[color:var(--ink)] disabled:opacity-60"
                >
                  {isRetryingVoice && <Loader2 className="size-3 animate-spin" />}
                  <span>Reconnect Voice</span>
                </button>
                {clock.audioError && !clock.isVirtualClock && (
                  <button
                    type="button"
                    onClick={clock.enableSilentMode}
                    className="cursor-pointer rounded-full border border-[var(--study-border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--study-text-muted)] hover:bg-[var(--study-glass-hover)]"
                  >
                    Continue silently
                  </button>
                )}
              </div>
            </div>
          )}

        {isAskOpen && (
          <form
            onSubmit={handleAskSubmit}
            className="absolute bottom-4 right-4 z-30 flex w-80 max-w-[calc(100%-2rem)] flex-col gap-2 rounded-2xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-3 shadow-[var(--study-shadow-lg)]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[color:var(--orange)]">
                Ask Dr. Ascleon (Beat {clock.activeSectionIndex + 1})
              </span>
              <button
                type="button"
                onClick={() => setIsAskOpen(false)}
                className="cursor-pointer rounded p-0.5 text-[var(--study-text-muted)] hover:bg-[var(--study-glass-hover)]"
              >
                <X className="size-3.5" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={askDraft}
              onChange={(e) => setAskDraft(e.target.value)}
              placeholder="Ask a question about this point..."
              className="rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-3 py-2 text-xs outline-none focus:border-[color:var(--orange)]"
            />
            <button
              type="submit"
              disabled={isAskingDetour || !askDraft.trim()}
              className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[color:var(--orange)] px-3 py-1.5 text-xs font-bold text-[color:var(--ink)] disabled:opacity-50"
            >
              {isAskingDetour ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Send className="size-3.5" />
              )}
              <span>Add Detour Explanation</span>
            </button>
          </form>
        )}
      </div>

      {/* Hide duplicate right rail when top Journey Bar + bottom Dock are already shown */}
      {(!professorFlags.professorStage || clock.isOverview) && (
      <LecturerRightDock
        outline={preload.outline}
        sections={preload.sections}
        sectionStatuses={preload.sectionStatuses}
        sectionErrors={preload.sectionErrors}
        activeSectionIndex={clock.activeSectionIndex}
        sectionElapsedMs={clock.sectionElapsedMs}
        sectionDurationMs={clock.sectionDurationMs}
        activeCue={clock.activeCue}
        isPlaying={clock.isPlaying}
        isBuffering={clock.isBuffering}
        playbackSpeed={clock.playbackSpeed}
        isOverview={clock.isOverview}
        isLiveActive={liveBridge.isLiveActive}
        syncPdfPages={preload.permissions.syncPdfPages}
        handsFree={handsFree}
        isAskOpen={isAskOpen}
        onTogglePlay={clock.togglePlay}
        onNextSpeed={nextSpeed}
        onSelectSection={(idx) => {
          setIsFreeRoam(false);
          setClueHighlightMarkId(null);
          liveBridge.clearSnapshot?.();
          setActiveCheckInCueKey(null);
          setCheckInFeedback(null);
          clock.selectSection(idx);
        }}
        onSeek={clock.seekTo}
        onRetrySection={(idx) => {
          void preload.retrySection(idx);
        }}
        onToggleOverview={() => {
          setIsFreeRoam(false);
          clock.toggleOverview();
        }}
        onToggleLive={() =>
          liveBridge.isLiveActive
            ? void liveBridge.endLiveInterruption(true)
            : void liveBridge.startLiveInterruption()
        }
        onToggleAsk={() => setIsAskOpen((prev) => !prev)}
        onTogglePdfSync={() =>
          preload.persistPermissions({
            syncPdfPages: !preload.permissions.syncPdfPages,
          })
        }
        onToggleHandsFree={() => {
          setHandsFree((prev) => !prev);
          setClueHighlightMarkId(null);
          liveBridge.clearSnapshot?.();
          setActiveCheckInCueKey(null);
          setCheckInFeedback(null);
        }}
        onRestart={() => {
          setIsFreeRoam(false);
          triggeredCheckInsRef.current.clear();
          autoPausedQuizSectionsRef.current.clear();
          setDismissedCheckInKeys([]);
          setSectionQuizStates({});
          setClueHighlightMarkId(null);
          setPointerFallbackHighlightMarkId(null);
          liveBridge.clearSnapshot?.();
          setActiveCheckInCueKey(null);
          setCheckInFeedback(null);
          clock.restart();
        }}
        onChangeScope={() => {
          clock.pause();
          preload.reset();
        }}
      />
      )}

      {focusLayout && focusSection && (
        <div className="absolute inset-0 z-40 flex flex-col bg-[var(--study-surface-solid)]/95 p-4 backdrop-blur-xl">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase text-[color:var(--orange)]">
                Interactive Whiteboard Focus Stage
              </span>
              <h3 className="text-sm font-bold">{focusSection.title}</h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setInkTool("pen")}
                className={`cursor-pointer rounded-full border p-1.5 ${
                  inkTool === "pen"
                    ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15"
                    : "border-[var(--study-border)]"
                }`}
                title="Pen"
              >
                <Pen className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setInkTool("highlighter")}
                className={`cursor-pointer rounded-full border p-1.5 ${
                  inkTool === "highlighter"
                    ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15"
                    : "border-[var(--study-border)]"
                }`}
                title="Highlighter"
              >
                <Highlighter className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setInkTool("eraser")}
                className={`cursor-pointer rounded-full border p-1.5 ${
                  inkTool === "eraser"
                    ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15"
                    : "border-[var(--study-border)]"
                }`}
                title="Eraser"
              >
                <Eraser className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => focusSurfaceRef.current?.undoInk()}
                className="cursor-pointer rounded-full border border-[var(--study-border)] p-1.5"
                title="Undo ink"
              >
                <Undo2 className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setFocusBoardIndex(null)}
                className="ml-2 flex cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-3 py-1 text-xs font-bold text-[color:var(--ink)]"
              >
                <X className="size-3.5" />
                <span>Done</span>
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-hidden rounded-2xl border-2 border-[var(--study-border-strong)] bg-[#FCFBF8]">
            <HandwrittenBoardSurface
              key={`focus-board-${focusBoardIndex}`}
              ref={focusSurfaceRef}
              layout={focusLayout}
              fraction={1}
              isPlaying={false}
              inkTool={inkTool}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function CinematicLectureStage(props: CinematicLectureStageProps) {
  return (
    <ReactFlowProvider>
      <CinematicLectureStageInner {...props} />
    </ReactFlowProvider>
  );
}
