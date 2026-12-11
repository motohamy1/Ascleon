"use client";

import React, { useMemo } from "react";
import { Handle, Position } from "@xyflow/react";
import { MessageCircleQuestion } from "lucide-react";
import { HandwrittenBoardSurface } from "@/components/board/HandwrittenBoardSurface";
import { layoutBoardOps } from "@/lib/board/ops-layout";
import { BiDiText } from "@/components/ui/BiDiText";
import type { LessonSection } from "@/types/lesson-board";
import type { DetourNodeRecord } from "@/types/lecturer";

interface DetourNodeProps {
  data: {
    detour: DetourNodeRecord;
  };
}

export function DetourNode({ data }: DetourNodeProps) {
  const { detour } = data;

  const boardLayout = useMemo(() => {
    if (!detour.boardOps || detour.boardOps.length === 0) return null;
    const sec: LessonSection = {
      id: detour.id,
      title: detour.title,
      kind: "concept",
      nodes: [],
      script: [],
      ops: detour.boardOps,
    };
    return layoutBoardOps({
      lessonId: detour.id,
      section: sec,
      sectionIndex: detour.parentSectionIndex,
      links: [],
    });
  }, [detour]);

  return (
    <div className="nodrag nowheel w-[340px] rounded-2xl border-2 border-dashed border-[color:var(--magenta)] bg-[var(--study-surface-solid)] p-3.5 text-[var(--study-text)] shadow-[var(--study-shadow)]">
      <Handle type="target" position={Position.Top} className="!opacity-0" />
      <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[color:var(--magenta)]">
        <MessageCircleQuestion className="size-3.5" />
        <span>Live Detour</span>
      </div>

      <p className="mb-1 text-[11px] font-semibold italic text-[var(--study-text-soft)]">
        &ldquo;{detour.question}&rdquo;
      </p>
      <h4 className="mb-1.5 text-xs font-bold">{detour.title}</h4>
      <p className="text-[11px] leading-relaxed text-[var(--study-text-soft)]">
        <BiDiText text={detour.summary} />
      </p>

      {boardLayout && (
        <div className="mt-2 aspect-video w-full overflow-hidden rounded-xl border border-[var(--study-border)] bg-[#FCFBF8]">
          <HandwrittenBoardSurface
            layout={boardLayout}
            fraction={1}
            isPlaying={false}
            inkTool="none"
          />
        </div>
      )}
    </div>
  );
}
