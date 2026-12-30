"use client";

import React from "react";
import { Handle, Position } from "@xyflow/react";
import { BarChart3, FileText, PenTool, RotateCcw, StickyNote } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { BiDiText } from "@/components/ui/BiDiText";
import type { LiveCanvasArtifact } from "@/types/lecturer";

interface InfographicChartNodeProps {
  data: {
    sectionIndex?: number;
    artifact: LiveCanvasArtifact;
    isActive?: boolean;
    onAddNote?: (artifact: LiveCanvasArtifact) => void;
    onReexplain?: (artifact: LiveCanvasArtifact) => void;
    onSummarizeWhiteboard?: (opts: { artifact: LiveCanvasArtifact }) => void;
  };
}

function getToneColor(tone?: "neutral" | "normal" | "pathology"): string {
  if (tone === "pathology") return "#EF4444";
  if (tone === "normal") return "#14B8A6";
  return "#FF4C00";
}

export function InfographicChartNode({ data }: InfographicChartNodeProps) {
  const { onNavigateToPage } = useStudyWorkspace();
  const { artifact, isActive } = data;
  const chart = artifact.chartSpec;
  if (!chart || chart.series.length === 0) return null;

  const maxVal = Math.max(1, ...chart.series.map((s) => Math.abs(s.value) || 0));
  const svgW = 320;
  const svgH = 155;
  const padX = 24;
  const padTop = 18;
  const padBottom = 34;
  const plotW = svgW - padX * 2;
  const plotH = svgH - padTop - padBottom;

  return (
    <div
      data-professor-mark-id={typeof data.sectionIndex === "number" ? `chart-${data.sectionIndex}` : artifact.id}
      className={`w-[420px] rounded-2xl border-2 bg-[var(--study-surface-solid)] p-4 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] transition-all duration-300 ${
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
          <BarChart3 className="size-3" />
          <span>Clinical Infographic</span>
        </span>
        <div className="flex items-center gap-1">
          {data.onReexplain && (
            <button
              type="button"
              onClick={() => data.onReexplain?.(artifact)}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Ask Dr. Ascleon to re-explain this chart"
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
              title="Pin a note on this chart"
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

      <h3 className="mb-1 text-sm font-bold leading-snug">
        <BiDiText text={artifact.title} />
      </h3>
      {chart.yLabel && (
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--study-text-muted)]">
          Unit: {chart.yLabel}
        </div>
      )}

      <div className="nodrag nowheel overflow-hidden rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-2">
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-[155px] w-full">
          <line
            x1={padX}
            y1={svgH - padBottom}
            x2={svgW - padX}
            y2={svgH - padBottom}
            stroke="currentColor"
            strokeOpacity={0.22}
            strokeWidth={1.2}
          />
          {chart.chartType === "line" ? (
            <>
              <polyline
                fill="none"
                stroke="#FF4C00"
                strokeWidth={2.8}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={chart.series
                  .map((pt, i) => {
                    const step = chart.series.length > 1 ? plotW / (chart.series.length - 1) : 0;
                    const cx = padX + i * step;
                    const cy = svgH - padBottom - (Math.max(0, pt.value) / maxVal) * plotH;
                    return `${cx},${cy}`;
                  })
                  .join(" ")}
              />
              {chart.series.map((pt, i) => {
                const step = chart.series.length > 1 ? plotW / (chart.series.length - 1) : 0;
                const cx = padX + i * step;
                const cy = svgH - padBottom - (Math.max(0, pt.value) / maxVal) * plotH;
                const col = getToneColor(pt.tone);
                return (
                  <g
                    key={i}
                    data-professor-mark-id={
                      typeof data.sectionIndex === "number"
                        ? `chart-${data.sectionIndex}-bar-${i}`
                        : `${artifact.id}-pt-${i}`
                    }
                  >
                    <circle cx={cx} cy={cy} r={5} fill={col} />
                    <text
                      x={cx}
                      y={cy - 8}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill="currentColor"
                    >
                      {pt.value}
                    </text>
                    <text
                      x={cx}
                      y={svgH - 12}
                      textAnchor="middle"
                      fontSize="9"
                      fill="currentColor"
                      opacity={0.75}
                    >
                      {pt.label.slice(0, 12)}
                    </text>
                  </g>
                );
              })}
            </>
          ) : (
            chart.series.map((pt, i) => {
              const slotW = plotW / chart.series.length;
              const barW = Math.min(44, slotW * 0.62);
              const barX = padX + i * slotW + (slotW - barW) / 2;
              const barH = Math.max(4, (Math.max(0, pt.value) / maxVal) * plotH);
              const barY = svgH - padBottom - barH;
              const col = getToneColor(pt.tone);
              return (
                <g
                  key={i}
                  data-professor-mark-id={
                    typeof data.sectionIndex === "number"
                      ? `chart-${data.sectionIndex}-bar-${i}`
                      : `${artifact.id}-bar-${i}`
                  }
                >
                  <rect
                    x={barX}
                    y={barY}
                    width={barW}
                    height={barH}
                    rx={5}
                    fill={col}
                    fillOpacity={0.88}
                  />
                  <text
                    x={barX + barW / 2}
                    y={barY - 5}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="currentColor"
                  >
                    {pt.value}
                  </text>
                  <text
                    x={barX + barW / 2}
                    y={svgH - 12}
                    textAnchor="middle"
                    fontSize="9"
                    fill="currentColor"
                    opacity={0.78}
                  >
                    {pt.label.slice(0, 11)}
                  </text>
                </g>
              );
            })
          )}
        </svg>
      </div>

      {chart.takeaway && (
        <p className="mt-2 text-[11px] leading-relaxed text-[var(--study-text-soft)]">
          <BiDiText text={chart.takeaway} />
        </p>
      )}
    </div>
  );
}
