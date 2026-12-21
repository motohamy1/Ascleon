"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  RotateCcw,
  Send,
  SlidersHorizontal,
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
import type { StudyLanguage } from "@/lib/language";
import {
  buildSpatialStageGraph,
  type QuizAnswerPayload,
} from "@/lib/lecturer/spatial-stage";
import { clampPageToScope } from "@/lib/lecturer/scope";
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
import { DoctorRoamer } from "../DoctorRoamer";
import { TopicScopeGate } from "../TopicScopeGate";
import { Anatomy3DNode } from "../nodes/Anatomy3DNode";
import { DetourNode } from "../nodes/DetourNode";
import { ExplanationCardNode } from "../nodes/ExplanationCardNode";
import { LayeredExhibitNode } from "../nodes/LayeredExhibitNode";
import { QuizNode } from "../nodes/QuizNode";
import { ThoughtBubbleNode } from "../nodes/ThoughtBubbleNode";
import { WhiteboardNode } from "../nodes/WhiteboardNode";
import { BackstagePrepLobby } from "./BackstagePrepLobby";
import { VirtualCameraRig } from "./VirtualCameraRig";

const STAGE_NODE_TYPES = {
  whiteboard: WhiteboardNode,
  thoughtBubble: ThoughtBubbleNode,
  explanationCard: ExplanationCardNode,
  layeredExhibit: LayeredExhibitNode,
  anatomy3d: Anatomy3DNode,
  quiz: QuizNode,
  detour: DetourNode,
} as unknown as NodeTypes;

const SPEEDS = [1, 1.25, 1.5] as const;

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
  onVoiceChange?: (voiceId: string) => void;
}

function CinematicLectureStageInner({
  language,
  voiceId,
  blueprint,
  initialStudyScope,
  scopedSegments = [],
  requestedExternalScope,
  onActiveScopeChange,
  onLanguageChange,
  onVoiceChange,
}: CinematicLectureStageProps) {
  const {
    bookId,
    bookTitle,
    totalPages,
    currentPage,
    onNavigateToPage,
    setActiveLectureSessionId,
  } = useStudyWorkspace();

  const preload = usePreloadQueue({ bookId, totalPages, language, voiceId });
  const clockSections = useMemo(
    () => (preload.lifecycle === "ready" ? preload.sections : []),
    [preload.lifecycle, preload.sections]
  );
  const clock = useDirectorClock({ sections: clockSections });
  const [isRetryingVoice, setIsRetryingVoice] = useState(false);
  const [retryFeedback, setRetryFeedback] = useState<string | null>(null);
  const [handsFree, setHandsFree] = useState(false);
  const [activeCheckInCueKey, setActiveCheckInCueKey] = useState<string | null>(null);
  const handledCheckInsRef = useRef<Set<string>>(new Set());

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

  const liveBridge = useLiveDetourBridge({
    sessionId: preload.sessionId,
    voiceId,
    scope: preload.scope,
    activeSectionIndex: clock.activeSectionIndex,
    activeSection: clock.activeSection,
    onPauseLecture: clock.pause,
    onResumeLecture: () => {
      if (!clock.isPlaying) clock.togglePlay();
    },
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
    if (liveBridge.mode === "fallback_text") {
      setIsAskOpen(true);
      liveBridge.clearFallback();
    }
  }, [liveBridge.mode, liveBridge.clearFallback]);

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

  useEffect(() => {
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
    preload.lifecycle,
    preload.permissions.syncPdfPages,
    preload.scope,
    clock.activeSection?.pageAnchor,
    clock.activeSectionIndex,
    preload.outline,
    onNavigateToPage,
  ]);

  // Proactive Socratic Check-In auto-pause (unless Hands-free is enabled)
  useEffect(() => {
    if (handsFree || preload.lifecycle !== "ready" || liveBridge.isLiveActive) return;
    const checkIn = clock.directorState.socraticCheckIn;
    const cue = clock.directorState.activeTeachingCue;
    if (!checkIn || !cue || !clock.isPlaying) return;
    const key = `${clock.activeSectionIndex}:${cue.id}`;
    if (handledCheckInsRef.current.has(key)) return;
    handledCheckInsRef.current.add(key);
    clock.pause();
    setActiveCheckInCueKey(key);
  }, [
    handsFree,
    preload.lifecycle,
    liveBridge.isLiveActive,
    clock.directorState.socraticCheckIn,
    clock.directorState.activeTeachingCue,
    clock.activeSectionIndex,
    clock.isPlaying,
    clock.pause,
  ]);

  const handleStartFromGate = useCallback(
    (nextScope: LectureScope, nextPermissions: LecturerPermissions) => {
      lastStartArgsRef.current = { scope: nextScope, permissions: nextPermissions };
      lastSyncedPageRef.current = null;
      handledCheckInsRef.current.clear();
      setActiveCheckInCueKey(null);
      setRetryFeedback(null);
      setIsFreeRoam(false);
      setFocusBoardIndex(null);
      void preload.startLecture(nextScope, nextPermissions);
    },
    [preload.startLecture]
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
      const speakingNow = liveBridge.voiceStatus === "speaking";
      return {
        inputRms: liveBridge.voiceStatus === "listening" ? 0.14 : 0,
        outputRms: speakingNow ? 0.28 : 0,
        mouthOpen: speakingNow ? 0.45 : 0,
      };
    }
    return clock.getLiveAudioLevels();
  }, [liveBridge.isLiveActive, liveBridge.voiceStatus, clock.getLiveAudioLevels]);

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

  const { nodes: graphNodes, edges } = useMemo(
    () =>
      buildSpatialStageGraph({
        outline: preload.outline,
        sections: preload.sections,
        detourNodes: preload.detourNodes,
        activeSectionIndex: clock.activeSectionIndex,
        activeFraction: quantizedFraction,
        activeRevealedOpCount: clock.directorState.revealedOpCount,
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
      preload.sections,
      preload.detourNodes,
      preload.sessionId,
      preload.permissions.allowAiAnnotations,
      preload.scope?.topicTitle,
      bookTitle,
      clock.activeSectionIndex,
      quantizedFraction,
      clock.directorState.revealedOpCount,
      clock.isPlaying,
      clock.selectSection,
      handleAnswerSectionQuiz,
    ]
  );

  const [flowNodes, setFlowNodes] = useState<Node[]>([]);

  useEffect(() => {
    setFlowNodes((prev) => {
      if (graphNodes.length === 0 && prev.length === 0) return prev;
      const prevById = new Map(prev.map((n) => [n.id, n]));
      return graphNodes.map((next) => {
        const existing = prevById.get(next.id);
        if (!existing) return next;
        return {
          ...existing,
          ...next,
          position: next.position,
          measured: existing.measured,
          width: existing.width,
          height: existing.height,
          selected: existing.selected,
        };
      });
    });
  }, [graphNodes]);

  const handleNodesChange: OnNodesChange<Node> = useCallback(
    (changes: NodeChangeset<Node>) => {
      setFlowNodes((nds) => changes.applyTo(nds));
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
        voiceId={voiceId}
        blueprint={blueprint}
        segments={scopedSegments}
        initialStudyScope={initialStudyScope}
        initialPermissions={preload.permissions}
        isBootstrapping={false}
        onLanguageChange={onLanguageChange}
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
  const isDirectTalkMode =
    !clock.isOverview &&
    !isFreeRoam &&
    (liveBridge.isLiveActive ||
      Boolean(activeCheckIn) ||
      clock.directorState.stageMode === "direct_talk");
  const activeThoughtBubble =
    isDirectTalkMode && !activeCheckIn && !liveBridge.isLiveActive
      ? clock.directorState.activeThoughtBubble
      : null;
  const hasRightPanelCard = Boolean(activeThoughtBubble || activeCheckIn);

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--study-canvas-bg)] text-[var(--study-text)]">
      <div className="relative flex-1 min-h-0">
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
          className={`absolute inset-0 z-10 transition-all duration-500 ease-out ${
            isDirectTalkMode
              ? "pointer-events-none scale-[0.98] opacity-0"
              : "scale-100 opacity-100"
          }`}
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
              sectionIndex={clock.activeSectionIndex}
              totalBeats={preload.outline.length}
              hasThought={Boolean(clock.activeSection?.thoughtWidget)}
              hasQuiz={Boolean(clock.activeSection?.quizSpec)}
              hasExhibit={Boolean(clock.activeSection?.layeredExhibit)}
              isOverview={clock.isOverview}
              isFreeRoam={isFreeRoam}
              onResumeFollow={() => {
                clock.setIsOverview(false);
                setIsFreeRoam(false);
              }}
            />
          </ReactFlow>
        </div>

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
          targetNodeId={clock.directorState.focusTarget}
          gesture={clock.directorState.gesture}
          pointerFraction={clock.fraction}
          hasThoughtBubble={hasRightPanelCard}
          getAudioLevels={getAudioLevels}
        />

        {/* Right-panel Thought Bubble shown smoothly in Direct Talk Mode */}
        {activeThoughtBubble && (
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
        {activeCheckIn && (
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
                    setActiveCheckInCueKey(null);
                    if (!clock.isPlaying) clock.togglePlay();
                  }}
                  className="cursor-pointer text-[11px] font-semibold text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                >
                  Skip
                </button>
              </div>
              <p className="text-sm font-semibold leading-relaxed text-[var(--study-text)]">
                <BiDiText text={activeCheckIn.prompt} />
              </p>
              {activeCheckIn.options && activeCheckIn.options.length > 0 && (
                <div className="space-y-1.5">
                  {activeCheckIn.options.map((opt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setActiveCheckInCueKey(null);
                        if (!clock.isPlaying) clock.togglePlay();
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

        {liveBridge.isLiveActive && (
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
          <div className="pointer-events-none absolute inset-x-4 bottom-24 z-30 flex justify-center">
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

        {clock.needsAudioUnlock && (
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

        {!clock.needsAudioUnlock &&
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

        {clock.activeCue?.text && (
          <div className="pointer-events-none absolute inset-x-4 bottom-20 z-20 flex justify-center">
            <div className="max-w-2xl rounded-2xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]/90 px-4 py-2 text-center text-xs font-medium leading-relaxed text-[var(--study-text)] shadow-[var(--study-shadow-lg)] backdrop-blur-md">
              <BiDiText text={clock.activeCue.text} />
            </div>
          </div>
        )}

        {isAskOpen && (
          <form
            onSubmit={handleAskSubmit}
            className="absolute bottom-20 right-4 z-30 flex w-80 flex-col gap-2 rounded-2xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-3 shadow-[var(--study-shadow-lg)]"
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

        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center">
          <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]/95 px-3 py-2 shadow-[var(--study-shadow-lg)] backdrop-blur-md">
            <button
              type="button"
              onClick={clock.togglePlay}
              className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-[color:var(--orange)] px-3 py-1.5 text-xs font-bold text-[color:var(--ink)]"
            >
              {clock.isPlaying ? (
                <>
                  <Pause className="size-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="size-3.5" />
                  <span>Play</span>
                </>
              )}
            </button>

            <div className="flex items-center gap-1 px-1">
              {preload.outline.map((item, idx) => {
                const isCurrent = idx === clock.activeSectionIndex;
                const isReady = preload.sections[idx]?.status === "ready";
                return (
                  <button
                    key={item.sectionIndex}
                    type="button"
                    onClick={() => {
                      setIsFreeRoam(false);
                      clock.selectSection(idx);
                    }}
                    title={`${idx + 1}. ${item.title}`}
                    className={`flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold transition ${
                      isCurrent
                        ? "bg-[color:var(--orange)]/20 text-[color:var(--orange)] ring-1 ring-[color:var(--orange)]/50"
                        : isReady
                          ? "bg-[var(--study-surface-muted)] text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
                          : "bg-[var(--study-surface-muted)]/50 text-[var(--study-text-muted)]"
                    }`}
                  >
                    <span>{idx + 1}</span>
                    {!isReady && <Loader2 className="size-2.5 animate-spin" />}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={nextSpeed}
              className="cursor-pointer rounded-xl border border-[var(--study-border)] px-2.5 py-1.5 text-[11px] font-bold hover:bg-[var(--study-glass-hover)]"
              title="Playback speed"
            >
              {clock.playbackSpeed}×
            </button>

            <button
              type="button"
              onClick={() => {
                setIsFreeRoam(false);
                clock.toggleOverview();
              }}
              className={`flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold ${
                clock.isOverview
                  ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                  : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
              }`}
              title="Journey Overview"
            >
              <MapIcon className="size-3.5" />
              <span>Map</span>
            </button>

            <button
              type="button"
              onClick={() =>
                liveBridge.isLiveActive
                  ? void liveBridge.endLiveInterruption(true)
                  : void liveBridge.startLiveInterruption()
              }
              className={`flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold ${
                liveBridge.isLiveActive
                  ? "border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                  : "border-[var(--study-border)] hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              }`}
              title="Interrupt by voice (Gemini Live)"
            >
              <Mic className="size-3.5 text-[color:var(--orange)]" />
              <span>{liveBridge.isLiveActive ? "Live" : "Interrupt"}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAskOpen((prev) => !prev)}
              className="flex cursor-pointer items-center gap-1 rounded-xl border border-[var(--study-border)] px-2.5 py-1.5 text-[11px] font-semibold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Ask a text question"
            >
              <MessageCircleQuestion className="size-3.5 text-[color:var(--orange)]" />
              <span>Ask</span>
            </button>

            <button
              type="button"
              onClick={() =>
                preload.persistPermissions({
                  syncPdfPages: !preload.permissions.syncPdfPages,
                })
              }
              className={`flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold ${
                preload.permissions.syncPdfPages
                  ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                  : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
              }`}
              title="Auto-sync Left Panel PDF pages"
            >
              <BookOpen className="size-3.5" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setHandsFree((prev) => !prev);
                setActiveCheckInCueKey(null);
              }}
              className={`flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold ${
                handsFree
                  ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                  : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
              }`}
              title={
                handsFree
                  ? "Hands-free ON (skips proactive check-in pauses)"
                  : "Hands-free OFF (Dr. Ascleon pauses for Socratic check-ins)"
              }
            >
              <span>{handsFree ? "Continuous" : "Check-ins"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsFreeRoam(false);
                clock.restart();
              }}
              className="cursor-pointer rounded-xl border border-[var(--study-border)] p-1.5 hover:bg-[var(--study-glass-hover)]"
              title="Restart lecture"
            >
              <RotateCcw className="size-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                clock.pause();
                preload.reset();
              }}
              className="flex cursor-pointer items-center gap-1 rounded-xl border border-[var(--study-border)] px-2.5 py-1.5 text-[11px] font-semibold hover:bg-[var(--study-glass-hover)]"
              title="Change scope"
            >
              <SlidersHorizontal className="size-3.5" />
              <span>Scope</span>
            </button>
          </div>
        </div>
      </div>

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
