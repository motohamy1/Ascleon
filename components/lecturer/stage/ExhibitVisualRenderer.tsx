"use client";

import React from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { BiDiText } from "@/components/ui/BiDiText";
import type {
  ExhibitComicSpec,
  ExhibitInfographicSpec,
  ExhibitSceneIcon,
} from "@/types/lecturer";

function tonePalette(tone: "normal" | "pathology" | "pearl") {
  if (tone === "pathology") {
    return {
      stroke: "#E11D48",
      bg: "#FFF1F2",
      border: "border-rose-300",
      badge: "bg-rose-600 text-white",
      chip: "bg-rose-100 text-rose-800 border-rose-200",
      accent: "text-rose-700",
    };
  }
  if (tone === "pearl") {
    return {
      stroke: "#D97706",
      bg: "#FFFBEB",
      border: "border-amber-300",
      badge: "bg-amber-500 text-slate-950",
      chip: "bg-amber-100 text-amber-900 border-amber-200",
      accent: "text-amber-700",
    };
  }
  return {
    stroke: "#0F766E",
    bg: "#F0FDFA",
    border: "border-teal-300",
    badge: "bg-teal-700 text-white",
    chip: "bg-teal-100 text-teal-900 border-teal-200",
    accent: "text-teal-800",
  };
}

/**
 * Clean editorial medical & metaphor SVG glyphs (hand-tuned thin charcoal outlines + tone fill).
 * Pure React JSX — zero raw HTML injection, crisp at any zoom.
 */
function SceneIconGlyph({
  icon,
  tone,
  size = 44,
}: {
  icon: ExhibitSceneIcon;
  tone: "normal" | "pathology" | "pearl";
  size?: number;
}) {
  const pal = tonePalette(tone);
  const ink = "#1E293B";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className="shrink-0"
      aria-hidden
    >
      <circle cx="24" cy="24" r="21" fill={pal.bg} stroke={pal.stroke} strokeWidth="2" />
      {icon === "heart" && (
        <path
          d="M24 35s-11-6.5-11-14a6.2 6.2 0 0 1 11-3.9A6.2 6.2 0 0 1 35 21c0 7.5-11 14-11 14Z"
          fill={pal.stroke}
          fillOpacity="0.22"
          stroke={ink}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
      )}
      {icon === "lungs" && (
        <g stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M24 12v10" />
          <path d="M21 19c-4 0-8 4-8 10 0 3 2 5 5 5 3 0 4-3 4-7v-8Z" fill={pal.stroke} fillOpacity="0.2" />
          <path d="M27 19c4 0 8 4 8 10 0 3-2 5-5 5-3 0-4-3-4-7v-8Z" fill={pal.stroke} fillOpacity="0.2" />
        </g>
      )}
      {icon === "brain" && (
        <g stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M23 14a5 5 0 0 0-8 4 4.5 4.5 0 0 0-1 8 5 5 0 0 0 5 7h4V14Z" fill={pal.stroke} fillOpacity="0.18" />
          <path d="M25 14a5 5 0 0 1 8 4 4.5 4.5 0 0 1 1 8 5 5 0 0 1-5 7h-4V14Z" fill={pal.stroke} fillOpacity="0.18" />
          <path d="M18 22h3M27 22h3M18 27h2M28 27h2" />
        </g>
      )}
      {icon === "kidney" && (
        <g stroke={ink} strokeWidth="2" strokeLinecap="round">
          <path d="M19 15c-5 1-7 7-5 14 1.5 5 6 6 8 2 1-2-1-4-1-6s3-4 2-7c-.5-2-2-3.5-4-3Z" fill={pal.stroke} fillOpacity="0.22" />
          <path d="M29 15c5 1 7 7 5 14-1.5 5-6 6-8 2-1-2 1-4 1-6s-3-4-2-7c.5-2 2-3.5 4-3Z" fill={pal.stroke} fillOpacity="0.22" />
        </g>
      )}
      {icon === "cell" && (
        <g stroke={ink} strokeWidth="2">
          <circle cx="24" cy="24" r="11" fill={pal.stroke} fillOpacity="0.16" />
          <circle cx="24" cy="24" r="4.5" fill={pal.stroke} fillOpacity="0.45" />
          <circle cx="17" cy="18" r="1.4" fill={ink} />
          <circle cx="31" cy="29" r="1.4" fill={ink} />
        </g>
      )}
      {icon === "shield" && (
        <path
          d="M24 11l11 4.5v8.5c0 7-4.7 11.8-11 13.5-6.3-1.7-11-6.5-11-13.5v-8.5L24 11Z"
          fill={pal.stroke}
          fillOpacity="0.22"
          stroke={ink}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
      )}
      {icon === "lock_key" && (
        <g stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="13" y="22" width="16" height="12" rx="2.5" fill={pal.stroke} fillOpacity="0.22" />
          <path d="M17 22v-3.5a4 4 0 0 1 8 0V22" />
          <circle cx="33" cy="18" r="3.5" fill={pal.stroke} fillOpacity="0.35" />
          <path d="M33 21.5V31m0-3h3" />
        </g>
      )}
      {icon === "pipe" && (
        <g stroke={ink} strokeWidth="2" strokeLinecap="round">
          <path d="M11 18h26M11 30h26" />
          <rect x="20" y="19" width="8" height="10" rx="2" fill={pal.stroke} fillOpacity="0.55" />
          <path d="M13 24h4M31 24h4" stroke={pal.stroke} strokeWidth="2.4" />
        </g>
      )}
      {icon === "scale" && (
        <g stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M24 13v22M15 35h18M12 18h24" />
          <path d="M12 18l-3 8h6l-3-8ZM36 18l-3 8h6l-3-8Z" fill={pal.stroke} fillOpacity="0.25" />
        </g>
      )}
      {icon === "lightning" && (
        <path
          d="M26 11L15 26h8l-2 11 12-15h-8l1-11Z"
          fill={pal.stroke}
          fillOpacity="0.3"
          stroke={ink}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      )}
      {icon === "alert" && (
        <g stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M24 12l12 22H12L24 12Z" fill={pal.stroke} fillOpacity="0.24" />
          <path d="M24 20v6M24 30h.01" strokeWidth="2.5" />
        </g>
      )}
      {icon === "pill" && (
        <g stroke={ink} strokeWidth="2" transform="rotate(-35 24 24)">
          <rect x="12" y="18" width="24" height="12" rx="6" fill={pal.stroke} fillOpacity="0.22" />
          <path d="M24 18v12" />
        </g>
      )}
      {icon === "drop" && (
        <path
          d="M24 12s9 10.2 9 16a9 9 0 0 1-18 0c0-5.8 9-16 9-16Z"
          fill={pal.stroke}
          fillOpacity="0.25"
          stroke={ink}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
      )}
      {icon === "chart_up" && (
        <g stroke={ink} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13 33h22M13 33V15" />
          <path d="M15 28l6-6 4 3 8-9" stroke={pal.stroke} strokeWidth="2.6" />
          <path d="M29 16h4v4" stroke={pal.stroke} strokeWidth="2.4" />
        </g>
      )}
      {icon === "chart_down" && (
        <g stroke={ink} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13 33h22M13 33V15" />
          <path d="M15 19l6 6 4-3 8 9" stroke={pal.stroke} strokeWidth="2.6" />
          <path d="M29 31h4v-4" stroke={pal.stroke} strokeWidth="2.4" />
        </g>
      )}
      {icon === "clock" && (
        <g stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="24" cy="24" r="11" fill={pal.stroke} fillOpacity="0.16" />
          <path d="M24 17v7l5 3" stroke={pal.stroke} strokeWidth="2.4" />
        </g>
      )}
      {icon === "check" && (
        <g stroke={ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="24" cy="24" r="11" fill={pal.stroke} fillOpacity="0.2" />
          <path d="M18.5 24.5l3.8 3.8 7.5-8" stroke={pal.stroke} strokeWidth="2.8" />
        </g>
      )}
      {icon === "microscope" && (
        <g stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 34h16M21 15l6 3-5 10-6-3 5-10Z" fill={pal.stroke} fillOpacity="0.24" />
          <path d="M27 21a7 7 0 0 1 1 13" />
        </g>
      )}
      {icon === "flame" && (
        <path
          d="M24 11c2 5 8 7 8 15a8 8 0 0 1-16 0c0-4 2.5-6.5 4.5-8.5.5 2.5 2 3.5 2 3.5s.5-5 1.5-10Z"
          fill={pal.stroke}
          fillOpacity="0.28"
          stroke={ink}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      )}
      {icon === "compass" && (
        <g stroke={ink} strokeWidth="2" strokeLinejoin="round">
          <circle cx="24" cy="24" r="11" fill={pal.stroke} fillOpacity="0.15" />
          <path d="M28 20l-2.2 6.2L20 28l2.2-6.2L28 20Z" fill={pal.stroke} fillOpacity="0.5" />
        </g>
      )}
    </svg>
  );
}

export function ExhibitComicRenderer({
  spec,
  expanded = false,
}: {
  spec: ExhibitComicSpec;
  expanded?: boolean;
}) {
  const cols =
    spec.panels.length === 3
      ? "grid-cols-1 sm:grid-cols-3"
      : "grid-cols-2";

  return (
    <div
      className={`flex flex-col gap-2.5 bg-[#FCFBF8] text-slate-900 ${
        expanded ? "p-5" : "p-3"
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 pb-1.5">
        <span className="text-[11px] font-extrabold tracking-tight text-slate-900">
          <BiDiText text={spec.headline} />
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-amber-900">
          <Sparkles className="size-2.5" />
          <span>Comic</span>
        </span>
      </div>

      <div className={`grid gap-2 ${cols}`}>
        {spec.panels.map((panel, idx) => {
          const pal = tonePalette(panel.tone);
          return (
            <div
              key={`${panel.badge}-${idx}`}
              className={`relative flex flex-col justify-between gap-1.5 rounded-xl border-2 bg-white p-2 shadow-[0_2px_0_rgba(15,23,42,0.08)] ${pal.border}`}
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider ${pal.badge}`}
                >
                  {panel.badge}
                </span>
              </div>

              <div className="flex flex-col items-center gap-1.5 py-1 text-center">
                <SceneIconGlyph
                  icon={panel.icon}
                  tone={panel.tone}
                  size={expanded ? 58 : 42}
                />
                {panel.speechBubble && (
                  <div className="relative rounded-lg border border-slate-300 bg-[#FFFDF7] px-2 py-1 text-[9.5px] font-bold italic leading-tight text-slate-800 shadow-xs">
                    “<BiDiText text={panel.speechBubble} />”
                  </div>
                )}
              </div>

              <div>
                <div className="text-[10.5px] font-extrabold leading-tight text-slate-900">
                  <BiDiText text={panel.title} />
                </div>
                <p
                  className={`mt-0.5 leading-snug text-slate-600 ${
                    expanded ? "text-xs" : "line-clamp-3 text-[9.5px]"
                  }`}
                >
                  <BiDiText text={panel.sceneCaption} />
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {spec.bridgeTakeaway && (
        <div className="flex items-start gap-1.5 rounded-xl border border-teal-200 bg-teal-50/80 px-2.5 py-1.5 text-[10.5px] font-semibold leading-snug text-teal-950">
          <ArrowRight className="mt-0.5 size-3 shrink-0 text-teal-700" />
          <span>
            <BiDiText text={spec.bridgeTakeaway} />
          </span>
        </div>
      )}
    </div>
  );
}

export function ExhibitInfographicRenderer({
  spec,
  expanded = false,
}: {
  spec: ExhibitInfographicSpec;
  expanded?: boolean;
}) {
  const isSplit = spec.layout === "split_compare";
  const isFlow = spec.layout === "flow";

  return (
    <div
      className={`flex flex-col gap-2.5 bg-[#FCFBF8] text-slate-900 ${
        expanded ? "p-5" : "p-3"
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b-2 border-slate-900/80 pb-1.5">
        <span className={`${expanded ? "text-base" : "text-[11.5px]"} font-black tracking-tight text-slate-900`}>
          <BiDiText text={spec.headline} />
        </span>
        <span className="shrink-0 rounded-full bg-slate-900 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-300">
          Summary
        </span>
      </div>

      <div
        className={
          isFlow
            ? "flex flex-col gap-1.5"
            : isSplit
              ? "grid grid-cols-2 gap-2"
              : "grid grid-cols-2 gap-2"
        }
      >
        {spec.nodes.map((node, idx) => {
          const pal = tonePalette(node.tone);
          return (
            <React.Fragment key={`${node.label}-${idx}`}>
              <div
                className={`flex items-start gap-2 rounded-xl border bg-white p-2 shadow-xs ${pal.border}`}
              >
                <SceneIconGlyph
                  icon={node.icon}
                  tone={node.tone}
                  size={expanded ? 48 : 34}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`font-extrabold leading-tight text-slate-900 ${expanded ? "text-sm" : "text-[10.5px]"}`}>
                      <BiDiText text={node.label} />
                    </span>
                    {node.value && (
                      <span
                        className={`rounded-full border px-1.5 py-0.5 text-[9px] font-black ${pal.chip}`}
                      >
                        {node.value}
                      </span>
                    )}
                  </div>
                  {node.detail && (
                    <p
                      className={`mt-0.5 leading-snug text-slate-600 ${
                        expanded ? "text-xs" : "line-clamp-2 text-[9.5px]"
                      }`}
                    >
                      <BiDiText text={node.detail} />
                    </p>
                  )}
                </div>
              </div>
              {isFlow && idx < spec.nodes.length - 1 && (
                <div className="flex justify-center">
                  <div className="h-2.5 w-0.5 bg-slate-300" />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {spec.keyRule && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[10.5px] font-bold leading-snug text-amber-950">
          <span className="mr-1 uppercase tracking-wider text-amber-700">Key Rule:</span>
          <BiDiText text={spec.keyRule} />
        </div>
      )}
    </div>
  );
}
