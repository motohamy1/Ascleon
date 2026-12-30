"use client";

import React from "react";
import { Handle, Position } from "@xyflow/react";
import { CheckCircle2, FileText } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { BiDiText } from "@/components/ui/BiDiText";
import type { LectureOutlineItem } from "@/types/lecturer";

interface StationHeaderNodeProps {
  data: {
    sectionIndex: number;
    totalBeats: number;
    outlineItem: LectureOutlineItem;
    stationState: "past" | "active" | "upcoming";
    onJumpToSection?: (idx: number) => void;
  };
}

export function StationHeaderNode({ data }: StationHeaderNodeProps) {
  const { onNavigateToPage } = useStudyWorkspace();
  const { sectionIndex, totalBeats, outlineItem, stationState, onJumpToSection } = data;

  const isCurrent = stationState === "active";
  const isPast = stationState === "past";

  return (
    <div
      data-station-header={sectionIndex}
      className={`flex w-[940px] items-center justify-between gap-4 rounded-2xl border-2 px-5 py-3 transition-all duration-300 ${
        isCurrent
          ? "border-[color:var(--orange)] bg-[var(--study-surface-solid)] shadow-[var(--study-shadow-lg)] ring-2 ring-[color:var(--orange)]/25"
          : isPast
            ? "border-emerald-500/40 bg-[var(--study-surface-solid)]/80 opacity-65"
            : "border-[var(--study-border)] bg-[var(--study-surface-solid)]/65 opacity-45"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-3 !w-3 !border-0 !bg-[color:var(--orange)]"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!h-3 !w-3 !border-0 !bg-[color:var(--orange)]"
      />

      <button
        type="button"
        onClick={() => onJumpToSection?.(sectionIndex)}
        className="nodrag flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
      >
        <span
          className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-sm font-black ${
            isCurrent
              ? "bg-[color:var(--orange)] text-[color:var(--ink)]"
              : isPast
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                : "bg-[var(--study-surface-muted)] text-[var(--study-text-muted)]"
          }`}
        >
          {isPast ? <CheckCircle2 className="size-4" /> : sectionIndex + 1}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-wider text-[var(--study-text-muted)]">
            <span className={isCurrent ? "text-[color:var(--orange)]" : ""}>
              Station {sectionIndex + 1} of {totalBeats}
            </span>
            <span>·</span>
            <span>{outlineItem.clinicalPhase.replace(/_/g, " ")}</span>
          </div>
          <h2 className="truncate text-base font-extrabold leading-snug text-[var(--study-text)]">
            <BiDiText text={outlineItem.title} />
          </h2>
        </div>
      </button>

      <button
        type="button"
        onClick={() => onNavigateToPage(outlineItem.pageAnchor)}
        className="nodrag inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] px-3 py-1 text-xs font-bold text-[var(--study-text)] hover:border-[color:var(--orange)]"
      >
        <FileText className="size-3.5 text-[color:var(--orange)]" />
        <span>p. {outlineItem.pageAnchor}</span>
      </button>
    </div>
  );
}
