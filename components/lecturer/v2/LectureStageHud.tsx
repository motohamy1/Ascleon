"use client";

import React from "react";
import {
  BookOpen,
  Compass,
  Hand,
  Map as MapIcon,
  Maximize2,
  Moon,
  Pause,
  Play,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { BiDiText } from "@/components/ui/BiDiText";
import type { SwitchScopePrompt } from "@/hooks/lecturer/useLectureLifecycle";
import type { LectureLifecycleState, LectureScope } from "@/types/lecturer";

interface LectureStageHudProps {
  lifecycleState: LectureLifecycleState;
  lockedScope: LectureScope | null;
  beatIndex: number;
  totalBeats: number;
  offsetMs: number;
  durationMs: number;
  isPlaying: boolean;
  isFollowingProfessor: boolean;
  boardTheme: "slate" | "editorial";
  showMiniMap: boolean;
  pendingSwitchPrompt: SwitchScopePrompt | null;
  onTogglePlay: () => void;
  onAskProfessor: () => void;
  onFollowProfessor: () => void;
  onToggleTheme: () => void;
  onToggleMiniMap: () => void;
  onChangeScope: () => void;
  onZoomOutRecap: () => void;
  onAcceptSwitchScope: (suggestedPage: number) => void;
  onDismissSwitchPrompt: () => void;
}

function formatClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function LectureStageHud({
  lifecycleState,
  lockedScope,
  beatIndex,
  totalBeats,
  offsetMs,
  durationMs,
  isPlaying,
  isFollowingProfessor,
  boardTheme,
  showMiniMap,
  pendingSwitchPrompt,
  onTogglePlay,
  onAskProfessor,
  onFollowProfessor,
  onToggleTheme,
  onToggleMiniMap,
  onChangeScope,
  onZoomOutRecap,
  onAcceptSwitchScope,
  onDismissSwitchPrompt,
}: LectureStageHudProps) {
  const progressPct =
    durationMs > 0 ? Math.min(100, Math.max(0, (offsetMs / durationMs) * 100)) : 0;

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-3 sm:p-5">
      {/* Top Bar + One-Shot Non-Blocking Switch Prompt */}
      <div className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        {lockedScope && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-slate-700/80 bg-[#0d141f]/90 px-3 py-2 text-xs text-slate-100 shadow-lg backdrop-blur-md">
            <BookOpen className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <BiDiText
              text={lockedScope.topicTitle || "Locked Lecture"}
              className="max-w-[220px] truncate font-semibold"
            />
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
              p. {lockedScope.startPage}–{lockedScope.endPage}
            </span>
            <button
              type="button"
              onClick={onChangeScope}
              title="Change Lecture Scope"
              className="ml-1 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#0d141f]/90 px-3 py-2 text-xs font-medium text-slate-200 shadow-lg backdrop-blur-md hover:border-slate-500"
          >
            {boardTheme === "slate" ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-300" />
                <span>Editorial Light</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-sky-300" />
                <span>Harvard Slate</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleMiniMap}
            aria-pressed={showMiniMap}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium shadow-lg backdrop-blur-md transition ${
              showMiniMap
                ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                : "border-slate-700/80 bg-[#0d141f]/90 text-slate-300 hover:border-slate-500"
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" />
            <span>Mini-Map</span>
          </button>
        </div>
      </div>

      {/* One-shot non-blocking prompt when browsing PDF outside locked scope */}
      {pendingSwitchPrompt && (
        <div className="pointer-events-auto mx-auto mt-2 flex max-w-md items-center gap-3 rounded-xl border border-sky-400/40 bg-[#0d1522]/95 px-3.5 py-2.5 text-xs text-slate-100 shadow-2xl backdrop-blur-md">
          <span className="flex-1">
            Reading <strong className="text-sky-300">p. {pendingSwitchPrompt.suggestedPage}</strong>{" "}
            outside locked lecture ({pendingSwitchPrompt.currentRangeLabel}).
          </span>
          <button
            type="button"
            onClick={() => onAcceptSwitchScope(pendingSwitchPrompt.suggestedPage)}
            className="rounded-lg bg-sky-400 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-sky-300"
          >
            Switch Scope?
          </button>
          <button
            type="button"
            onClick={onDismissSwitchPrompt}
            aria-label="Keep current lecture scope"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Bottom Controls + Follow Pill */}
      <div className="flex flex-col items-center gap-2.5">
        {!isFollowingProfessor && (
          <button
            type="button"
            onClick={onFollowProfessor}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 shadow-xl shadow-emerald-500/25 transition hover:bg-emerald-400"
          >
            <Compass className="h-3.5 w-3.5" />
            <span>Follow Dr. Ascleon</span>
          </button>
        )}

        <div className="pointer-events-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-700/80 bg-[#0d141f]/95 px-4 py-2.5 text-xs text-slate-100 shadow-2xl backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onTogglePlay}
              disabled={lifecycleState === "INTERLUDE"}
              aria-label={isPlaying ? "Pause lecture" : "Play lecture"}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current" />
              )}
            </button>

            <div className="min-w-[84px]">
              <div className="font-semibold text-slate-100">
                Beat {Math.min(beatIndex + 1, Math.max(1, totalBeats))} / {Math.max(1, totalBeats)}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-400">
                {formatClockMs(offsetMs)} / {formatClockMs(durationMs)}
              </div>
            </div>
          </div>

          <div className="min-w-[120px] flex-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-300 transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onZoomOutRecap}
              title="Zoom out to full board overview"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-xs text-slate-200 hover:border-slate-500"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Recap Zoom</span>
            </button>

            <button
              type="button"
              onClick={onAskProfessor}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow-md hover:bg-amber-300"
            >
              <Hand className="h-3.5 w-3.5" />
              <span>Ask Dr. Ascleon</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
