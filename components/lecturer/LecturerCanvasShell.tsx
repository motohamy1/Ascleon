"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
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
  Highlighter,
  Pen,
  Send,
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
import type { LessonSection } from "@/types/lesson-board";
import type { LectureScope, LiveCanvasArtifact } from "@/types/lecturer";
import { DoctorAvatar3D } from "./DoctorAvatar3D";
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
  requestedExternalScope?: LectureScope | null;
  onActiveScopeChange?: (scope: LectureScope | null) => void;
  onLanguageChange?: (lang: StudyLanguage) => void;
  onVoiceChange?: (voiceId: string) => void;
}

function LecturerCanvasInner({
  language,
  voiceId,
  blueprint,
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
  } = useStudyWorkspace();

  const lecturer = useLecturerSession(language, voiceId);
  const { setCenter, fitView } = useReactFlow();

  const [focusArtifactId, setFocusArtifactId] = useState<string | null>(null);
  const [noteTargetArtifact, setNoteTargetArtifact] = useState<LiveCanvasArtifact | null>(null);
  const [questionDraft, setQuestionDraft] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const [inkTool, setInkTool] = useState<InkTool>("pen");
  const focusSurfaceRef = useRef<HandwrittenBoardSurfaceHandle | null>(null);
  const [dragPositions, setDragPositions] = useState<Record<string, { x: number; y: number }>>({});

  useEffect(() => {
    onActiveScopeChange?.(lecturer.scope);
  }, [lecturer.scope, onActiveScopeChange]);

  useEffect(() => {
    if (requestedExternalScope) {
      void lecturer.startSession(requestedExternalScope);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  } = lecturer;

  const handleOpenNoteForArtifact = useCallback(
    (artifact: LiveCanvasArtifact) => {
      setNoteTargetArtifact(artifact);
      setIsUserNoteOpen(true);
    },
    [setIsUserNoteOpen]
  );

  const graph = useMemo(() => {
    const built = buildLiveCanvasFlowGraph({
      items: canvasItems,
      annotations,
      activeArtifactId,
    });

    const nodes = built.nodes.map((n) => {
      const basePosition = dragPositions[n.id] || n.position;

      if (n.type === "whiteboard") {
        return {
          ...n,
          position: basePosition,
          data: {
            ...n.data,
            fraction: 1,
            isPlaying: false,
            isFocusedInModal: focusArtifactId === n.id,
            onExpandFocusStage: (idOrIdx: string | number) =>
              setFocusArtifactId(String(idOrIdx)),
            onAddNote: handleOpenNoteForArtifact,
            onInkChange: updateArtifactInk,
          },
        };
      }
      if (n.type === "quiz") {
        return {
          ...n,
          position: basePosition,
          data: {
            ...n.data,
            sessionId,
            topicTitle: scope?.topicTitle,
            onSelectOption: handleQuizAnswer,
            onAddNote: handleOpenNoteForArtifact,
          },
        };
      }
      if (
        n.type === "liveClinicalCard" ||
        n.type === "infographicChart" ||
        n.type === "visualSketchComic" ||
        n.type === "anatomy3d"
      ) {
        return {
          ...n,
          position: basePosition,
          data: {
            ...n.data,
            onAddNote: handleOpenNoteForArtifact,
          },
        };
      }
      return { ...n, position: basePosition };
    });

    return { nodes, edges: built.edges, rawNodes: nodes };
  }, [
    canvasItems,
    annotations,
    activeArtifactId,
    sessionId,
    scope?.topicTitle,
    handleQuizAnswer,
    handleOpenNoteForArtifact,
    updateArtifactInk,
    dragPositions,
    focusArtifactId,
  ]);

  const onNodesChange: OnNodesChange<Node> = useCallback(
    (changes) => {
      const posChanges = changes.getByType("position");
      if (posChanges.length === 0) return;
      const updates: Record<string, { x: number; y: number }> = {};
      for (const ch of posChanges) {
        if (ch.position) {
          updates[ch.id] = { x: ch.position.x, y: ch.position.y };
          if (!ch.dragging && !ch.id.startsWith("note-")) {
            updateArtifactPosition(ch.id, {
              x: ch.position.x,
              y: ch.position.y,
            });
          }
        }
      }
      if (Object.keys(updates).length > 0) {
        setDragPositions((prev) => ({ ...prev, ...updates }));
      }
    },
    [updateArtifactPosition]
  );

  // Auto-center ReactFlow viewport on newly projected artifact in canvas_focus mode
  useEffect(() => {
    if (lecturer.stageMode !== "canvas_focus" || !lecturer.isFollowing) return;
    if (graph.rawNodes.length === 0) return;
    const targetNode =
      (activeArtifactId
        ? graph.rawNodes.find((n) => n.id === activeArtifactId)
        : undefined) || graph.rawNodes[graph.rawNodes.length - 1];
    if (!targetNode) return;
    void setCenter(targetNode.position.x + 190, targetNode.position.y + 150, {
      zoom: 0.82,
      duration: 450,
    });
  }, [
    lecturer.stageMode,
    lecturer.isFollowing,
    activeArtifactId,
    graph.rawNodes,
    setCenter,
  ]);

  const handleJumpBack = useCallback(() => {
    lecturer.setIsFollowing(true);
    const targetNode =
      (activeArtifactId
        ? graph.rawNodes.find((n) => n.id === activeArtifactId)
        : undefined) || graph.rawNodes[graph.rawNodes.length - 1];
    if (targetNode) {
      void setCenter(targetNode.position.x + 190, targetNode.position.y + 150, {
        zoom: 0.82,
        duration: 450,
      });
    }
  }, [lecturer, activeArtifactId, graph.rawNodes, setCenter]);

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

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      style={{ backgroundColor: "var(--study-canvas-bg)", color: "var(--study-text)" }}
    >
      {/* Underlying Theme-Matched Interactive Canvas */}
      <ReactFlow
        className="lecturer-react-flow"
        style={{ width: "100%", height: "100%", backgroundColor: "var(--study-canvas-bg)" }}
        nodes={graph.nodes as unknown as Node[]}
        edges={graph.edges as unknown as Edge[]}
        nodeTypes={NODE_TYPES}
        onNodesChange={onNodesChange}
        nodesDraggable
        defaultViewport={lecturerViewport}
        minZoom={0.25}
        maxZoom={1.75}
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
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          bgColor="var(--study-surface-solid)"
          maskColor="var(--study-surface-muted)"
          nodeColor="var(--study-border-strong)"
        />
      </ReactFlow>

      {/* Single Persistent 3D Dr. Ascleon Character (Center Stage OR Corner PiP) */}
      <DoctorAvatar3D
        mode={lecturer.stageMode}
        mood={lecturer.doctorMood}
        status={lecturer.liveVoice.status}
        isPaused={lecturer.isPaused}
        isSpotlight={lecturer.isDoctorSpotlight}
        errorMessage={lecturer.liveVoice.errorMessage}
        getAudioLevels={lecturer.liveVoice.getAudioLevels}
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

      {/* Smart Non-Blocking Source Study Permission Reminder Banner */}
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

      {/* Ask Typed Question Popover */}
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

      {/* Pin Student's Own Note onto Explanation Card / Source Study + Canvas */}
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

      {/* Fullscreen Interactive Focus & Draw Modal */}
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
