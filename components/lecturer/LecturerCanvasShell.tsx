"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeChangeset,
  type NodeTypes,
  type OnNodesChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowRight,
  BookmarkPlus,
  Compass,
  Eraser,
  FileText,
  HelpCircle,
  Highlighter,
  Lightbulb,
  Mic,
  MicOff,
  Pen,
  Send,
  SkipForward,
  StickyNote,
  Undo2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import {
  HandwrittenBoardSurface,
  type HandwrittenBoardSurfaceHandle,
  type InkTool,
} from "@/components/board/HandwrittenBoardSurface";
import { useLecturerSession } from "@/hooks/useLecturerSession";
import { buildLiveCanvasFlowGraph } from "@/lib/lecturer/graph";
import { layoutBoardOps } from "@/lib/board/ops-layout";
import type { StudyLanguage } from "@/lib/language";
import type { InkStroke } from "@/lib/board/prng-sketch";
import { BiDiText } from "@/components/ui/BiDiText";
import type { LessonSection } from "@/types/lesson-board";
import type {
  LectureScope,
  LiveCanvasArtifact,
  ScopedPageDigest,
} from "@/types/lecturer";
import { DoctorAvatar3D } from "./DoctorAvatar3D";
import { DoctorRoamer } from "./DoctorRoamer";
import { Anatomy3DNode } from "./nodes/Anatomy3DNode";
import { DetourNode } from "./nodes/DetourNode";
import { ExplanationCardNode } from "./nodes/ExplanationCardNode";
import { InfographicChartNode } from "./nodes/InfographicChartNode";
import { LiveClinicalCardNode } from "./nodes/LiveClinicalCardNode";
import { NoteNode } from "./nodes/NoteNode";
import { QuizNode } from "./nodes/QuizNode";
import { VisualArtifactNode } from "./nodes/VisualArtifactNode";
import { VisualSketchComicNode } from "./nodes/VisualSketchComicNode";
import { WhiteboardNode } from "./nodes/WhiteboardNode";
import { LecturerControlDock } from "./LecturerControlDock";
import { TopicScopeGate } from "./TopicScopeGate";

const NODE_TYPES = {
  explanationCard: ExplanationCardNode,
  liveClinicalCard: LiveClinicalCardNode,
  infographicChart: InfographicChartNode,
  visualSketchComic: VisualSketchComicNode,
  anatomy3d: Anatomy3DNode,
  whiteboard: WhiteboardNode,
  visualArtifact: VisualArtifactNode,
  quiz: QuizNode,
  note: NoteNode,
  detour: DetourNode,
} as unknown as NodeTypes;

interface LecturerCanvasInnerProps {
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

function LecturerCanvasInner({
  language,
  voiceId,
  blueprint,
  initialStudyScope,
  scopedSegments = [],
  requestedExternalScope,
  onActiveScopeChange,
  onLanguageChange,
  onVoiceChange,
}: LecturerCanvasInnerProps) {
  const {
    bookTitle,
    totalPages,
    currentPage,
    annotations,
    lecturerViewport,
    setLecturerViewport,
    recordQuizAttempt,
  } = useStudyWorkspace();

  const lecturer = useLecturerSession(language, voiceId, scopedSegments);
  const { setCenter, fitView } = useReactFlow();

  const [focusArtifactId, setFocusArtifactId] = useState<string | null>(null);
  const [noteTargetArtifact, setNoteTargetArtifact] = useState<LiveCanvasArtifact | null>(null);
  const [questionDraft, setQuestionDraft] = useState("");
  const [checkpointAnswerDraft, setCheckpointAnswerDraft] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const [inkTool, setInkTool] = useState<InkTool>("pen");
  const focusSurfaceRef = useRef<HandwrittenBoardSurfaceHandle | null>(null);
  const [flowNodes, setFlowNodes] = useState<Node[]>([]);
  const lastCenteredKeyRef = useRef<string>("");
  const [roamPick] = [null];

  useEffect(() => {
    onActiveScopeChange?.(lecturer.scope);
  }, [lecturer.scope, onActiveScopeChange]);

  useEffect(() => {
    if (requestedExternalScope) {
      void lecturer.startSession(requestedExternalScope);
    }
  }, [requestedExternalScope]);

  const {
    canvasItems,
    activeArtifactId,
    sessionId,
    scope,
    handleQuizAnswer,
    updateArtifactInk,
    updateArtifactPosition,
    setIsUserNoteOpen,
    reexplainConcept,
    summarizeOnWhiteboard,
  } = lecturer;

  const handleOpenNoteForArtifact = useCallback(
    (artifact: LiveCanvasArtifact) => {
      setNoteTargetArtifact(artifact);
      setIsUserNoteOpen(true);
    },
    [setIsUserNoteOpen]
  );

  const builtGraph = useMemo(() => {
    const built = buildLiveCanvasFlowGraph({
      items: canvasItems,
      annotations,
      activeArtifactId,
    });

    const nodes: Node[] = built.nodes.map((n) => {
      let data: Record<string, unknown> = { ...n.data };
      if (n.type === "whiteboard") {
        data = {
          ...data,
          fraction: 1,
          isPlaying: false,
          isFocusedInModal: focusArtifactId === n.id,
          onExpandFocusStage: (idOrIdx: string | number) =>
            setFocusArtifactId(String(idOrIdx)),
          onAddNote: handleOpenNoteForArtifact,
          onReexplain: reexplainConcept,
          onInkChange: updateArtifactInk,
        };
      } else if (n.type === "quiz") {
        data = {
          ...data,
          sessionId,
          topicTitle: scope?.topicTitle,
          onSelectOption: handleQuizAnswer,
          onAddNote: handleOpenNoteForArtifact,
        };
      } else if (
        n.type === "liveClinicalCard" ||
        n.type === "infographicChart" ||
        n.type === "visualSketchComic" ||
        n.type === "anatomy3d"
      ) {
        data = {
          ...data,
          onAddNote: handleOpenNoteForArtifact,
          onReexplain: reexplainConcept,
          onSummarizeWhiteboard: summarizeOnWhiteboard,
        };
      }

      return {
        id: n.id,
        type: n.type,
        position: n.position,
        data,
      };
    });

    return { nodes, edges: built.edges };
  }, [
    canvasItems,
    annotations,
    activeArtifactId,
    sessionId,
    scope?.topicTitle,
    handleQuizAnswer,
    handleOpenNoteForArtifact,
    reexplainConcept,
    summarizeOnWhiteboard,
    updateArtifactInk,
    focusArtifactId,
  ]);

  useEffect(() => {
    setFlowNodes((prev) => {
      const prevById = new Map(prev.map((n) => [n.id, n]));
      return builtGraph.nodes.map((nextNode) => {
        const existing = prevById.get(nextNode.id);
        if (!existing) {
          return nextNode;
        }
        return {
          ...existing,
          ...nextNode,
          position: existing.dragging ? existing.position : nextNode.position,
          measured: existing.measured,
          selected: existing.selected,
          dragging: existing.dragging,
        };
      });
    });
  }, [builtGraph.nodes]);

  const onNodesChange: OnNodesChange<Node> = useCallback(
    (changes: NodeChangeset<Node>) => {
      setFlowNodes((nds) => changes.applyTo(nds));

      const posChanges = changes.getByType("position");
      for (const ch of posChanges) {
        if (ch.position && ch.dragging === false && !ch.id.startsWith("note-")) {
          updateArtifactPosition(ch.id, {
            x: ch.position.x,
            y: ch.position.y,
          });
        }
      }
    },
    [updateArtifactPosition]
  );

  useEffect(() => {
    if (lecturer.stageMode !== "canvas_focus" || !lecturer.isFollowing) return;
    if (builtGraph.nodes.length === 0) return;

    const centerKey = `${lecturer.stageMode}:${activeArtifactId || ""}:${builtGraph.nodes.length}`;
    const targetId = activeArtifactId || builtGraph.nodes[builtGraph.nodes.length - 1]?.id;
    const targetKey = `${lecturer.stageMode}:${targetId || ""}`;
    if (!targetId || lastCenteredKeyRef.current === targetKey) {
      return;
    }

    const targetNode =
      builtGraph.nodes.find((n) => n.id === targetId) ||
      builtGraph.nodes[builtGraph.nodes.length - 1];
    if (!targetNode) return;

    void centerKey;
    lastCenteredKeyRef.current = targetKey;
    void setCenter(targetNode.position.x + 190, targetNode.position.y + 150, {
      zoom: 0.82,
      duration: 450,
    });
  }, [
    lecturer.stageMode,
    lecturer.isFollowing,
    activeArtifactId,
    builtGraph.nodes,
    setCenter,
  ]);

  const handleJumpBack = useCallback(() => {
    lecturer.setIsFollowing(true);
    const targetNode =
      (activeArtifactId
        ? flowNodes.find((n) => n.id === activeArtifactId)
        : undefined) || flowNodes[flowNodes.length - 1];
    if (targetNode) {
      lastCenteredKeyRef.current = `${lecturer.stageMode}:${targetNode.id}`;
      void setCenter(targetNode.position.x + 190, targetNode.position.y + 150, {
        zoom: 0.82,
        duration: 450,
      });
    }
  }, [lecturer, activeArtifactId, flowNodes, setCenter]);

  const focusArtifact = useMemo(
    () =>
      focusArtifactId
        ? lecturer.canvasItems.find((item) => item.id === focusArtifactId)
        : undefined,
    [focusArtifactId, lecturer.canvasItems]
  );

  const focusLayout = useMemo(() => {
    if (!focusArtifact?.boardOps) return null;
    const asSection: LessonSection = {
      id: focusArtifact.id,
      title: focusArtifact.title,
      kind: "mechanism",
      nodes: [],
      script: [],
      ops: focusArtifact.boardOps,
    };
    return layoutBoardOps({
      lessonId: focusArtifact.id,
      section: asSection,
      sectionIndex: 0,
      links: [],
    });
  }, [focusArtifact]);

  if (
    lecturer.phase === "idle" ||
    (lecturer.phase === "bootstrapping" && !lecturer.sessionId)
  ) {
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
        initialPermissions={lecturer.permissions}
        isBootstrapping={lecturer.phase === "bootstrapping"}
        onLanguageChange={onLanguageChange}
        onVoiceChange={onVoiceChange}
        onStart={(sc, perms) => void lecturer.startSession(sc, perms)}
      />
    );
  }

  if (lecturer.phase === "error") {
    return (
      <div
        className="study-dotted-canvas flex h-full items-center justify-center p-6"
        style={{ backgroundColor: "var(--study-canvas-bg)", color: "var(--study-text)" }}
      >
        <div className="w-full max-w-md rounded-3xl border-2 border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-6 text-center text-[var(--study-text)] shadow-[var(--study-shadow-lg)]">
          <h3 className="mb-2 text-base font-bold">
            {lecturer.billingError ? "AI Lecturer Limit Reached" : "Could Not Connect Dr. Ascleon"}
          </h3>
          <p className="mb-4 text-xs text-[var(--study-text-soft)]">
            {lecturer.billingError?.message || lecturer.errorMessage}
          </p>
          <div className="flex items-center justify-center gap-2">
            {lecturer.billingError ? (
              <Link
                href="/subscriptions"
                className="flex items-center gap-1.5 rounded-full bg-[color:var(--orange)] px-4 py-2 text-xs font-bold text-[color:var(--ink)]"
              >
                <span>Upgrade Plan</span>
                <ArrowRight className="size-3.5" />
              </Link>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => lecturer.resetToTopicPicker()}
                  className="cursor-pointer rounded-full border border-[var(--study-border-strong)] px-4 py-2 text-xs font-bold text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
                >
                  Change Topic
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void lecturer.startSession(lecturer.scope || undefined, lecturer.permissions)
                  }
                  className="cursor-pointer rounded-full bg-[color:var(--orange)] px-4 py-2 text-xs font-bold text-[color:var(--ink)]"
                >
                  Retry
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  const pendingPrompt = lecturer.pendingStudyPrompt;
  const activeQ = lecturer.activeQuestion;
  const isMicMuted = lecturer.liveVoice.isMuted;

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      style={{ backgroundColor: "var(--study-canvas-bg)", color: "var(--study-text)" }}
    >
      <ReactFlow
        className="lecturer-react-flow"
        style={{ width: "100%", height: "100%", backgroundColor: "var(--study-canvas-bg)" }}
        nodes={flowNodes}
        edges={builtGraph.edges as unknown as Edge[]}
        nodeTypes={NODE_TYPES}
        onNodesChange={onNodesChange}
        nodesDraggable
        defaultViewport={lecturerViewport}
        minZoom={0.25}
        maxZoom={1.75}
        proOptions={{ hideAttribution: true }}
        onMoveStart={() => {
          if (lecturer.isFollowing) lecturer.setIsFollowing(false);
        }}
        onMoveEnd={(_, vp) => {
          setLecturerViewport(vp);
        }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={22}
          size={1.3}
          color="var(--study-canvas-dot)"
          bgColor="var(--study-canvas-bg)"
        />
        <Controls
          showInteractive={false}
          position="bottom-left"
          className="!bottom-3 !left-3 !overflow-hidden !rounded-xl !border !border-[var(--study-border-strong)] !bg-[var(--study-surface-solid)]/90 !shadow-[var(--study-shadow)]"
        />
      </ReactFlow>

      <DoctorRoamer
        mode={lecturer.stageMode}
        mood={lecturer.doctorMood}
        status={lecturer.liveVoice.status}
        isPaused={lecturer.isPaused}
        targetNodeId={
          activeArtifactId ??
          lecturer.canvasItems[lecturer.canvasItems.length - 1]?.id ??
          null
        }
        getAudioLevels={lecturer.liveVoice.getAudioLevels}
      />

      <DoctorAvatar3D
        mode={lecturer.stageMode}
        status={lecturer.liveVoice.status}
        isPaused={lecturer.isPaused}
        isSpotlight={lecturer.isDoctorSpotlight}
        errorMessage={lecturer.liveVoice.errorMessage}
        currentCaption={lecturer.liveVoice.currentCaption}
        topicTitle={lecturer.scope?.topicTitle || bookTitle}
        activePage={currentPage}
        canvasCount={lecturer.canvasItems.length}
        activeToolStatus={lecturer.liveVoice.activeToolStatus}
        onSwitchStageMode={(nextMode) => lecturer.setStageMode(nextMode)}
        onReconnect={() => void lecturer.reconnectLiveVoice()}
      />

      {lecturer.stageMode === "canvas_focus" && !lecturer.isFollowing && (
        <button
          type="button"
          onClick={handleJumpBack}
          className="absolute right-4 top-3 z-30 flex cursor-pointer items-center gap-1.5 rounded-full border border-[color:var(--orange)] bg-[var(--study-surface-solid)] px-3 py-1.5 text-xs font-bold text-[color:var(--orange)] shadow-[var(--study-shadow)] hover:bg-[color:var(--orange)]/10"
        >
          <Compass className="size-3.5" />
          <span>Focus Active Item</span>
        </button>
      )}

      {pendingPrompt && (
        <div className="pointer-events-auto absolute right-3 top-14 z-30 w-[300px] rounded-2xl border-2 border-[color:var(--orange)] bg-[var(--study-surface-solid)]/95 p-3 text-xs text-[var(--study-text)] shadow-[var(--study-shadow-lg)] backdrop-blur-xl">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[color:var(--orange)]">
              {pendingPrompt.action === "flip_page" ? (
                <>
                  <FileText className="size-3" />
                  <span>Source Page Sync · p. {pendingPrompt.pageNumber}</span>
                </>
              ) : (
                <>
                  <BookmarkPlus className="size-3" />
                  <span>High-Yield Note · p. {pendingPrompt.pageNumber}</span>
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => lecturer.dismissPendingStudyPrompt()}
              className="cursor-pointer rounded p-0.5 text-[var(--study-text-muted)] hover:bg-[var(--study-glass-hover)]"
              aria-label="Dismiss reminder"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <p className="mb-2.5 text-[11px] leading-snug text-[var(--study-text-soft)]">
            {pendingPrompt.action === "flip_page"
              ? `Dr. Ascleon recommends viewing Page ${pendingPrompt.pageNumber} alongside this point.`
              : pendingPrompt.noteText}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void lecturer.approvePendingStudyPrompt(false)}
              className="cursor-pointer rounded-full bg-[color:var(--orange)] px-2.5 py-1 text-[10px] font-bold text-[color:var(--ink)]"
            >
              {pendingPrompt.action === "flip_page"
                ? `Jump to p. ${pendingPrompt.pageNumber}`
                : `Pin Note (p. ${pendingPrompt.pageNumber})`}
            </button>
            <button
              type="button"
              onClick={() => void lecturer.approvePendingStudyPrompt(true)}
              className="cursor-pointer rounded-full border border-[var(--study-border-strong)] px-2.5 py-1 text-[10px] font-bold hover:bg-[var(--study-glass-hover)]"
            >
              Always Allow
            </button>
            {pendingPrompt.action === "pin_note" && (
              <button
                type="button"
                onClick={() => {
                  setNoteDraft(pendingPrompt.noteText || "");
                  lecturer.dismissPendingStudyPrompt();
                  lecturer.setIsUserNoteOpen(true);
                }}
                className="cursor-pointer rounded-full border border-[var(--study-border)] px-2.5 py-1 text-[10px] font-semibold hover:bg-[var(--study-glass-hover)]"
              >
                Edit Own Note
              </button>
            )}
          </div>
        </div>
      )}

      {activeQ && (
        <div className="pointer-events-auto absolute bottom-24 left-1/2 z-30 w-[94%] max-w-lg -translate-x-1/2 rounded-2xl border-2 border-[color:var(--orange)] bg-[var(--study-surface-solid)]/95 p-3.5 text-xs text-[var(--study-text)] shadow-[var(--study-shadow-lg)] backdrop-blur-xl">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                isMicMuted
                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              }`}
            >
              {isMicMuted ? (
                <>
                  <MicOff className="size-3" />
                  <span>Mic Muted · Pick/type below or tap Unmute</span>
                </>
              ) : (
                <>
                  <Mic className="size-3 animate-pulse" />
                  <span>Mic Live · Speak your answer or choose below</span>
                </>
              )}
            </span>

            {isMicMuted && (
              <button
                type="button"
                onClick={() => lecturer.liveVoice.toggleMute()}
                className="cursor-pointer rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
              >
                Unmute & Speak
              </button>
            )}
          </div>

          <div className="mb-2.5 flex items-start gap-2 font-semibold leading-snug">
            <HelpCircle className="mt-0.5 size-4 shrink-0 text-[color:var(--orange)]" />
            <div className="min-w-0 flex-1">
              <BiDiText text={activeQ.question} />
            </div>
          </div>

          {activeQ.kind === "quiz" && activeQ.options && activeQ.options.length > 0 && (
            <div className="mb-2.5 grid gap-1.5">
              {activeQ.options.map((opt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    const correct = idx === (activeQ.correctIndex ?? 0);
                    void recordQuizAttempt({
                      topicTitle: lecturer.scope?.topicTitle || bookTitle,
                      question: activeQ.question,
                      selectedIndex: idx,
                      isCorrect: correct,
                      source: "lecturer",
                      lectureSessionId: lecturer.sessionId || undefined,
                    });
                    if (activeQ.artifactId) {
                      lecturer.handleQuizAnswer(activeQ.artifactId, idx, correct, opt);
                    } else {
                      lecturer.submitQuestionAnswer(opt);
                    }
                  }}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-2.5 py-1.5 text-left text-[11px] font-medium hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
                >
                  <span>
                    <BiDiText text={opt} />
                  </span>
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!checkpointAnswerDraft.trim()) return;
              const ans = checkpointAnswerDraft;
              setCheckpointAnswerDraft("");
              lecturer.submitQuestionAnswer(ans);
            }}
            className="mb-2 flex items-center gap-1.5 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-2 py-1"
          >
            <input
              autoFocus={isMicMuted}
              type="text"
              value={checkpointAnswerDraft}
              onChange={(e) => setCheckpointAnswerDraft(e.target.value)}
              placeholder="Type your answer or reasoning..."
              className="flex-1 bg-transparent px-1 py-1 text-xs outline-none"
            />
            <button
              type="submit"
              className="flex cursor-pointer items-center gap-1 rounded-lg bg-[color:var(--orange)] px-2.5 py-1 text-[11px] font-bold text-[color:var(--ink)]"
            >
              <Send className="size-3" />
              <span>Send</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {lecturer.questionWaitHint ? (
              <span className="text-[10px] font-medium text-[var(--study-text-muted)]">
                Take your time, or ask for a hint.
              </span>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => lecturer.requestQuestionHint()}
                className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2.5 py-1 text-[10.5px] font-semibold hover:bg-[var(--study-glass-hover)]"
              >
                <Lightbulb className="size-3 text-amber-500" />
                <span>Hint</span>
              </button>
              <button
                type="button"
                onClick={() => lecturer.skipQuestionAndExplain()}
                className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border-strong)] px-2.5 py-1 text-[10.5px] font-bold hover:bg-[var(--study-glass-hover)]"
              >
                <SkipForward className="size-3 text-[color:var(--orange)]" />
                <span>Explain & Continue</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {lecturer.isTextDetourOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!questionDraft.trim()) return;
            const q = questionDraft;
            setQuestionDraft("");
            lecturer.askTypedQuestion(q);
          }}
          className="absolute bottom-20 left-1/2 z-30 flex w-[90%] max-w-md -translate-x-1/2 items-center gap-2 rounded-2xl border-2 border-[color:var(--magenta)] bg-[var(--study-surface-solid)] p-2 shadow-[var(--study-shadow-lg)]"
        >
          <input
            autoFocus
            type="text"
            value={questionDraft}
            onChange={(e) => setQuestionDraft(e.target.value)}
            placeholder="Ask Dr. Ascleon anything about this lecture..."
            className="flex-1 bg-transparent px-2 py-1 text-xs outline-none"
          />
          <button
            type="submit"
            className="flex cursor-pointer items-center gap-1 rounded-xl bg-[color:var(--magenta)] px-3 py-1.5 text-xs font-bold text-white"
          >
            <Send className="size-3.5" />
            <span>Ask</span>
          </button>
          <button
            type="button"
            onClick={() => lecturer.setIsTextDetourOpen(false)}
            className="cursor-pointer rounded-lg p-1 text-[var(--study-text-muted)] hover:bg-[var(--study-glass-hover)]"
          >
            <X className="size-4" />
          </button>
        </form>
      )}

      {lecturer.isUserNoteOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!noteDraft.trim()) return;
            const text = noteDraft;
            const target = noteTargetArtifact;
            setNoteDraft("");
            setNoteTargetArtifact(null);
            void lecturer.addUserNoteToStudy(
              text,
              target?.pageAnchor || currentPage,
              target ? { canvasNodeId: target.id, quote: target.title } : undefined
            );
          }}
          className="absolute bottom-20 left-1/2 z-30 flex w-[90%] max-w-md -translate-x-1/2 flex-col gap-2 rounded-2xl border-2 border-[color:var(--orange)] bg-[var(--study-surface-solid)] p-3 shadow-[var(--study-shadow-lg)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5 text-xs font-bold">
              <StickyNote className="size-3.5 shrink-0 text-[color:var(--orange)]" />
              <span className="truncate">
                {noteTargetArtifact
                  ? `Add Note on "${noteTargetArtifact.title}"`
                  : `Add Note to Source Page ${currentPage}`}
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                setNoteTargetArtifact(null);
                lecturer.setIsUserNoteOpen(false);
              }}
              className="cursor-pointer rounded p-0.5 text-[var(--study-text-muted)] hover:bg-[var(--study-glass-hover)]"
            >
              <X className="size-4" />
            </button>
          </div>
          <textarea
            autoFocus
            rows={2}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="Write your clinical note or pearl..."
            className="w-full resize-none rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-2 text-xs outline-none focus:border-[color:var(--orange)]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="submit"
              className="cursor-pointer rounded-xl bg-[color:var(--orange)] px-3 py-1.5 text-xs font-bold text-[color:var(--ink)]"
            >
              Pin Note
            </button>
          </div>
        </form>
      )}

      <LecturerControlDock
        isPaused={lecturer.isPaused}
        isMicMuted={lecturer.liveVoice.isMuted}
        stageMode={lecturer.stageMode}
        canvasCount={lecturer.canvasItems.length}
        isFollowing={lecturer.isFollowing}
        permissions={lecturer.permissions}
        outline={lecturer.outline}
        activeBeatIndex={lecturer.activeBeatIndex}
        onTogglePause={lecturer.togglePause}
        onToggleMicMute={lecturer.liveVoice.toggleMute}
        onSwitchStageMode={(nextMode) => lecturer.setStageMode(nextMode)}
        onOpenTextQuestion={() => lecturer.setIsTextDetourOpen(true)}
        onOpenUserNote={() => {
          setNoteTargetArtifact(null);
          lecturer.setIsUserNoteOpen(true);
        }}
        onReexplain={() => lecturer.reexplainConcept()}
        onSummarizeWhiteboard={() => void lecturer.summarizeOnWhiteboard()}
        onExplainFigure={() => void lecturer.explainPageFigure()}
        onJumpToBeat={(idx) => lecturer.jumpToBeat(idx)}
        onToggleFollow={() => lecturer.setIsFollowing((prev) => !prev)}
        onFitView={() => {
          lecturer.setStageMode("canvas_focus");
          void fitView({ duration: 350 });
        }}
        onTogglePermission={(key) =>
          lecturer.updatePermissions({ [key]: !lecturer.permissions[key] })
        }
        onOpenTopics={() => lecturer.resetToTopicPicker()}
      />

      {focusLayout && focusArtifact && (
        <div className="absolute inset-0 z-40 flex flex-col bg-[var(--study-surface-solid)]/95 p-4 backdrop-blur-xl">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase text-[color:var(--orange)]">
                Interactive Whiteboard Focus Stage
              </span>
              <h3 className="text-sm font-bold">{focusArtifact.title}</h3>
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
                onClick={() => setFocusArtifactId(null)}
                className="ml-2 flex cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-3 py-1 text-xs font-bold text-[color:var(--ink)]"
              >
                <X className="size-3.5" />
                <span>Done</span>
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-hidden rounded-2xl border-2 border-[var(--study-border-strong)] bg-[#FCFBF8]">
            <HandwrittenBoardSurface
              key={focusArtifact.id}
              ref={focusSurfaceRef}
              layout={focusLayout}
              fraction={1}
              isPlaying={false}
              inkTool={inkTool}
              initialInkStrokes={focusArtifact.userInkStrokes as InkStroke[] | undefined}
              onInkStrokesChange={(strokes) =>
                lecturer.updateArtifactInk(focusArtifact.id, strokes)
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function LecturerCanvasShell(props: LecturerCanvasInnerProps) {
  return (
    <ReactFlowProvider>
      <LecturerCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
