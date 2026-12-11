"use client";

import React, { useMemo } from "react";
import { Handle, Position } from "@xyflow/react";
import { Maximize2, PenTool } from "lucide-react";
import { HandwrittenBoardSurface } from "@/components/board/HandwrittenBoardSurface";
import { layoutBoardOps } from "@/lib/board/ops-layout";
import type { LessonSection } from "@/types/lesson-board";
import type { LectureSectionSpec } from "@/types/lecturer";

interface WhiteboardNodeProps {
  data: {
    sectionIndex: number;
    section: LectureSectionSpec;
    isActive?: boolean;
    fraction?: number;
    isPlaying?: boolean;
    onExpandFocusStage?: (sectionIndex: number) => void;
  };
}

export function WhiteboardNode({ data }: WhiteboardNodeProps) {
  const { section, sectionIndex, isActive, fraction = 1, isPlaying = false } = data;

  const layout = useMemo(() => {
    const asLessonSection: LessonSection = {
      id: `sec-${sectionIndex}`,
      title: section.title,
      kind: "mechanism",
      nodes: [],
      script: [],
      ops: section.boardOps,
    };
    return layoutBoardOps({
      lessonId: `lecturer-${sectionIndex}`,
      section: asLessonSection,
      sectionIndex,
      links: [],
    });
  }, [section.title, section.boardOps, sectionIndex]);

  return (
    <div
      className={`w-[360px] rounded-2xl border-2 bg-[var(--study-surface-solid)] p-2.5 shadow-[var(--study-shadow)] ${
        isActive
          ? "border-[color:var(--orange)]"
          : "border-[var(--study-border-strong)]"
      }`}
    >
      <Handle type="target" position={Position.Top} className="!opacity-0" />
      <div className="mb-1.5 flex items-center justify-between px-1">
        <span className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--study-text)]">
          <PenTool className="size-3.5 text-[color:var(--orange)]" />
          <span>Interactive Whiteboard</span>
        </span>
        {data.onExpandFocusStage && (
          <button
            type="button"
            onClick={() => data.onExpandFocusStage?.(sectionIndex)}
            className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:bg-[var(--study-glass-hover)]"
          >
            <Maximize2 className="size-3" />
            <span>Focus & Draw</span>
          </button>
        )}
      </div>

      <div className="nodrag nowheel aspect-video w-full overflow-hidden rounded-xl border border-[var(--study-border)] bg-[#FCFBF8]">
        <HandwrittenBoardSurface
          layout={layout}
          fraction={isActive ? fraction : 1}
          isPlaying={Boolean(isActive && isPlaying)}
          inkTool="none"
        />
      </div>
    </div>
  );
}
