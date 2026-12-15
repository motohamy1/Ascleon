"use client";

import React from "react";
import { LayoutGrid, Maximize2, Mic, Sparkles, Volume2 } from "lucide-react";
import type { LiveVoiceStatus } from "@/hooks/useLiveVoice";
import { BiDiText } from "@/components/ui/BiDiText";
import type { LecturerStageMode } from "@/types/lecturer";

interface DoctorAvatar3DProps {
  mode: LecturerStageMode;
  status: LiveVoiceStatus;
  isPaused: boolean;
  isSpotlight?: boolean;
  errorMessage?: string | null;
  currentCaption: string;
  topicTitle: string;
  activePage?: number;
  canvasCount: number;
  activeToolStatus?: string | null;
  onSwitchStageMode: (mode: LecturerStageMode) => void;
  onReconnect?: () => void;
}

export function DoctorAvatar3D({
  mode,
  status,
  isPaused,
  isSpotlight = false,
  errorMessage = null,
  currentCaption,
  topicTitle,
  activePage,
  canvasCount,
  activeToolStatus,
  onSwitchStageMode,
  onReconnect,
}: DoctorAvatar3DProps) {
  const isDoctorFocus = mode === "doctor_focus";
  const statusLabel = isPaused
    ? "Paused"
    : status === "connecting" || status === "reconnecting"
      ? "Connecting Live..."
      : status === "speaking"
        ? "Speaking"
        : status === "listening"
          ? "Listening"
          : "Ready";

  return (
    <div
      className={
        isDoctorFocus
          ? "study-dotted-canvas absolute inset-0 z-20 flex flex-col items-center justify-between px-4 pb-20 pt-4 transition-all duration-300"
          : `pointer-events-auto absolute left-3 top-3 z-20 flex w-fit max-w-[260px] flex-col overflow-hidden rounded-2xl border bg-[var(--study-surface-solid)]/90 shadow-[var(--study-shadow)] backdrop-blur-xl transition-all duration-300 ${
              isSpotlight
                ? "border-[color:var(--orange)] ring-2 ring-[color:var(--orange)]/30"
                : "border-[var(--study-border-strong)]"
            }`
      }
      style={
        isDoctorFocus
          ? { backgroundColor: "var(--study-canvas-bg)", color: "var(--study-text)" }
          : undefined
      }
    >
      {/* Top Status Strip */}
      <div
        className={
          isDoctorFocus
            ? "flex w-full max-w-xl items-center justify-between gap-2"
            : "flex items-center justify-between gap-2 px-2.5 py-1.5"
        }
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`size-2 shrink-0 rounded-full ${
              isPaused
                ? "bg-amber-400"
                : status === "speaking"
                  ? "bg-emerald-500 animate-pulse"
                  : status === "connecting" || status === "reconnecting"
                    ? "bg-amber-400 animate-pulse"
                    : "bg-[color:var(--orange)]"
            }`}
          />
          <span className="truncate text-[11px] font-bold text-[var(--study-text)]">
            Dr. Ascleon
          </span>
          {isDoctorFocus ? (
            <span className="hidden rounded-full border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2 py-0.5 text-[10px] font-semibold text-[var(--study-text-muted)] sm:inline-block">
              {statusLabel}
            </span>
          ) : (
            <span className="shrink-0 text-[10px] font-medium text-[var(--study-text-muted)]">
              · {statusLabel}
            </span>
          )}
        </div>

        {isDoctorFocus ? (
          <div className="flex items-center gap-1.5">
            {typeof activePage === "number" && (
              <span className="rounded-full border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--study-text-soft)]">
                p. {activePage}
              </span>
            )}
            <button
              type="button"
              onClick={() => onSwitchStageMode("canvas_focus")}
              className="flex cursor-pointer items-center gap-1 rounded-full border border-[color:var(--orange)] bg-[color:var(--orange)]/15 px-2.5 py-1 text-[11px] font-bold text-[color:var(--orange)] hover:bg-[color:var(--orange)]/25"
            >
              <LayoutGrid className="size-3" />
              <span>{canvasCount > 0 ? `Open Canvas (${canvasCount})` : "Open Canvas"}</span>
            </button>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-1">
            {(status === "error" || errorMessage) && onReconnect && (
              <button
                type="button"
                onClick={onReconnect}
                className="cursor-pointer rounded-full bg-[color:var(--orange)] px-1.5 py-0.5 text-[10px] font-bold text-[color:var(--ink)]"
              >
                Reconnect
              </button>
            )}
            <button
              type="button"
              onClick={() => onSwitchStageMode("doctor_focus")}
              className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
              title="Expand 3D Doctor Stage"
            >
              <Maximize2 className="size-2.5" />
              <span>Stage</span>
            </button>
          </div>
        )}
      </div>

      {/* Topic Header in Center Focus */}
      {isDoctorFocus && (
        <div className="mt-1 text-center">
          <div className="inline-flex items-center gap-1 rounded-full border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[color:var(--orange)]">
            <Sparkles className="size-3" />
            <span>Attending Lecturer</span>
          </div>
          <h2 className="mt-1 line-clamp-1 max-w-md text-sm font-bold text-[var(--study-text)]">
            <BiDiText text={topicTitle} />
          </h2>
        </div>
      )}

      {isDoctorFocus && <div className="relative my-1 min-h-[220px] w-full max-w-[380px] flex-1" />}

      {/* Tool Status / Live Captions */}
      {isDoctorFocus ? (
        <div className="w-full max-w-lg space-y-2 text-center">
          {(status === "error" || errorMessage) && onReconnect && (
            <button
              type="button"
              onClick={onReconnect}
              className="mx-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[color:var(--orange)] px-3 py-1 text-[11px] font-bold text-[color:var(--ink)] shadow-xs"
            >
              <span>Reconnect Voice</span>
            </button>
          )}
          {activeToolStatus && (
            <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-[var(--study-active-border)] bg-[var(--study-active-bg)] px-3 py-1 text-[11px] font-semibold text-[var(--study-active-text)]">
              <Volume2 className="size-3 animate-pulse" />
              <span>{activeToolStatus}</span>
            </div>
          )}
          <div className="min-h-[54px] rounded-2xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]/95 px-4 py-2.5 text-xs font-medium leading-relaxed text-[var(--study-text)] shadow-[var(--study-shadow)]">
            {currentCaption ? (
              <div className="line-clamp-3">
                <BiDiText text={currentCaption} />
              </div>
            ) : (
              <span className="flex items-center justify-center gap-1.5 text-[var(--study-text-muted)]">
                <Mic className="size-3.5 text-[color:var(--orange)]" />
                <span>
                  {errorMessage
                    ? errorMessage
                    : status === "connecting"
                      ? "Dr. Ascleon is preparing the opening introduction..."
                      : "Listening — speak anytime to ask Dr. Ascleon a question"}
                </span>
              </span>
            )}
          </div>
        </div>
      ) : (
        (currentCaption || activeToolStatus) && (
          <div className="flex flex-col gap-0.5 border-t border-[var(--study-border)] px-2.5 py-1.5 text-[10px]">
            {activeToolStatus && (
              <span className="truncate font-semibold text-[color:var(--orange)]">
                {activeToolStatus}
              </span>
            )}
            {currentCaption && (
              <div className="line-clamp-2 leading-snug text-[var(--study-text)]">
                <BiDiText text={currentCaption} />
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
}
