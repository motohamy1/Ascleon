"use client";

import React from "react";
import { ArrowRight, ExternalLink, MapPin, ShieldCheck } from "lucide-react";
import { BiDiText } from "@/components/ui/BiDiText";
import type { BoardOp } from "@/types/lesson-board";
import type { GroundingSourceRef, VisualExhibitSpecV2 } from "@/types/lecturer";

interface VisualExhibitOverlayProps {
  exhibit: VisualExhibitSpecV2;
  boardOps?: BoardOp[];
  groundingSources?: GroundingSourceRef[];
  revealedCount: number;
  theme: "slate" | "editorial";
  isActive: boolean;
}

const EXHIBIT_KIND_LABELS: Record<VisualExhibitSpecV2["kind"], string> = {
  chalk_diagram: "Chalk Diagram",
  analogy_comic: "Clinical Analogy Comic",
  medical_illustration: "Medical Illustration",
  physiology_curve: "Physiology Curve",
  comparison_table: "Differential Comparison",
  recap_map: "Synthesis Recap Map",
};

function renderBoardOp(op: BoardOp, idx: number, isSlate: boolean) {
  const cardCls = isSlate
    ? "rounded-xl border border-slate-700/70 bg-slate-900/65 p-3.5 text-slate-100"
    : "rounded-xl border border-stone-300/80 bg-white/90 p-3.5 text-stone-900 shadow-sm";
  const mutedCls = isSlate ? "text-slate-400" : "text-stone-500";

  switch (op.t) {
    case "title":
      return (
        <div key={idx} className="border-b border-current/10 pb-2">
          <BiDiText
            text={op.text}
            className={`text-base font-bold ${isSlate ? "text-amber-200" : "text-stone-900"}`}
          />
          {op.subtitle && (
            <BiDiText text={op.subtitle} className={`mt-0.5 text-xs ${mutedCls}`} />
          )}
        </div>
      );

    case "write":
      return (
        <div key={idx} className={cardCls}>
          <BiDiText text={op.text} className="text-sm leading-relaxed" />
        </div>
      );

    case "term":
      return (
        <div key={idx} className={cardCls}>
          <div className={`text-xs font-bold uppercase tracking-wide ${isSlate ? "text-emerald-300" : "text-emerald-700"}`}>
            <BiDiText text={op.term} />
          </div>
          <BiDiText text={op.definition} className="mt-1 text-xs leading-relaxed" />
        </div>
      );

    case "bullets":
      return (
        <div key={idx} className={cardCls}>
          {op.heading && (
            <BiDiText
              text={op.heading}
              className={`mb-2 text-xs font-semibold uppercase tracking-wide ${
                isSlate ? "text-sky-300" : "text-sky-700"
              }`}
            />
          )}
          <ul className="space-y-1.5 text-xs">
            {op.items.map((item, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                <BiDiText text={item} className="leading-relaxed" />
              </li>
            ))}
          </ul>
        </div>
      );

    case "flow":
      return (
        <div key={idx} className={cardCls}>
          <div className="flex flex-wrap items-center gap-2">
            {op.steps.map((step, sIdx) => (
              <React.Fragment key={sIdx}>
                <div
                  className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                    step.tone === "pathology"
                      ? isSlate
                        ? "border-rose-500/40 bg-rose-500/15 text-rose-200"
                        : "border-rose-300 bg-rose-50 text-rose-900"
                      : step.tone === "normal"
                        ? isSlate
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                          : "border-emerald-300 bg-emerald-50 text-emerald-900"
                        : isSlate
                          ? "border-slate-700 bg-slate-800/80 text-slate-100"
                          : "border-stone-300 bg-stone-50 text-stone-900"
                  }`}
                >
                  <BiDiText text={step.label} className="font-semibold" />
                  {step.sub && (
                    <BiDiText text={step.sub} className={`mt-0.5 text-[11px] ${mutedCls}`} />
                  )}
                </div>
                {sIdx < op.steps.length - 1 && (
                  <ArrowRight className={`h-3.5 w-3.5 shrink-0 ${mutedCls}`} />
                )}
              </React.Fragment>
            ))}
          </div>
        </div>
      );

    case "compare":
      return (
        <div key={idx} className={cardCls}>
          <div className="grid grid-cols-2 gap-2 border-b border-current/10 pb-1.5 text-xs font-bold">
            <BiDiText text={op.leftTitle} className={isSlate ? "text-sky-300" : "text-sky-700"} />
            <BiDiText text={op.rightTitle} className={isSlate ? "text-amber-300" : "text-amber-700"} />
          </div>
          <div className="mt-2 space-y-1.5 text-xs">
            {op.rows.map((row, rIdx) => (
              <div key={rIdx} className="grid grid-cols-2 gap-2 rounded bg-current/[0.03] px-2 py-1">
                <BiDiText text={row.left} />
                <BiDiText text={row.right} />
              </div>
            ))}
          </div>
        </div>
      );

    case "cycle":
      return (
        <div key={idx} className={cardCls}>
          {op.title && <BiDiText text={op.title} className="mb-2 text-xs font-bold" />}
          <div className="flex flex-wrap items-center gap-2">
            {op.nodes.map((n, nIdx) => (
              <div
                key={nIdx}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  isSlate ? "border-sky-500/40 bg-sky-500/10 text-sky-200" : "border-sky-300 bg-sky-50 text-sky-900"
                }`}
              >
                <BiDiText text={n.label} />
              </div>
            ))}
          </div>
        </div>
      );

    case "timeline":
      return (
        <div key={idx} className={cardCls}>
          <div className="space-y-2 border-l-2 border-amber-400/60 pl-3 text-xs">
            {op.events.map((ev, eIdx) => (
              <div key={eIdx}>
                <span className="font-mono text-[11px] font-semibold text-amber-400">{ev.time}</span>
                <BiDiText text={ev.label} className="mt-0.5" />
              </div>
            ))}
          </div>
        </div>
      );

    case "formula":
      return (
        <div
          key={idx}
          className={`rounded-xl border px-4 py-2.5 text-center font-mono text-xs ${
            isSlate
              ? "border-emerald-500/30 bg-emerald-950/30 text-emerald-200"
              : "border-emerald-300 bg-emerald-50 text-emerald-900"
          }`}
        >
          {op.label && <div className={`mb-1 text-[11px] ${mutedCls}`}>{op.label}</div>}
          <span>{op.tex}</span>
        </div>
      );

    case "data_chart": {
      const maxVal = Math.max(1, ...op.items.map((it) => it.value));
      return (
        <div key={idx} className={cardCls}>
          {op.title && <BiDiText text={op.title} className="mb-2 text-xs font-bold" />}
          <div className="space-y-2 text-xs">
            {op.items.map((it, iIdx) => (
              <div key={iIdx}>
                <div className="mb-0.5 flex items-center justify-between">
                  <BiDiText text={it.label} />
                  <span className="font-mono tabular-nums text-[11px]">
                    {it.value}
                    {op.unit ? ` ${op.unit}` : ""}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-current/10">
                  <div
                    className={`h-full rounded-full ${
                      it.tone === "pathology" ? "bg-rose-400" : "bg-emerald-400"
                    }`}
                    style={{ width: `${Math.min(100, Math.round((it.value / maxVal) * 100))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    default:
      return null;
  }
}

export function VisualExhibitOverlay({
  exhibit,
  boardOps = [],
  groundingSources = [],
  revealedCount,
  theme,
  isActive,
}: VisualExhibitOverlayProps) {
  const isSlate = theme === "slate";
  const visibleOps = boardOps.slice(0, Math.max(1, revealedCount));
  const visibleBubbles = (exhibit.speechBubbles ?? []).slice(0, Math.max(0, revealedCount));
  const visiblePins = (exhibit.calloutPins ?? []).slice(0, Math.max(0, revealedCount));

  return (
    <article
      className={`rounded-2xl border p-5 transition-all duration-300 ${
        isSlate
          ? "border-slate-700/80 bg-[#121c26] text-slate-100 shadow-2xl"
          : "border-stone-300 bg-[#fbf8f1] text-stone-900 shadow-xl"
      } ${isActive ? "ring-2 ring-emerald-400/60" : "opacity-90"}`}
    >
      {/* Header badge */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <span
          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${
            isSlate ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-100 text-emerald-800"
          }`}
        >
          {EXHIBIT_KIND_LABELS[exhibit.kind]}
        </span>
        {exhibit.fallbackMode === "chalk_svg" && !exhibit.imageUrl && (
          <span className={`text-[11px] ${isSlate ? "text-slate-400" : "text-stone-500"}`}>
            Progressive Chalk Board
          </span>
        )}
      </div>

      {/* Text-free 1K raster exhibit with RTL-safe BiDiText overlays */}
      {exhibit.imageUrl && (
        <div className="relative mb-4 overflow-hidden rounded-xl border border-current/15 bg-black/20">
          <img
            src={exhibit.imageUrl}
            alt={exhibit.title}
            className="h-auto w-full object-cover"
          />

          {visiblePins.map((pin, idx) => (
            <div
              key={idx}
              style={{ left: `${pin.xPct * 100}%`, top: `${pin.yPct * 100}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2"
            >
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-950/90 px-2 py-0.5 text-[11px] font-semibold text-amber-300 shadow-lg ring-1 ring-amber-400/60">
                <MapPin className="h-3 w-3" />
                <BiDiText text={pin.label} />
              </span>
            </div>
          ))}

          {visibleBubbles.length > 0 && (
            <div className="grid gap-2 border-t border-current/10 bg-slate-950/85 p-3 sm:grid-cols-2">
              {visibleBubbles.map((bubble, bIdx) => (
                <div
                  key={bIdx}
                  className="rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-2 text-xs text-slate-100"
                >
                  {bubble.speaker && (
                    <div className="mb-0.5 text-[10px] font-bold uppercase text-emerald-300">
                      {bubble.speaker}
                    </div>
                  )}
                  <BiDiText text={bubble.text} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Progressive Board Ops */}
      <div className="space-y-2.5">
        {visibleOps.map((op, idx) => renderBoardOp(op, idx, isSlate))}
      </div>

      {/* Authoritative Grounding Citations */}
      {groundingSources.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-current/10 pt-3 text-[11px]">
          <span className={`inline-flex items-center gap-1 font-medium ${isSlate ? "text-emerald-300" : "text-emerald-700"}`}>
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Medical Grounding:</span>
          </span>
          {groundingSources.slice(0, 2).map((src, sIdx) =>
            src.url ? (
              <a
                key={sIdx}
                href={src.url}
                target="_blank"
                rel="noreferrer"
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 transition ${
                  isSlate
                    ? "border-slate-700 bg-slate-800/70 text-slate-300 hover:text-white"
                    : "border-stone-300 bg-stone-100 text-stone-700 hover:bg-stone-200"
                }`}
              >
                <span className="max-w-[200px] truncate">{src.source}</span>
                {src.year && <span>({src.year})</span>}
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            ) : (
              <span key={sIdx} className={isSlate ? "text-slate-400" : "text-stone-600"}>
                {src.source}
                {src.year ? ` (${src.year})` : ""}
              </span>
            )
          )}
        </div>
      )}
    </article>
  );
}
