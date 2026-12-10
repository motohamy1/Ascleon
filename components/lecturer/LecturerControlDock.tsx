"use client";

import React from "react";
import {
  BookmarkCheck,
  BookOpen,
  Compass,
  Maximize,
  MessageSquarePlus,
  Mic,
  Pause,
  Play,
  PhoneOff,
} from "lucide-react";
import type { LectureOutlineItem, LecturerPermissions } from "@/types/lecturer";

interface LecturerControlDockProps {
  isPlaying: boolean;
  isDetourLive: boolean;
  isFollowing: boolean;
  permissions: LecturerPermissions;
  outline: LectureOutlineItem[];
  activeSectionIndex: number;
  onTogglePlay: () => void;
  onStartDetour: () => void;
  onEndDetour: () => void;
  onOpenTextDetour: () => void;
  onToggleFollow: () => void;
  onFitView: () => void;
  onTogglePermission: (key: keyof LecturerPermissions) => void;
  onSelectSection: (idx: number) => void;
}

export function LecturerControlDock({
  isPlaying,
  isDetourLive,
  isFollowing,
  permissions,
  outline,
  activeSectionIndex,
  onTogglePlay,
  onStartDetour,
  onEndDetour,
  onOpenTextDetour,
  onToggleFollow,
  onFitView,
  onTogglePermission,
  onSelectSection,
}: LecturerControlDockProps) {
  return (
    <div className="pointer-events-auto absolute bottom-3 left-1/2 z-30 flex max-w-[95%] -translate-x-1/2 flex-col items-center gap-1.5 rounded-2xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]/95 px-3 py-2 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] backdrop-blur-xl">
      {outline.length > 0 && (
        <div className="flex max-w-full items-center gap-1 overflow-x-auto pb-0.5">
          {outline.map((item, idx) => (
            <button
              key={item.sectionIndex}
              type="button"
              onClick={() => onSelectSection(idx)}
              title={`Beat ${idx + 1}: ${item.title}`}
              className={`h-2 cursor-pointer rounded-full transition-all ${
                idx === activeSectionIndex
                  ? "w-6 bg-[color:var(--orange)]"
                  : "w-2 bg-[var(--study-border-strong)] hover:bg-[color:var(--orange)]/60"
              }`}
            />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-semibold">
        <button
          type="button"
          onClick={onTogglePlay}
          className="flex cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-3 py-1 font-bold text-[color:var(--ink)] hover:opacity-90"
        >
          {isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          <span>{isPlaying ? "Pause" : "Play"}</span>
        </button>

        {isDetourLive ? (
          <button
            type="button"
            onClick={onEndDetour}
            className="flex cursor-pointer items-center gap-1 rounded-full bg-rose-500 px-3 py-1 font-bold text-white hover:bg-rose-600"
          >
            <PhoneOff className="size-3.5" />
            <span>Resume Lecture</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onStartDetour}
            className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border-strong)] px-2.5 py-1 hover:bg-[var(--study-glass-hover)]"
            title="Interrupt lecture by voice"
          >
            <Mic className="size-3.5 text-[color:var(--magenta)]" />
            <span>Ask Voice</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenTextDetour}
          className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2.5 py-1 hover:bg-[var(--study-glass-hover)]"
          title="Ask typed question"
        >
          <MessageSquarePlus className="size-3.5" />
          <span>Ask Text</span>
        </button>

        <button
          type="button"
          onClick={onToggleFollow}
          className={`flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 ${
            isFollowing
              ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
              : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
          }`}
        >
          <Compass className="size-3.5" />
          <span>Follow</span>
        </button>

        <button
          type="button"
          onClick={onFitView}
          className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-1 hover:bg-[var(--study-glass-hover)]"
          title="Fit canvas"
        >
          <Maximize className="size-3.5" />
        </button>

        <button
          type="button"
          onClick={() => onTogglePermission("syncPdfPages")}
          className={`flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 ${
            permissions.syncPdfPages
              ? "border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
              : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
          }`}
          title="Allow AI Lecturer to flip Left Panel PDF pages"
        >
          <BookOpen className="size-3.5" />
          <span>Sync PDF</span>
        </button>

        <button
          type="button"
          onClick={() => onTogglePermission("allowAiAnnotations")}
          className={`flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 ${
            permissions.allowAiAnnotations
              ? "border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
              : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
          }`}
          title="Allow AI Lecturer to pin high-yield notes onto the source study"
        >
          <BookmarkCheck className="size-3.5" />
          <span>AI Notes</span>
        </button>
      </div>
    </div>
  );
}
