"use client";

import React, { useEffect, useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { FileText, Image as ImageIcon, Layers, Loader2, Maximize2, Sparkles, X } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { BiDiText } from "@/components/ui/BiDiText";
import {
  ExhibitComicRenderer,
  ExhibitInfographicRenderer,
} from "../stage/ExhibitVisualRenderer";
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
  const [isZoomOpen, setIsZoomOpen] = useState(false);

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
  const hasVectorComic = Boolean(!visualSrc && exhibit.comicSpec);
  const hasVectorInfographic = Boolean(!visualSrc && !exhibit.comicSpec && exhibit.infographicSpec);
  const canZoom = Boolean(visualSrc || hasVectorComic || hasVectorInfographic);

  const badgeLabel =
    exhibit.kind === "concept_infographic"
      ? "Concept Summary Art"
      : exhibit.kind === "analogy_comic"
        ? "Analogy Comic"
        : exhibit.kind === "pdf_figure"
          ? "Source Figure"
          : exhibit.kind === "clinical_chart"
            ? "Clinical Map"
            : "Clinical Illustration";

  return (
    <div
      data-professor-mark-id={`exhibit-${data.sectionIndex}`}
      className={`w-[420px] rounded-2xl border-2 bg-[var(--study-surface-solid)] p-3.5 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] transition-all duration-300 ${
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

      <div className="nodrag relative min-h-[195px] w-full overflow-hidden rounded-xl border border-[var(--study-border)] bg-[#FCFBF8]">
        {visualSrc ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={visualSrc}
              alt={exhibit.title}
              className="h-[195px] w-full cursor-zoom-in object-contain"
              onClick={() => setIsZoomOpen(true)}
            />
            <button
              type="button"
              onClick={() => setIsZoomOpen(true)}
              className="nodrag absolute right-2 top-2 z-20 flex size-7 cursor-pointer items-center justify-center rounded-full border border-slate-300/80 bg-white/90 text-slate-700 shadow-xs hover:border-[color:var(--orange)] hover:text-[color:var(--orange)]"
              title="Zoom illustration"
            >
              <Maximize2 className="size-3.5" />
            </button>
          </>
        ) : isPdfFigure ? (
          <div className="flex h-[195px] items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="size-4 animate-spin text-[color:var(--orange)]" />
            <span>Cropping figure p. {figureRef?.pageNumber}...</span>
          </div>
        ) : hasVectorComic && exhibit.comicSpec ? (
          <>
            <div
              className="nodrag cursor-zoom-in"
              onClick={() => setIsZoomOpen(true)}
            >
              <ExhibitComicRenderer spec={exhibit.comicSpec} />
            </div>
            <button
              type="button"
              onClick={() => setIsZoomOpen(true)}
              className="nodrag absolute right-2 top-2 z-20 flex size-7 cursor-pointer items-center justify-center rounded-full border border-slate-300/80 bg-white/90 text-slate-700 shadow-xs hover:border-[color:var(--orange)] hover:text-[color:var(--orange)]"
              title="Zoom comic"
            >
              <Maximize2 className="size-3.5" />
            </button>
          </>
        ) : hasVectorInfographic && exhibit.infographicSpec ? (
          <>
            <div
              className="nodrag cursor-zoom-in"
              onClick={() => setIsZoomOpen(true)}
            >
              <ExhibitInfographicRenderer spec={exhibit.infographicSpec} />
            </div>
            <button
              type="button"
              onClick={() => setIsZoomOpen(true)}
              className="nodrag absolute right-2 top-2 z-20 flex size-7 cursor-pointer items-center justify-center rounded-full border border-slate-300/80 bg-white/90 text-slate-700 shadow-xs hover:border-[color:var(--orange)] hover:text-[color:var(--orange)]"
              title="Zoom infographic"
            >
              <Maximize2 className="size-3.5" />
            </button>
          </>
        ) : (
          /* Structured Visual Concept Map fallback (legacy exhibits without image or vector spec) */
          <div className="flex min-h-[195px] flex-col justify-center gap-2 bg-gradient-to-br from-[#FCFBF8] via-[#FAF6EE] to-[#F3EDE0] p-3">
            {callouts.length > 0 ? (
              callouts.map((pin, idx) => {
                const isPinned = highlightedIdx === idx;
                const badgeCls =
                  pin.tone === "pathology"
                    ? "bg-rose-600 text-white"
                    : pin.tone === "pearl"
                      ? "bg-amber-500 text-slate-950"
                      : "bg-teal-700 text-white";
                const cardBorder = isPinned
                  ? "border-[color:var(--orange)] bg-white shadow-sm ring-1 ring-[color:var(--orange)]/35"
                  : pin.tone === "pathology"
                    ? "border-rose-200 bg-white/90"
                    : pin.tone === "pearl"
                      ? "border-amber-200 bg-white/90"
                      : "border-teal-200 bg-white/90";
                return (
                  <button
                    key={pin.id}
                    type="button"
                    data-professor-mark-id={`exhibit-${data.sectionIndex}-pin-${idx}`}
                    onClick={() => setSelectedPinIdx((prev) => (prev === idx ? null : idx))}
                    className={`nodrag flex w-full cursor-pointer items-start gap-2 rounded-xl border px-2.5 py-1.5 text-left transition ${cardBorder}`}
                  >
                    <span
                      className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-black ${badgeCls}`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11.5px] font-bold text-slate-900">
                        <BiDiText text={pin.label} />
                      </div>
                      {pin.detail && (
                        <div className="line-clamp-2 text-[10.5px] leading-snug text-slate-600">
                          <BiDiText text={pin.detail} />
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="px-3 text-center">
                <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-teal-700">
                  Visual Concept Summary
                </span>
                <span className="text-xs font-medium text-slate-600">
                  Synced with the primary whiteboard diagram
                </span>
              </div>
            )}
          </div>
        )}

        {visualSrc &&
          callouts.map((pin, idx) => {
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
                data-professor-mark-id={`exhibit-${data.sectionIndex}-pin-${idx}`}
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

      {visualSrc && activeCallout && (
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

      {isZoomOpen && canZoom && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setIsZoomOpen(false)}
          className="nodrag fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/75 p-6 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-white/15 bg-[#FCFBF8] p-4 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setIsZoomOpen(false)}
              className="absolute right-3 top-3 z-10 flex size-8 cursor-pointer items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-slate-900"
              aria-label="Close zoom preview"
            >
              <X className="size-4" />
            </button>
            {visualSrc ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={visualSrc}
                  alt={exhibit.title}
                  className="mx-auto max-h-[78vh] w-auto rounded-2xl object-contain"
                />
                <p className="mt-2 text-center text-xs font-bold text-slate-700">
                  <BiDiText text={exhibit.title} />
                </p>
              </>
            ) : exhibit.comicSpec ? (
              <ExhibitComicRenderer spec={exhibit.comicSpec} expanded />
            ) : exhibit.infographicSpec ? (
              <ExhibitInfographicRenderer spec={exhibit.infographicSpec} expanded />
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
