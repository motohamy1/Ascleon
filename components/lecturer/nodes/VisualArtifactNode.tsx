"use client";

import React, { useEffect, useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { Image as ImageIcon } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import type { LectureSectionSpec } from "@/types/lecturer";

interface VisualArtifactNodeProps {
  data: {
    sectionIndex: number;
    section: LectureSectionSpec;
    isActive?: boolean;
  };
}

export function VisualArtifactNode({ data }: VisualArtifactNodeProps) {
  const { pdfViewerRef } = useStudyWorkspace();
  const [cropUrl, setCropUrl] = useState<string | null>(null);
  const figureRef = data.section.figureRef;

  useEffect(() => {
    let cancelled = false;
    if (!figureRef) return;
    void (async () => {
      const url = await pdfViewerRef.current?.capturePageRegion(
        figureRef.pageNumber,
        figureRef.rectPct
      );
      if (!cancelled && url) {
        setCropUrl(url);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [figureRef, pdfViewerRef]);

  return (
    <div className="w-[260px] rounded-2xl border-2 border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-3 shadow-[var(--study-shadow)]">
      <Handle type="target" position={Position.Bottom} className="!opacity-0" />
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-[var(--study-text)]">
        <ImageIcon className="size-3.5 text-[color:var(--orange)]" />
        <span>
          Source Figure {figureRef ? `(p. ${figureRef.pageNumber})` : ""}
        </span>
      </div>
      {cropUrl ? (
        <img
          src={cropUrl}
          alt={`Figure from page ${figureRef?.pageNumber}`}
          className="nodrag max-h-[180px] w-full rounded-lg border border-[var(--study-border)] bg-[var(--study-surface-muted)] object-contain"
        />
      ) : (
        <div className="flex h-[120px] items-center justify-center rounded-lg border border-dashed border-[var(--study-border)] text-[11px] text-[var(--study-text-muted)]">
          Loading figure crop...
        </div>
      )}
    </div>
  );
}
