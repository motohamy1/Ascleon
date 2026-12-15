"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  BookmarkCheck,
  BookOpen,
  Compass,
  FolderOpen,
  Image as ImageIcon,
  LayoutGrid,
  Maximize,
  MessageSquarePlus,
  Mic,
  MicOff,
  Pause,
  PenTool,
  Play,
  RotateCcw,
  SlidersHorizontal,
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
  onReexplain: () => void;
  onSummarizeWhiteboard: () => void;
  onExplainFigure: () => void;
  onJumpToBeat: (beatIndex: number) => void;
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
  onReexplain,
  onSummarizeWhiteboard,
  onExplainFigure,
  onJumpToBeat,
  onToggleFollow,
  onFitView,
  onTogglePermission,
  onOpenTopics,
}: LecturerControlDockProps) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const activeBeat = outline[activeBeatIndex];

  useEffect(() => {
    if (!toolsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setToolsOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [toolsOpen]);

  return (
    <div
      ref={dockRef}
      className="pointer-events-auto absolute bottom-3 left-1/2 z-30 flex max-w-[calc(100%-6.5rem)] -translate-x-1/2 flex-col items-center gap-1.5 rounded-2xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]/92 px-2.5 py-1.5 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] backdrop-blur-xl"
    >
      {outline.length > 0 && (
        <div className="flex w-full max-w-full items-center justify-center gap-1.5 overflow-x-auto px-1">
          {outline.map((item, idx) => (
            <button
              key={item.sectionIndex}
              type="button"
              onClick={() => onJumpToBeat(idx)}
              title={`Jump to Beat ${idx + 1}: ${item.title} (p. ${item.pageAnchor})`}
              className={`h-1.5 shrink-0 cursor-pointer rounded-full transition-all ${
                idx === activeBeatIndex
                  ? "w-6 bg-[color:var(--orange)]"
                  : idx < activeBeatIndex
                    ? "w-2 bg-emerald-500/75 hover:bg-emerald-500"
                    : "w-2 bg-[var(--study-border-strong)] hover:bg-[color:var(--orange)]/60"
              }`}
            />
          ))}
          {activeBeat && (
            <span className="ml-1 max-w-[180px] truncate text-[10px] font-semibold text-[var(--study-text-muted)]">
              {activeBeatIndex + 1}/{outline.length} · {activeBeat.title}
            </span>
          )}
        </div>
      )}

      <div className="relative flex flex-nowrap items-center justify-center gap-1.5 text-[11px] font-semibold">
        <button
          type="button"
          onClick={onTogglePause}
          className="flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-3 py-1 font-bold text-[color:var(--ink)] hover:opacity-90"
        >
          {isPaused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
          <span>{isPaused ? "Resume" : "Pause"}</span>
        </button>

        <button
          type="button"
          onClick={onToggleMicMute}
          className={`flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 ${
            isMicMuted
              ? "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300"
              : "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
          }`}
          title={isMicMuted ? "Unmute microphone to speak/interrupt" : "Microphone live (tap to mute)"}
        >
          {isMicMuted ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
          <span className="hidden sm:inline">{isMicMuted ? "Mic Off" : "Mic Live"}</span>
        </button>

        <button
          type="button"
          onClick={onOpenTextQuestion}
          className="flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2.5 py-1 hover:bg-[var(--study-glass-hover)]"
          title="Ask Dr. Ascleon by text"
        >
          <MessageSquarePlus className="size-3.5 text-[color:var(--magenta)]" />
          <span>Ask</span>
        </button>

        <button
          type="button"
          onClick={() =>
            onSwitchStageMode(
              stageMode === "doctor_focus" ? "canvas_focus" : "doctor_focus"
            )
          }
          className="flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border-strong)] px-2.5 py-1 hover:bg-[var(--study-glass-hover)]"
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

        <button
          type="button"
          onClick={() => setToolsOpen((prev) => !prev)}
          className={`flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 transition-colors ${
            toolsOpen
              ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
              : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
          }`}
          title="Lecture & canvas tools"
          aria-expanded={toolsOpen}
        >
          <SlidersHorizontal className="size-3.5" />
          <span className="hidden sm:inline">Tools</span>
        </button>

        {toolsOpen && (
          <div className="absolute bottom-full right-0 mb-2 w-60 rounded-2xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]/96 p-2 text-[11px] font-semibold text-[var(--study-text)] shadow-[var(--study-shadow-lg)] backdrop-blur-xl">
            <div className="mb-1.5 grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  setToolsOpen(false);
                  onReexplain();
                }}
                className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border)] px-2 py-1.5 hover:bg-[var(--study-glass-hover)]"
              >
                <RotateCcw className="size-3.5 shrink-0 text-[color:var(--orange)]" />
                <span>Re-explain</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setToolsOpen(false);
                  onSummarizeWhiteboard();
                }}
                className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border)] px-2 py-1.5 hover:bg-[var(--study-glass-hover)]"
              >
                <PenTool className="size-3.5 shrink-0 text-[color:var(--orange)]" />
                <span>+ Board</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setToolsOpen(false);
                  onExplainFigure();
                }}
                className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border)] px-2 py-1.5 hover:bg-[var(--study-glass-hover)]"
              >
                <ImageIcon className="size-3.5 shrink-0 text-[color:var(--orange)]" />
                <span>Figure</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setToolsOpen(false);
                  onOpenUserNote();
                }}
                className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border)] px-2 py-1.5 hover:bg-[var(--study-glass-hover)]"
              >
                <StickyNote className="size-3.5 shrink-0 text-[color:var(--orange)]" />
                <span>Note</span>
              </button>
            </div>

            {stageMode === "canvas_focus" && (
              <div className="mb-1.5 grid grid-cols-2 gap-1 border-t border-[var(--study-border)] pt-1.5">
                <button
                  type="button"
                  onClick={onToggleFollow}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-2 py-1.5 ${
                    isFollowing
                      ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                      : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
                  }`}
                >
                  <Compass className="size-3.5 shrink-0" />
                  <span>Follow</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    onFitView();
                  }}
                  className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border)] px-2 py-1.5 hover:bg-[var(--study-glass-hover)]"
                >
                  <Maximize className="size-3.5 shrink-0" />
                  <span>Fit View</span>
                </button>
              </div>
            )}

            <div className="space-y-1 border-t border-[var(--study-border)] pt-1.5">
              <button
                type="button"
                onClick={() => onTogglePermission("syncPdfPages")}
                className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-2 py-1.5 ${
                  permissions.syncPdfPages
                    ? "border-emerald-500/60 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                    : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <BookOpen className="size-3.5 shrink-0" />
                  <span>Sync PDF</span>
                </span>
                <span className="text-[10px] font-bold">
                  {permissions.syncPdfPages ? "ON" : "OFF"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onTogglePermission("allowAiAnnotations")}
                className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-2 py-1.5 ${
                  permissions.allowAiAnnotations
                    ? "border-emerald-500/60 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                    : "border-[var(--study-border)] hover:bg-[var(--study-glass-hover)]"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <BookmarkCheck className="size-3.5 shrink-0" />
                  <span>AI Notes</span>
                </span>
                <span className="text-[10px] font-bold">
                  {permissions.allowAiAnnotations ? "ON" : "OFF"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setToolsOpen(false);
                  onOpenTopics();
                }}
                className="flex w-full cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border)] px-2 py-1.5 hover:bg-[var(--study-glass-hover)]"
              >
                <FolderOpen className="size-3.5 shrink-0 text-[color:var(--orange)]" />
                <span>Change Topic</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
