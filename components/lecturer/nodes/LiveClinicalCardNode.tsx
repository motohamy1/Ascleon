"use client";

import React from "react";
import { Handle, Position } from "@xyflow/react";
import katex from "katex";
import { BookOpen, FileText, PenTool, RotateCcw, Sparkles, StickyNote } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { BiDiText } from "@/components/ui/BiDiText";
import type { LiveCanvasArtifact } from "@/types/lecturer";

interface LiveClinicalCardNodeProps {
  data: {
    artifact: LiveCanvasArtifact;
    isActive?: boolean;
    onAddNote?: (artifact: LiveCanvasArtifact) => void;
    onReexplain?: (artifact: LiveCanvasArtifact) => void;
    onSummarizeWhiteboard?: (opts: { artifact: LiveCanvasArtifact }) => void;
  };
}

export function LiveClinicalCardNode({ data }: LiveClinicalCardNodeProps) {
  const { onNavigateToPage } = useStudyWorkspace();
  const { artifact, isActive } = data;
  const isPearl = artifact.cardVariant === "pearl";

  return (
    <div
      className={`w-[380px] rounded-2xl border-2 bg-[var(--study-surface-solid)] p-4 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] transition-all ${
        isActive
          ? "border-[color:var(--orange)] ring-2 ring-[color:var(--orange)]/30"
          : "border-[var(--study-border-strong)] opacity-95"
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
      <Handle type="source" position={Position.Top} id="top" className="!opacity-0" />
      <Handle type="source" position={Position.Bottom} id="bottom" className="!opacity-0" />

      <div className="mb-2 flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
            isPearl
              ? "bg-amber-500/15 text-amber-600 dark:text-amber-300"
              : "bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
          }`}
        >
          {isPearl ? <Sparkles className="size-3" /> : <BookOpen className="size-3" />}
          <span>
            {artifact.cardVariant === "comparison"
              ? "Clinical Comparison"
              : isPearl
                ? "High-Yield Pearl"
                : "Clinical Concept"}
          </span>
        </span>

        <div className="flex items-center gap-1">
          {data.onReexplain && (
            <button
              type="button"
              onClick={() => data.onReexplain?.(artifact)}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Ask Dr. Ascleon to re-explain this"
            >
              <RotateCcw className="size-2.5 text-[color:var(--orange)]" />
            </button>
          )}
          {data.onSummarizeWhiteboard && (
            <button
              type="button"
              onClick={() => data.onSummarizeWhiteboard?.({ artifact })}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Summarize onto Whiteboard"
            >
              <PenTool className="size-2.5 text-[color:var(--orange)]" />
            </button>
          )}
          {data.onAddNote && (
            <button
              type="button"
              onClick={() => data.onAddNote?.(artifact)}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Pin a note onto this explanation"
            >
              <StickyNote className="size-3 text-[color:var(--orange)]" />
              <span>Note</span>
            </button>
          )}
          {artifact.pageAnchor && (
            <button
              type="button"
              onClick={() => onNavigateToPage(artifact.pageAnchor!)}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[11px] font-semibold hover:bg-[var(--study-glass-hover)]"
            >
              <FileText className="size-3 text-[color:var(--orange)]" />
              <span>p. {artifact.pageAnchor}</span>
            </button>
          )}
        </div>
      </div>

      <h3 className="mb-2 text-sm font-bold leading-snug">
        <BiDiText text={artifact.title} />
      </h3>

      <div className="nodrag nowheel max-h-[260px] space-y-2.5 overflow-y-auto pr-1 text-xs leading-relaxed">
        {artifact.summary && (
          <p className="font-medium text-[var(--study-text)]">
            <BiDiText text={artifact.summary} />
          </p>
        )}

        {artifact.bullets && artifact.bullets.length > 0 && (
          <ul className="list-disc space-y-1 pl-4 text-[var(--study-text-soft)]">
            {artifact.bullets.map((b, idx) => (
              <li key={idx}>
                <BiDiText text={b} />
              </li>
            ))}
          </ul>
        )}

        {artifact.comparisonRows && artifact.comparisonRows.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)]">
            {(artifact.leftTitle || artifact.rightTitle) && (
              <div className="grid grid-cols-2 border-b border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2.5 py-1.5 text-[11px] font-bold">
                <span>{artifact.leftTitle || "Feature A"}</span>
                <span>{artifact.rightTitle || "Feature B"}</span>
              </div>
            )}
            <div className="divide-y divide-[var(--study-border)]">
              {artifact.comparisonRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-2 gap-2 px-2.5 py-1.5 text-[11px]">
                  <span className="text-[var(--study-text)]">
                    <BiDiText text={row.left} />
                  </span>
                  <span className="text-[var(--study-text-soft)]">
                    <BiDiText text={row.right} />
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {artifact.katexFormulas && artifact.katexFormulas.length > 0 && (
          <div className="space-y-1.5 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-2">
            {artifact.katexFormulas.map((tex, idx) => {
              const html = katex.renderToString(tex, {
                throwOnError: false,
                displayMode: false,
              });
              return (
                <div
                  key={idx}
                  className="overflow-x-auto text-center text-xs"
                  dangerouslySetInnerHTML={{ __html: html }}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
