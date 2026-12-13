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
    <div role="group" aria-label="Lecture controls" className="@container relative z-30 shrink-0 border-t border-[var(--study-border)] bg-[var(--study-surface-solid)] p-1 text-[var(--study-text)]">
      {outline.length > 0 && (
        <progress className="block h-1 w-full accent-[var(--orange)]" aria-label="Lecture progress"
          max={outline.length} value={activeBeatIndex + 1} title={outline[activeBeatIndex]?.title} />
      )}
      <div className="flex items-center justify-center-safe gap-1 overflow-x-auto whitespace-nowrap py-1 text-xs font-semibold [&>button]:min-h-9 [&>button]:min-w-9 [&>button]:shrink-0 [&>button]:justify-center @max-[740px]:[&_span]:sr-only">
        <button
          type="button"
          title={isPaused ? "Resume" : "Pause"}
          onClick={onTogglePause}
          className="flex cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-3 py-1 font-bold text-[color:var(--ink)] hover:opacity-90"
        >
          {isPaused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
          <span>{isPaused ? "Resume" : "Pause"}</span>
        </button>

        <button
          type="button"
          aria-label={isMicMuted ? "Unmute microphone" : "Mute microphone"}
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
              aria-label="Follow active card"
              aria-pressed={isFollowing}
              className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1 ${
                isFollowing
                  ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                  : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
              }`}
              title={isFollowing ? "Stop following" : "Follow active card"}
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
          aria-pressed={permissions.syncPdfPages}
          onClick={() => onTogglePermission("syncPdfPages")}
          className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1 ${
            permissions.syncPdfPages
              ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
          }`}
          title="Allow Dr. Ascleon to flip Left Panel PDF pages"
        >
          <BookOpen className="size-3.5" />
          <span>Sync PDF</span>
        </button>

        <button
          type="button"
          aria-pressed={permissions.allowAiAnnotations}
          onClick={() => onTogglePermission("allowAiAnnotations")}
          className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1 ${
            permissions.allowAiAnnotations
              ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
          }`}
          title="Allow Dr. Ascleon to add notes directly onto Source Study"
        >
          <BookmarkCheck className="size-3.5" />
          <span>AI Notes</span>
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
