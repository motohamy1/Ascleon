"use client";

import React, { useEffect, useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { FileText, Image as ImageIcon, Loader2, PenTool, RotateCcw, Sparkles, StickyNote } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { SketchLayer } from "@/components/whiteboard/SketchLayer";
import { BiDiText } from "@/components/ui/BiDiText";
import type { LiveCanvasArtifact } from "@/types/lecturer";

interface VisualSketchComicNodeProps {
  data: {
    artifact: LiveCanvasArtifact;
    isActive?: boolean;
    onAddNote?: (artifact: LiveCanvasArtifact) => void;
    onReexplain?: (artifact: LiveCanvasArtifact) => void;
    onSummarizeWhiteboard?: (opts: { artifact: LiveCanvasArtifact }) => void;
  };
}

export function VisualSketchComicNode({ data }: VisualSketchComicNodeProps) {
  const { pdfViewerRef, onNavigateToPage } = useStudyWorkspace();
  const { artifact, isActive } = data;
  const [cropUrl, setCropUrl] = useState<string | null>(null);

  const isPdfFigure = artifact.visualKind === "pdf_figure";
  const isComic = artifact.visualKind === "analogy_comic";

  useEffect(() => {
    let cancelled = false;
    if (!isPdfFigure || !artifact.figureRef) return;
    void (async () => {
      const url = await pdfViewerRef.current?.capturePageRegion(
        artifact.figureRef!.pageNumber,
        artifact.figureRef!.rectPct
      );
      if (!cancelled && url) {
        setCropUrl(url);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isPdfFigure, artifact.figureRef, pdfViewerRef]);

  return (
    <div
      className={`w-[380px] rounded-2xl border-2 bg-[var(--study-surface-solid)] p-4 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] ${
        isActive
          ? "border-[color:var(--orange)] ring-2 ring-[color:var(--orange)]/30"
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
      <Handle type="source" position={Position.Top} id="top" className="!opacity-0" />
      <Handle type="source" position={Position.Bottom} id="bottom" className="!opacity-0" />

      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--orange)]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[color:var(--orange)]">
          {isComic ? <Sparkles className="size-3" /> : <ImageIcon className="size-3" />}
          <span>
            {isComic
              ? "Analogy Comic"
              : isPdfFigure
                ? "Source Figure"
                : "Medical Sketch"}
          </span>
        </span>
        <div className="flex items-center gap-1">
          {data.onReexplain && (
            <button
              type="button"
              onClick={() => data.onReexplain?.(artifact)}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Ask Dr. Ascleon to re-explain this visual"
            >
              <RotateCcw className="size-2.5 text-[color:var(--orange)]" />
            </button>
          )}
          {data.onSummarizeWhiteboard && (
            <button
              type="button"
              onClick={() => data.onSummarizeWhiteboard?.({ artifact })}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Summarize figure onto Whiteboard"
            >
              <PenTool className="size-2.5 text-[color:var(--orange)]" />
            </button>
          )}
          {data.onAddNote && (
            <button
              type="button"
              onClick={() => data.onAddNote?.(artifact)}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Pin a note on this illustration"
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

      {isPdfFigure ? (
        cropUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cropUrl}
            alt={artifact.title}
            className="nodrag max-h-[210px] w-full rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] object-contain"
          />
        ) : (
          <div className="flex h-[150px] items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--study-border)] text-xs text-[var(--study-text-muted)]">
            <Loader2 className="size-4 animate-spin text-[color:var(--orange)]" />
            <span>Capturing source figure p. {artifact.figureRef?.pageNumber}...</span>
          </div>
        )
      ) : artifact.vectorData ? (
        <div className="nodrag nowheel overflow-hidden rounded-xl border border-[var(--study-border)] bg-[#FCFBF8]">
          <svg
            viewBox={`0 0 ${artifact.vectorData.width} ${artifact.vectorData.height}`}
            className="aspect-video w-full"
          >
            <SketchLayer
              vectorData={artifact.vectorData}
              frameRect={{
                x: 0,
                y: 0,
                width: artifact.vectorData.width,
                height: artifact.vectorData.height,
              }}
              progress={1}
            />
          </svg>
        </div>
      ) : artifact.status === "loading" ? (
        <div className="flex h-[150px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[color:var(--orange)]/50 bg-[var(--study-surface-muted)] text-xs text-[var(--study-text-soft)]">
          <Loader2 className="size-5 animate-spin text-[color:var(--orange)]" />
          <span>Dr. Ascleon is sketching this illustration...</span>
        </div>
      ) : null}

      {artifact.caption && (
        <p className="mt-2 text-xs leading-relaxed text-[var(--study-text-soft)]">
          <BiDiText text={artifact.caption} />
        </p>
      )}

      {artifact.comicPanels && artifact.comicPanels.length > 0 && (
        <div className="mt-2.5 grid gap-1.5">
          {artifact.comicPanels.map((panel, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-2.5 py-1.5 text-[11px]"
            >
              {panel.badge && (
                <span className="mr-1.5 rounded bg-[color:var(--orange)]/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[color:var(--orange)]">
                  {panel.badge}
                </span>
              )}
              <BiDiText text={panel.caption} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
