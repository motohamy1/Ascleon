"use client";

import React, { useMemo, useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { Eraser, Maximize2, Pen, PenTool, RotateCcw, StickyNote } from "lucide-react";
import { HandwrittenBoardSurface, type InkTool } from "@/components/board/HandwrittenBoardSurface";
import { layoutBoardOps } from "@/lib/board/ops-layout";
import type { InkStroke } from "@/lib/board/prng-sketch";
import type { LessonSection } from "@/types/lesson-board";
import type { LectureSectionSpec, LiveCanvasArtifact } from "@/types/lecturer";

interface WhiteboardNodeProps {
  data: {
    sectionIndex?: number;
    section?: LectureSectionSpec;
    artifact?: LiveCanvasArtifact;
    isActive?: boolean;
    fraction?: number;
    revealedOpCount?: number | null;
    isPlaying?: boolean;
    isFocusedInModal?: boolean;
    onExpandFocusStage?: (idOrIdx: string | number) => void;
    onAddNote?: (artifact: LiveCanvasArtifact) => void;
    onReexplain?: (artifact: LiveCanvasArtifact) => void;
    onInkChange?: (artifactId: string, strokes: InkStroke[]) => void;
  };
}

export function WhiteboardNode({ data }: WhiteboardNodeProps) {
  const {
    section,
    artifact,
    sectionIndex = 0,
    isActive,
    fraction = 1,
    revealedOpCount = null,
    isPlaying = false,
  } = data;
  const [inlineTool, setInlineTool] = useState<InkTool>("none");

  const boardTitle = artifact?.title || section?.title || "Interactive Whiteboard";
  const expandKey = artifact ? artifact.id : sectionIndex;
  const boardOps = useMemo(
    () => artifact?.boardOps || section?.boardOps || [],
    [artifact?.boardOps, section?.boardOps]
  );

  const layout = useMemo(() => {
    const asLessonSection: LessonSection = {
      id: artifact ? artifact.id : `sec-${sectionIndex}`,
      title: boardTitle,
      kind: "mechanism",
      nodes: [],
      script: [],
      ops: boardOps,
    };
    return layoutBoardOps({
      lessonId: artifact ? artifact.id : `lecturer-${sectionIndex}`,
      section: asLessonSection,
      sectionIndex,
      links: [],
    });
  }, [artifact, boardOps, boardTitle, sectionIndex]);

  const effectiveFraction = useMemo(() => {
    if (!isActive) return 1;
    if (typeof revealedOpCount === "number" && boardOps.length > 0) {
      const cap = Math.max(0, Math.min(1, revealedOpCount / boardOps.length));
      return Math.min(fraction, cap);
    }
    return fraction;
  }, [isActive, revealedOpCount, boardOps.length, fraction]);

  return (
    <div
      className={`w-[404px] rounded-2xl border-2 bg-[var(--study-surface-solid)] p-2.5 shadow-[var(--study-shadow-lg)] ${
        isActive
          ? "border-[color:var(--orange)] ring-2 ring-[color:var(--orange)]/25"
          : "border-[var(--study-border-strong)]"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-0 !bg-[color:var(--orange)]"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-0 !bg-[color:var(--orange)]"
      />
      <Handle type="target" position={Position.Top} className="!opacity-0" />
      <Handle type="source" position={Position.Top} id="top" className="!opacity-0" />
      <Handle type="source" position={Position.Bottom} id="bottom" className="!opacity-0" />

      <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold text-[var(--study-text)]">
          <PenTool className="size-3.5 shrink-0 text-[color:var(--orange)]" />
          <span className="truncate">{boardTitle}</span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setInlineTool((t) => (t === "pen" ? "none" : "pen"))}
            className={`nodrag flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
              inlineTool === "pen"
                ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
            }`}
            title="Draw directly on board"
          >
            <Pen className="size-2.5" />
          </button>
          {inlineTool !== "none" && (
            <button
              type="button"
              onClick={() => setInlineTool((t) => (t === "eraser" ? "pen" : "eraser"))}
              className={`nodrag flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                inlineTool === "eraser"
                  ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                  : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
              }`}
              title="Eraser"
            >
              <Eraser className="size-2.5" />
            </button>
          )}
          {data.onReexplain && artifact && (
            <button
              type="button"
              onClick={() => data.onReexplain?.(artifact)}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Ask Dr. Ascleon to re-explain this whiteboard"
            >
              <RotateCcw className="size-2.5 text-[color:var(--orange)]" />
            </button>
          )}
          {data.onAddNote && artifact && (
            <button
              type="button"
              onClick={() => data.onAddNote?.(artifact)}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Pin a note on this whiteboard"
            >
              <StickyNote className="size-2.5 text-[color:var(--orange)]" />
            </button>
          )}
          {data.onExpandFocusStage && (
            <button
              type="button"
              onClick={() => data.onExpandFocusStage?.(expandKey)}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:bg-[var(--study-glass-hover)]"
            >
              <Maximize2 className="size-3" />
              <span>Expand</span>
            </button>
          )}
        </div>
      </div>

      <div className="nodrag nowheel aspect-video w-full overflow-hidden rounded-xl border border-[var(--study-border)] bg-[#FCFBF8]">
        <HandwrittenBoardSurface
          key={`${String(expandKey)}-${data.isFocusedInModal ? "modal" : "inline"}`}
          layout={layout}
          fraction={effectiveFraction}
          isPlaying={Boolean(isActive && isPlaying)}
          inkTool={inlineTool}
          initialInkStrokes={artifact?.userInkStrokes as InkStroke[] | undefined}
          onInkStrokesChange={(strokes) => {
            if (artifact) data.onInkChange?.(artifact.id, strokes);
          }}
        />
      </div>
    </div>
  );
}
