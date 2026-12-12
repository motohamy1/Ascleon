"use client";

import React from "react";
import {
  BookmarkCheck,
  BookOpen,
  Compass,
  FolderOpen,
  LayoutGrid,
  Maximize,
  MessageSquarePlus,
  Mic,
  MicOff,
  Pause,
  Play,
  StickyNote,
  User,
} from "lucide-react";
import type {
  LectureOutlineItem,
  LecturerPermissions,
  LecturerStageMode,
} from "@/types/lecturer";

interface LecturerControlDockProps {
  isPaused: boolean;
  isMicMuted: boolean;
  stageMode: LecturerStageMode;
  canvasCount: number;
  isFollowing: boolean;
  permissions: LecturerPermissions;
  outline: LectureOutlineItem[];
  activeBeatIndex: number;
  onTogglePause: () => void;
  onToggleMicMute: () => void;
  onSwitchStageMode: (mode: LecturerStageMode) => void;
  onOpenTextQuestion: () => void;
  onOpenUserNote: () => void;
  onToggleFollow: () => void;
  onFitView: () => void;
  onTogglePermission: (key: keyof LecturerPermissions) => void;
  onOpenTopics: () => void;
}

export function LecturerControlDock({
  isPaused,
  isMicMuted,
  stageMode,
  canvasCount,
  isFollowing,
  permissions,
  outline,
  activeBeatIndex,
  onTogglePause,
  onToggleMicMute,
  onSwitchStageMode,
  onOpenTextQuestion,
  onOpenUserNote,
  onToggleFollow,
  onFitView,
  onTogglePermission,
  onOpenTopics,
}: LecturerControlDockProps) {
  return (
    <div className="pointer-events-auto absolute bottom-3 left-1/2 z-30 flex max-w-[96%] -translate-x-1/2 flex-col items-center gap-1.5 rounded-2xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]/95 px-3 py-2 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] backdrop-blur-xl">
      {outline.length > 0 && (
        <div className="flex max-w-full items-center gap-1 overflow-x-auto pb-0.5">
          {outline.map((item, idx) => (
            <span
              key={item.sectionIndex}
              title={`Beat ${idx + 1}: ${item.title}`}
              className={`h-1.5 rounded-full transition-all ${
                idx === activeBeatIndex
                  ? "w-6 bg-[color:var(--orange)]"
                  : idx < activeBeatIndex
                    ? "w-2 bg-emerald-500/75"
                    : "w-2 bg-[var(--study-border-strong)]"
              }`}
            />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-semibold">
        <button
          type="button"
          onClick={onTogglePause}
          className="flex cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-3 py-1 font-bold text-[color:var(--ink)] hover:opacity-90"
        >
          {isPaused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
          <span>{isPaused ? "Resume" : "Pause"}</span>
        </button>

        <button
          type="button"
          onClick={onToggleMicMute}
          className={`flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 ${
            isMicMuted
              ? "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300"
              : "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
          }`}
          title={isMicMuted ? "Unmute microphone to interrupt/ask" : "Microphone live (tap to mute)"}
        >
          {isMicMuted ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
          <span>{isMicMuted ? "Mic Off" : "Mic Live"}</span>
        </button>

        <button
          type="button"
          onClick={onOpenTextQuestion}
          className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2.5 py-1 hover:bg-[var(--study-glass-hover)]"
          title="Ask Dr. Ascleon by text"
        >
          <MessageSquarePlus className="size-3.5 text-[color:var(--magenta)]" />
          <span>Ask</span>
        </button>

        <button
          type="button"
          onClick={onOpenUserNote}
          className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2.5 py-1 hover:bg-[var(--study-glass-hover)]"
          title="Pin your own note on current source page & canvas"
        >
          <StickyNote className="size-3.5 text-[color:var(--orange)]" />
          <span>Note</span>
        </button>

        <button
          type="button"
          onClick={() =>
            onSwitchStageMode(
              stageMode === "doctor_focus" ? "canvas_focus" : "doctor_focus"
            )
          }
          className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border-strong)] px-2.5 py-1 hover:bg-[var(--study-glass-hover)]"
          title={
            stageMode === "doctor_focus"
              ? "Switch to interactive Canvas"
              : "Focus 3D Dr. Ascleon Center Stage"
          }
        >
          {stageMode === "doctor_focus" ? (
            <>
              <LayoutGrid className="size-3.5 text-[color:var(--orange)]" />
              <span>Canvas ({canvasCount})</span>
            </>
          ) : (
            <>
              <User className="size-3.5 text-[color:var(--orange)]" />
              <span>3D Doctor</span>
            </>
          )}
        </button>

        {stageMode === "canvas_focus" && (
          <>
            <button
              type="button"
              onClick={onToggleFollow}
              className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1 ${
                isFollowing
                  ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                  : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
              }`}
              title="Auto-center newly projected items"
            >
              <Compass className="size-3.5" />
            </button>

            <button
              type="button"
              onClick={onFitView}
              className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-1 hover:bg-[var(--study-glass-hover)]"
              title="Fit all canvas items"
            >
              <Maximize className="size-3.5" />
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => onTogglePermission("syncPdfPages")}
          className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1 ${
            permissions.syncPdfPages
              ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
          }`}
          title="Allow Dr. Ascleon to flip Left Panel PDF pages"
        >
          <BookOpen className="size-3.5" />
          <span className="hidden sm:inline">Sync PDF</span>
        </button>

        <button
          type="button"
          onClick={() => onTogglePermission("allowAiAnnotations")}
          className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1 ${
            permissions.allowAiAnnotations
              ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
          }`}
          title="Allow Dr. Ascleon to add notes directly onto Source Study"
        >
          <BookmarkCheck className="size-3.5" />
          <span className="hidden sm:inline">AI Notes</span>
        </button>

        <button
          type="button"
          onClick={onOpenTopics}
          className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-1 hover:bg-[var(--study-glass-hover)]"
          title="Change Topic / Scope"
        >
          <FolderOpen className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
