"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  FileText,
  Loader2,
  Map as MapIcon,
  MessageCircleQuestion,
  Mic,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { BiDiText } from "@/components/ui/BiDiText";
import type { BeatCompileStatus } from "@/hooks/lecturer/usePreloadQueue";
import type { LectureCue, LectureOutlineItem, LectureSectionSpec } from "@/types/lecturer";

export interface LecturerRightDockProps {
  outline: LectureOutlineItem[];
  sections: Array<LectureSectionSpec | undefined>;
  sectionStatuses: Record<number, BeatCompileStatus>;
  sectionErrors: Record<number, string>;
  activeSectionIndex: number;
  sectionElapsedMs: number;
  sectionDurationMs: number;
  activeCue: LectureCue | null;
  isPlaying: boolean;
  isBuffering: boolean;
  playbackSpeed: number;
  isOverview: boolean;
  isLiveActive: boolean;
  syncPdfPages: boolean;
  handsFree: boolean;
  isAskOpen: boolean;
  onTogglePlay: () => void;
  onNextSpeed: () => void;
  onSelectSection: (index: number) => void;
  onSeek: (offsetMs: number) => void;
  onRetrySection: (index: number) => void;
  onToggleOverview: () => void;
  onToggleLive: () => void;
  onToggleAsk: () => void;
  onTogglePdfSync: () => void;
  onToggleHandsFree: () => void;
  onRestart: () => void;
  onChangeScope: () => void;
}

type DockTab = "controls" | "transcript";

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function LecturerRightDock({
  outline,
  sections,
  sectionStatuses,
  sectionErrors,
  activeSectionIndex,
  sectionElapsedMs,
  sectionDurationMs,
  activeCue,
  isPlaying,
  isBuffering,
  playbackSpeed,
  isOverview,
  isLiveActive,
  syncPdfPages,
  handsFree,
  isAskOpen,
  onTogglePlay,
  onNextSpeed,
  onSelectSection,
  onSeek,
  onRetrySection,
  onToggleOverview,
  onToggleLive,
  onToggleAsk,
  onTogglePdfSync,
  onToggleHandsFree,
  onRestart,
  onChangeScope,
}: LecturerRightDockProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>("controls");
  const activeCueRef = useRef<HTMLButtonElement | null>(null);

  const activeSection = sections[activeSectionIndex];
  const cues = activeSection?.cues || [];
  const safeDuration = Math.max(1000, sectionDurationMs);
  const clampedElapsed = Math.max(0, Math.min(safeDuration, sectionElapsedMs));

  useEffect(() => {
    if (isExpanded && activeTab === "transcript" && activeCueRef.current) {
      activeCueRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [isExpanded, activeTab, activeCue?.segmentId]);

  const openTab = (tab: DockTab) => {
    setActiveTab(tab);
    setIsExpanded(true);
  };

  if (!isExpanded) {
    return (
      <aside
        aria-label="Lecture controls rail"
        className="z-30 flex h-full w-12 shrink-0 flex-col items-center justify-between border-l border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]/95 py-2.5 backdrop-blur-md"
      >
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className="flex size-8 cursor-pointer items-center justify-center rounded-xl border border-[var(--study-border)] text-[var(--study-text-soft)] transition hover:border-[color:var(--orange)] hover:text-[color:var(--orange)]"
            title="Expand controls & transcript"
          >
            <PanelRightOpen className="size-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            className="flex size-8 cursor-pointer items-center justify-center rounded-xl bg-[color:var(--orange)] text-[color:var(--ink)] shadow-xs transition hover:brightness-105"
            title={isPlaying ? "Pause lecture" : "Play lecture"}
          >
            {isBuffering ? (
              <Loader2 className="size-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="size-4" />
            ) : (
              <Play className="size-4" />
            )}
          </button>

          <div className="my-1 h-px w-6 bg-[var(--study-border)]" />

          <div className="flex max-h-[220px] flex-col items-center gap-1.5 overflow-y-auto px-0.5 py-0.5">
            {outline.map((item, idx) => {
              const isCurrent = idx === activeSectionIndex;
              const status =
                sectionStatuses[idx] ||
                (sections[idx]?.status === "ready" ? "ready" : "pending");
              return (
                <button
                  key={item.sectionIndex}
                  type="button"
                  onClick={() => onSelectSection(idx)}
                  title={`${idx + 1}. ${item.title}${status === "failed" ? " (Failed — open to retry)" : ""}`}
                  className={`relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[10px] font-bold transition ${
                    isCurrent
                      ? "bg-[color:var(--orange)]/20 text-[color:var(--orange)] ring-1 ring-[color:var(--orange)]"
                      : status === "ready"
                        ? "bg-[var(--study-surface-muted)] text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
                        : status === "failed"
                          ? "bg-rose-500/15 text-rose-500 ring-1 ring-rose-500/50"
                          : "bg-[var(--study-surface-muted)]/60 text-[var(--study-text-muted)]"
                  }`}
                >
                  {status === "compiling" ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : status === "failed" ? (
                    <AlertCircle className="size-3" />
                  ) : (
                    <span>{idx + 1}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => openTab("transcript")}
            className="flex size-8 cursor-pointer items-center justify-center rounded-xl border border-[var(--study-border)] text-[var(--study-text-soft)] transition hover:border-[color:var(--orange)] hover:text-[color:var(--orange)]"
            title="Open transcript"
          >
            <FileText className="size-4" />
          </button>

          <button
            type="button"
            onClick={onToggleLive}
            className={`flex size-8 cursor-pointer items-center justify-center rounded-xl border transition ${
              isLiveActive
                ? "border-emerald-500 bg-emerald-500/15 text-emerald-500"
                : "border-[var(--study-border)] text-[color:var(--orange)] hover:border-[color:var(--orange)]"
            }`}
            title="Interrupt by voice"
          >
            <Mic className="size-4" />
          </button>

          <button
            type="button"
            onClick={onToggleAsk}
            className={`flex size-8 cursor-pointer items-center justify-center rounded-xl border transition ${
              isAskOpen
                ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                : "border-[var(--study-border)] text-[var(--study-text-soft)] hover:border-[color:var(--orange)]"
            }`}
            title="Ask a question"
          >
            <MessageCircleQuestion className="size-4" />
          </button>

          <button
            type="button"
            onClick={onToggleOverview}
            className={`flex size-8 cursor-pointer items-center justify-center rounded-xl border transition ${
              isOverview
                ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                : "border-[var(--study-border)] text-[var(--study-text-soft)] hover:border-[color:var(--orange)]"
            }`}
            title="Map overview"
          >
            <MapIcon className="size-4" />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Lecture controls and transcript"
      className="z-30 flex h-full w-[280px] shrink-0 flex-col border-l border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]/98 backdrop-blur-xl"
    >
      {/* Header + Tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--study-border)] px-3 py-2.5">
        <div className="flex flex-1 items-center gap-1 rounded-xl bg-[var(--study-surface-muted)] p-0.5">
          <button
            type="button"
            onClick={() => setActiveTab("controls")}
            className={`flex-1 cursor-pointer rounded-lg px-2 py-1 text-[11px] font-bold transition ${
              activeTab === "controls"
                ? "bg-[var(--study-surface-solid)] text-[color:var(--orange)] shadow-xs"
                : "text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
            }`}
          >
            Controls
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("transcript")}
            className={`flex-1 cursor-pointer rounded-lg px-2 py-1 text-[11px] font-bold transition ${
              activeTab === "transcript"
                ? "bg-[var(--study-surface-solid)] text-[color:var(--orange)] shadow-xs"
                : "text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
            }`}
          >
            Transcript
          </button>
        </div>
        <button
          type="button"
          onClick={() => setIsExpanded(false)}
          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--study-border)] text-[var(--study-text-muted)] hover:bg-[var(--study-glass-hover)] hover:text-[var(--study-text)]"
          title="Collapse panel"
        >
          <PanelRightClose className="size-4" />
        </button>
      </div>

      {/* Persistent Transport & Progress Scrubber */}
      <div className="space-y-2 border-b border-[var(--study-border)] px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePlay}
            className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[color:var(--orange)] px-3 py-1.5 text-xs font-bold text-[color:var(--ink)]"
          >
            {isBuffering ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                <span>Buffering...</span>
              </>
            ) : isPlaying ? (
              <>
                <Pause className="size-3.5" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="size-3.5" />
                <span>Play</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onNextSpeed}
            className="cursor-pointer rounded-xl border border-[var(--study-border)] px-2.5 py-1.5 text-[11px] font-bold hover:bg-[var(--study-glass-hover)]"
            title="Playback speed"
          >
            {playbackSpeed}×
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="cursor-pointer rounded-xl border border-[var(--study-border)] p-1.5 hover:bg-[var(--study-glass-hover)]"
            title="Restart lecture"
          >
            <RotateCcw className="size-3.5" />
          </button>
        </div>

        <div className="space-y-1">
          <input
            type="range"
            min={0}
            max={safeDuration}
            value={clampedElapsed}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Beat playback position"
            className="h-1.5 w-full cursor-pointer accent-[#F97316]"
          />
          <div className="flex items-center justify-between text-[10px] font-medium tabular-nums text-[var(--study-text-muted)]">
            <span>{formatMs(clampedElapsed)}</span>
            <span>Beat {activeSectionIndex + 1}/{Math.max(1, outline.length)}</span>
            <span>{formatMs(safeDuration)}</span>
          </div>
        </div>
      </div>

      {/* Tab Body */}
      {activeTab === "controls" ? (
        <div className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
          {/* Quick Actions */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onToggleLive}
              className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-bold transition ${
                isLiveActive
                  ? "border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                  : "border-[var(--study-border)] hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              }`}
            >
              <Mic className="size-3.5 text-[color:var(--orange)]" />
              <span>{isLiveActive ? "Live" : "Interrupt"}</span>
            </button>

            <button
              type="button"
              onClick={onToggleAsk}
              className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-semibold transition ${
                isAskOpen
                  ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                  : "border-[var(--study-border)] hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              }`}
            >
              <MessageCircleQuestion className="size-3.5 text-[color:var(--orange)]" />
              <span>Ask</span>
            </button>

            <button
              type="button"
              onClick={onToggleOverview}
              className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-semibold transition ${
                isOverview
                  ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                  : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
              }`}
            >
              <MapIcon className="size-3.5" />
              <span>Map</span>
            </button>

            <button
              type="button"
              onClick={onTogglePdfSync}
              className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-semibold transition ${
                syncPdfPages
                  ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                  : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
              }`}
            >
              <BookOpen className="size-3.5" />
              <span>PDF Sync</span>
            </button>
          </div>

          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={onToggleHandsFree}
              className={`flex-1 cursor-pointer rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                handsFree
                  ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                  : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
              }`}
            >
              {handsFree ? "Continuous Mode" : "Socratic Check-ins"}
            </button>
            <button
              type="button"
              onClick={onChangeScope}
              className="flex cursor-pointer items-center gap-1 rounded-xl border border-[var(--study-border)] px-2.5 py-1.5 text-[11px] font-semibold hover:bg-[var(--study-glass-hover)]"
              title="Change lecture scope"
            >
              <SlidersHorizontal className="size-3" />
              <span>Scope</span>
            </button>
          </div>

          {/* Beat List with Explicit Status & Retry */}
          <div className="space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--study-text-muted)]">
              Lecture Beats
            </p>
            <div className="space-y-1">
              {outline.map((item, idx) => {
                const isCurrent = idx === activeSectionIndex;
                const status =
                  sectionStatuses[idx] ||
                  (sections[idx]?.status === "ready" ? "ready" : "pending");
                const errorMsg = sectionErrors[idx];
                return (
                  <div
                    key={item.sectionIndex}
                    className={`flex items-start gap-2 rounded-xl border p-2 transition ${
                      isCurrent
                        ? "border-[color:var(--orange)] bg-[color:var(--orange)]/10"
                        : "border-[var(--study-border)] bg-[var(--study-surface-muted)]/40 hover:bg-[var(--study-glass-hover)]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectSection(idx)}
                      className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-left"
                    >
                      <span
                        className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                          isCurrent
                            ? "bg-[color:var(--orange)] text-[color:var(--ink)]"
                            : status === "failed"
                              ? "bg-rose-500/20 text-rose-500"
                              : "bg-[var(--study-surface-solid)] text-[var(--study-text-soft)]"
                        }`}
                      >
                        {status === "compiling" ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : status === "failed" ? (
                          <AlertCircle className="size-3" />
                        ) : (
                          idx + 1
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-[11px] font-semibold leading-snug text-[var(--study-text)]">
                          <BiDiText text={item.title} />
                        </p>
                        <p className="mt-0.5 text-[10px] text-[var(--study-text-muted)]">
                          p. {item.pageAnchor} ·{" "}
                          {status === "ready"
                            ? "Ready"
                            : status === "compiling"
                              ? "Preparing..."
                              : status === "failed"
                                ? errorMsg || "Failed"
                                : "Queued"}
                        </p>
                      </div>
                    </button>
                    {status === "failed" && (
                      <button
                        type="button"
                        onClick={() => onRetrySection(idx)}
                        className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[color:var(--orange)] px-2 py-1 text-[10px] font-bold text-[color:var(--ink)]"
                        title="Retry compiling this beat"
                      >
                        <RefreshCw className="size-3" />
                        <span>Retry</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--study-border)] px-3 py-1.5">
            {outline.map((item, idx) => (
              <button
                key={item.sectionIndex}
                type="button"
                onClick={() => onSelectSection(idx)}
                className={`shrink-0 cursor-pointer rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  idx === activeSectionIndex
                    ? "bg-[color:var(--orange)] text-[color:var(--ink)]"
                    : "bg-[var(--study-surface-muted)] text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                }`}
              >
                B{idx + 1}
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto px-3 py-2.5">
            {cues.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--study-text-muted)]">
                Transcript will appear when this beat is ready.
              </p>
            ) : (
              cues.map((cue) => {
                const isActive = activeCue?.segmentId === cue.segmentId;
                return (
                  <button
                    key={cue.segmentId}
                    ref={isActive ? activeCueRef : null}
                    type="button"
                    onClick={() => onSeek(cue.startMs)}
                    className={`block w-full cursor-pointer rounded-xl border p-2.5 text-left transition ${
                      isActive
                        ? "border-[color:var(--orange)] bg-[color:var(--orange)]/10 ring-1 ring-[color:var(--orange)]/30"
                        : "border-[var(--study-border)] bg-[var(--study-surface-muted)]/40 hover:border-[var(--study-border-strong)]"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between text-[10px] font-semibold tabular-nums text-[var(--study-text-muted)]">
                      <span className={isActive ? "text-[color:var(--orange)]" : ""}>
                        {formatMs(cue.startMs)}
                      </span>
                      {isActive && (
                        <span className="rounded-full bg-[color:var(--orange)]/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[color:var(--orange)]">
                          Now
                        </span>
                      )}
                    </div>
                    <div className="text-xs leading-relaxed text-[var(--study-text)]">
                      <BiDiText text={cue.text} />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
