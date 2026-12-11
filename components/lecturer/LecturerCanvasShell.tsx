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
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowRight, Compass, Eraser, Highlighter, Pen, Send, Undo2, Volume2, X } from "lucide-react";
import Link from "next/link";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import {
  HandwrittenBoardSurface,
  type HandwrittenBoardSurfaceHandle,
  type InkTool,
} from "@/components/board/HandwrittenBoardSurface";
import { useLecturerSession } from "@/hooks/useLecturerSession";
import { buildLecturerFlowGraph } from "@/lib/lecturer/graph";
import { layoutBoardOps } from "@/lib/board/ops-layout";
import type { StudyLanguage } from "@/lib/language";
import type { LessonSection } from "@/types/lesson-board";
import type { LectureScope } from "@/types/lecturer";
import { ExplanationCardNode } from "./nodes/ExplanationCardNode";
import { WhiteboardNode } from "./nodes/WhiteboardNode";
import { VisualArtifactNode } from "./nodes/VisualArtifactNode";
import { QuizNode } from "./nodes/QuizNode";
import { NoteNode } from "./nodes/NoteNode";
import { DetourNode } from "./nodes/DetourNode";
import { TopicScopeGate } from "./TopicScopeGate";
import { LecturerControlDock } from "./LecturerControlDock";

const NODE_TYPES = {
  explanationCard: ExplanationCardNode,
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
}

function LecturerCanvasInner({
  language,
  voiceId,
  blueprint,
  requestedExternalScope,
  onActiveScopeChange,
}: LecturerCanvasInnerProps) {
  const {
    bookTitle,
    totalPages,
    currentPage,
    annotations,
    lecturerViewport,
  } = useStudyWorkspace();

  const lecturer = useLecturerSession(language, voiceId);
  const { setCenter, fitView } = useReactFlow();

  const [focusSectionIdx, setFocusSectionIdx] = useState<number | null>(null);
  const [detourDraft, setDetourDraft] = useState("");
  const [inkTool, setInkTool] = useState<InkTool>("pen");
  const focusSurfaceRef = useRef<HandwrittenBoardSurfaceHandle | null>(null);

  useEffect(() => {
    onActiveScopeChange?.(lecturer.scope);
  }, [lecturer.scope, onActiveScopeChange]);

  useEffect(() => {
    if (requestedExternalScope) {
      void lecturer.startSession(requestedExternalScope);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedExternalScope]);

  const activeFraction = useMemo(() => {
    const idx = lecturer.audioEngine.activeSectionIndex;
    const sec = lecturer.sections[idx];
    if (!lecturer.audioEngine.isPlaying && lecturer.audioEngine.sectionElapsedMs === 0) {
      return 1;
    }
    const dur = Math.max(1, sec?.audioDurationMs || 10_000);
    return Math.min(1, Math.max(0.08, lecturer.audioEngine.sectionElapsedMs / dur));
  }, [
    lecturer.audioEngine.activeSectionIndex,
    lecturer.audioEngine.sectionElapsedMs,
    lecturer.audioEngine.isPlaying,
    lecturer.sections,
  ]);

  const graph = useMemo(() => {
    const built = buildLecturerFlowGraph({
      outline: lecturer.outline,
      sections: lecturer.sections,
      detourNodes: lecturer.detourNodes,
      annotations,
      activeSectionIndex: lecturer.audioEngine.activeSectionIndex,
    });

    const nodes = built.nodes.map((n) => {
      if (n.type === "explanationCard") {
        return {
          ...n,
          data: {
            ...n.data,
            allowAiAnnotations: lecturer.permissions.allowAiAnnotations,
            sessionId: lecturer.sessionId,
            onEnableAlwaysAllowAi: () =>
              lecturer.updatePermissions({ allowAiAnnotations: true }),
            onJumpToSection: (idx: number) => void lecturer.jumpToSection(idx),
          },
        };
      }
      if (n.type === "whiteboard") {
        return {
          ...n,
          data: {
            ...n.data,
            fraction: activeFraction,
            isPlaying: lecturer.audioEngine.isPlaying,
            onExpandFocusStage: (idx: number) => setFocusSectionIdx(idx),
          },
        };
      }
      if (n.type === "quiz") {
        return {
          ...n,
          data: {
            ...n.data,
            sessionId: lecturer.sessionId,
            topicTitle: lecturer.scope?.topicTitle,
          },
        };
      }
      return n;
    });

    return { nodes, edges: built.edges };
  }, [
    lecturer,
    annotations,
    activeFraction,
  ]);

  // Automatic viewport tracking when Follow Lecturer is active
  useEffect(() => {
    if (!lecturer.isFollowing || lecturer.outline.length === 0) return;
    if (lecturer.phase !== "playing" && lecturer.phase !== "bootstrapping") return;
    const targetX = lecturer.audioEngine.activeSectionIndex * 460 + 210;
    void setCenter(targetX, 175, { zoom: 0.78, duration: 450 });
  }, [
    lecturer.isFollowing,
    lecturer.phase,
    lecturer.outline.length,
    lecturer.audioEngine.activeSectionIndex,
    setCenter,
  ]);

  const handleJumpBack = useCallback(() => {
    lecturer.setIsFollowing(true);
    const targetX = lecturer.audioEngine.activeSectionIndex * 460 + 210;
    void setCenter(targetX, 175, { zoom: 0.78, duration: 450 });
  }, [lecturer, setCenter]);

  const focusSection =
    focusSectionIdx !== null ? lecturer.sections[focusSectionIdx] : undefined;

  const focusLayout = useMemo(() => {
    if (!focusSection || focusSectionIdx === null) return null;
    const asLessonSection: LessonSection = {
      id: `focus-${focusSectionIdx}`,
      title: focusSection.title,
      kind: "mechanism",
      nodes: [],
      script: [],
      ops: focusSection.boardOps,
    };
    return layoutBoardOps({
      lessonId: `focus-${focusSectionIdx}`,
      section: asLessonSection,
      sectionIndex: focusSectionIdx,
      links: [],
    });
  }, [focusSection, focusSectionIdx]);

  if (lecturer.phase === "idle") {
    return (
      <TopicScopeGate
        bookTitle={bookTitle}
        totalPages={totalPages}
        currentPage={currentPage}
        blueprint={blueprint}
        isBootstrapping={false}
        onStart={(sc) => void lecturer.startSession(sc)}
      />
    );
  }

  if (lecturer.phase === "error") {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="w-full max-w-md rounded-3xl border-2 border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-6 text-center text-[var(--study-text)] shadow-[var(--study-shadow-lg)]">
          <h3 className="mb-2 text-base font-bold">
            {lecturer.billingError ? "AI Lecturer Limit Reached" : "Could Not Start Lecture"}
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
              <button
                type="button"
                onClick={() => void lecturer.startSession(lecturer.scope || undefined)}
                className="cursor-pointer rounded-full bg-[color:var(--orange)] px-4 py-2 text-xs font-bold text-[color:var(--ink)]"
              >
                Retry
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      style={{ backgroundColor: "var(--study-canvas-bg)", color: "var(--study-text)" }}
    >
      {lecturer.phase === "bootstrapping" && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center">
          <div className="rounded-full border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-4 py-1.5 text-xs font-bold shadow-[var(--study-shadow)]">
            Preparing Beat 1 & voice...
          </div>
        </div>
      )}

      {lecturer.phase === "playing" && lecturer.audioEngine.needsAudioUnlock && (
        <div className="pointer-events-auto absolute inset-x-0 top-3 z-30 flex justify-center">
          <button
            type="button"
            onClick={() => lecturer.audioEngine.togglePlay()}
            className="flex cursor-pointer items-center gap-2 rounded-full border-2 border-[color:var(--orange)] bg-[var(--study-surface-solid)] px-4 py-1.5 text-xs font-bold text-[var(--study-text)] shadow-[var(--study-shadow-lg)] hover:bg-[color:var(--orange)]/15"
          >
            <Volume2 className="size-3.5 text-[color:var(--orange)]" />
            <span>Tap to enable Lecturer voice</span>
          </button>
        </div>
      )}

      {!lecturer.isFollowing && (
        <button
          type="button"
          onClick={handleJumpBack}
          className="absolute right-4 top-3 z-30 flex cursor-pointer items-center gap-1.5 rounded-full border border-[color:var(--orange)] bg-[var(--study-surface-solid)] px-3 py-1.5 text-xs font-bold text-[color:var(--orange)] shadow-[var(--study-shadow)] hover:bg-[color:var(--orange)]/10"
        >
          <Compass className="size-3.5" />
          <span>Jump back to Lecturer</span>
        </button>
      )}

      <ReactFlow
        className="lecturer-react-flow"
        style={{ width: "100%", height: "100%", backgroundColor: "var(--study-canvas-bg)" }}
        nodes={graph.nodes as unknown as Node[]}
        edges={graph.edges as unknown as Edge[]}
        nodeTypes={NODE_TYPES}
        defaultViewport={lecturerViewport}
        minZoom={0.25}
        maxZoom={1.75}
        onMoveStart={() => {
          if (lecturer.isFollowing) lecturer.setIsFollowing(false);
        }}
        onMoveEnd={(_, vp) => {
          lecturer.updateViewport(vp);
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

      {lecturer.isTextDetourOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!detourDraft.trim() || lecturer.isSubmittingDetour) return;
            const q = detourDraft;
            setDetourDraft("");
            void lecturer.submitTextDetour(q);
          }}
          className="absolute bottom-20 left-1/2 z-30 flex w-[90%] max-w-md -translate-x-1/2 items-center gap-2 rounded-2xl border-2 border-[color:var(--magenta)] bg-[var(--study-surface-solid)] p-2 shadow-[var(--study-shadow-lg)]"
        >
          <input
            autoFocus
            type="text"
            value={detourDraft}
            onChange={(e) => setDetourDraft(e.target.value)}
            placeholder="Ask a question about this beat..."
            className="flex-1 bg-transparent px-2 py-1 text-xs outline-none"
          />
          <button
            type="submit"
            disabled={lecturer.isSubmittingDetour}
            className="flex cursor-pointer items-center gap-1 rounded-xl bg-[color:var(--magenta)] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
          >
            <Send className="size-3.5" />
            <span>{lecturer.isSubmittingDetour ? "..." : "Ask"}</span>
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

      <LecturerControlDock
        isPlaying={lecturer.audioEngine.isPlaying}
        isDetourLive={lecturer.phase === "detour_live"}
        isFollowing={lecturer.isFollowing}
        permissions={lecturer.permissions}
        outline={lecturer.outline}
        activeSectionIndex={lecturer.audioEngine.activeSectionIndex}
        onTogglePlay={() => lecturer.audioEngine.togglePlay()}
        onStartDetour={() => void lecturer.startDetour()}
        onEndDetour={() => lecturer.endDetour()}
        onOpenTextDetour={() => lecturer.setIsTextDetourOpen(true)}
        onToggleFollow={() => lecturer.setIsFollowing((prev) => !prev)}
        onFitView={() => void fitView({ duration: 350 })}
        onTogglePermission={(key) =>
          lecturer.updatePermissions({ [key]: !lecturer.permissions[key] })
        }
        onSelectSection={(idx) => void lecturer.jumpToSection(idx)}
      />

      {focusLayout && focusSection && (
        <div className="absolute inset-0 z-40 flex flex-col bg-[var(--study-surface-solid)]/95 p-4 backdrop-blur-xl">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase text-[color:var(--orange)]">
                Focus Stage · Beat {(focusSectionIdx ?? 0) + 1}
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
                onClick={() => setFocusSectionIdx(null)}
                className="ml-2 flex cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-3 py-1 text-xs font-bold text-[color:var(--ink)]"
              >
                <X className="size-3.5" />
                <span>Done</span>
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-hidden rounded-2xl border-2 border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]">
            <HandwrittenBoardSurface
              ref={focusSurfaceRef}
              layout={focusLayout}
              fraction={focusSectionIdx === lecturer.audioEngine.activeSectionIndex ? activeFraction : 1}
              isPlaying={
                focusSectionIdx === lecturer.audioEngine.activeSectionIndex &&
                lecturer.audioEngine.isPlaying
              }
              inkTool={inkTool}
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
