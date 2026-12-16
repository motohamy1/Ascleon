"use client";

import React, { useEffect, useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { FileText, Image as ImageIcon, Layers, Loader2, Sparkles } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { BiDiText } from "@/components/ui/BiDiText";
import type { FigureRectPct, LayeredExhibitPayload } from "@/types/lecturer";

interface LayeredExhibitNodeProps {
  data: {
    sectionIndex: number;
    exhibit: LayeredExhibitPayload;
    figureRef?: {
      pageNumber: number;
      rectPct: FigureRectPct;
    };
    pageAnchor?: number;
    isActive?: boolean;
    fraction?: number;
  };
}

export function LayeredExhibitNode({ data }: LayeredExhibitNodeProps) {
  const { pdfViewerRef, onNavigateToPage } = useStudyWorkspace();
  const { exhibit, figureRef, pageAnchor, isActive, fraction = 0 } = data;
  const [cropUrl, setCropUrl] = useState<string | null>(null);
  const [selectedPinIdx, setSelectedPinIdx] = useState<number | null>(null);

  const isPdfFigure = exhibit.kind === "pdf_figure" && Boolean(figureRef);

  useEffect(() => {
    let cancelled = false;
    if (!isPdfFigure || !figureRef) return;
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
  }, [isPdfFigure, figureRef, pdfViewerRef]);

  const callouts = exhibit.callouts || [];
  const autoActiveIdx =
    isActive && callouts.length > 0
      ? Math.min(callouts.length - 1, Math.floor(Math.max(0, Math.min(0.999, fraction)) * callouts.length))
      : null;
  const highlightedIdx = selectedPinIdx !== null ? selectedPinIdx : autoActiveIdx;
  const activeCallout = highlightedIdx !== null ? callouts[highlightedIdx] : callouts[0];

  const visualSrc = isPdfFigure ? cropUrl : exhibit.imageUrl;

  const badgeLabel =
    exhibit.kind === "analogy_comic"
      ? "Analogy Comic"
      : exhibit.kind === "pdf_figure"
        ? "Source Figure"
        : exhibit.kind === "clinical_chart"
          ? "Clinical Map"
          : "Clinical Illustration";

  return (
    <div
      className={`w-[380px] rounded-2xl border-2 bg-[var(--study-surface-solid)] p-3.5 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] ${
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
          {exhibit.kind === "analogy_comic" ? (
            <Sparkles className="size-3" />
          ) : exhibit.kind === "pdf_figure" ? (
            <ImageIcon className="size-3" />
          ) : (
            <Layers className="size-3" />
          )}
          <span>{badgeLabel}</span>
        </span>
        {pageAnchor && (
          <button
            type="button"
            onClick={() => onNavigateToPage(pageAnchor)}
            className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[11px] font-semibold hover:bg-[var(--study-glass-hover)]"
          >
            <FileText className="size-3 text-[color:var(--orange)]" />
            <span>p. {pageAnchor}</span>
          </button>
        )}
      </div>

      <h3 className="mb-2 text-sm font-bold leading-snug">
        <BiDiText text={exhibit.title} />
      </h3>

      <div className="nodrag relative h-[195px] w-full overflow-hidden rounded-xl border border-[var(--study-border)] bg-[#FCFBF8]">
        {visualSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={visualSrc}
            alt={exhibit.title}
            className="h-full w-full object-contain"
          />
        ) : isPdfFigure ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="size-4 animate-spin text-[color:var(--orange)]" />
            <span>Cropping figure p. {figureRef?.pageNumber}...</span>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center bg-gradient-to-br from-[#FCFBF8] to-[#F3EFE6] px-4 text-center">
            <span className="mb-1 text-[10px] font-bold uppercase tracking-wider text-teal-700">
              Ascleon Layered Visual Map
            </span>
            <span className="text-xs font-medium text-slate-600">
              {callouts.length > 0
                ? "Interactive clinical callout pins active"
                : "Synced with primary whiteboard diagram"}
            </span>
          </div>
        )}

        {callouts.map((pin, idx) => {
          const isPinned = highlightedIdx === idx;
          const pinTone =
            pin.tone === "pathology"
              ? "bg-rose-600 text-white"
              : pin.tone === "pearl"
                ? "bg-amber-500 text-slate-950"
                : "bg-teal-700 text-white";

          return (
            <button
              key={pin.id}
              type="button"
              onClick={() => setSelectedPinIdx((prev) => (prev === idx ? null : idx))}
              style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%` }}
              className={`nodrag absolute flex size-6 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-2 border-white text-[11px] font-extrabold shadow-md transition-transform ${pinTone} ${
                isPinned ? "z-20 scale-125 ring-4 ring-[color:var(--orange)]/40" : "z-10 hover:scale-110"
              }`}
              title={pin.label}
            >
              {idx + 1}
            </button>
          );
        })}
      </div>

      {activeCallout && (
        <div className="mt-2.5 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-3 py-2 text-xs">
          <div className="flex items-center gap-1.5 font-bold">
            <span className="inline-flex size-4 items-center justify-center rounded-full bg-[color:var(--orange)] text-[10px] text-[color:var(--ink)]">
              {(highlightedIdx ?? 0) + 1}
            </span>
            <BiDiText text={activeCallout.label} />
          </div>
          {activeCallout.detail && (
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--study-text-soft)]">
              <BiDiText text={activeCallout.detail} />
            </p>
          )}
        </div>
      )}
    </div>
  );
}
