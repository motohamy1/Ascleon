"use client";

import React from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import type { PrepChecklistState, PrepStepStatus } from "@/hooks/lecturer/usePreloadQueue";
import { getProfessorVoicePersona } from "@/lib/lecturer/professor-voices";
import { BiDiText } from "@/components/ui/BiDiText";
import type { LectureOutlineItem, LectureScope } from "@/types/lecturer";

interface BackstagePrepLobbyProps {
  scope: LectureScope | null;
  voiceId?: string;
  checklist: PrepChecklistState;
  outline: LectureOutlineItem[];
  errorMessage: string | null;
  onCancel: () => void;
  onRetry: () => void;
}

const STEP_LABELS: Array<{ key: keyof PrepChecklistState; label: string }> = [
  { key: "scope_locked", label: "Locking source pages & clinical boundaries" },
  { key: "outline_ready", label: "Drafting clinical storyboard & camera cues" },
  { key: "beat0_ready", label: "Synthesizing Beat 1 voice & interactive whiteboard" },
  { key: "beat1_ready", label: "Preloading Beat 2 buffer for zero-lag playback" },
];

function StepIndicator({ status }: { status: PrepStepStatus }) {
  if (status === "done") {
    return <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />;
  }
  if (status === "active") {
    return <Loader2 className="size-4 shrink-0 animate-spin text-[color:var(--orange)]" />;
  }
  return <span className="size-4 shrink-0 rounded-full border border-[var(--study-border-strong)]" />;
}

export function BackstagePrepLobby({
  scope,
  voiceId,
  checklist,
  outline,
  errorMessage,
  onCancel,
  onRetry,
}: BackstagePrepLobbyProps) {
  const persona = getProfessorVoicePersona(voiceId);

  return (
    <div className="flex h-full w-full items-center justify-center overflow-y-auto bg-[var(--study-canvas-bg)] p-6 text-[var(--study-text)]">
      <div className="w-full max-w-lg rounded-3xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-6 shadow-[var(--study-shadow-lg)]">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-10 items-center justify-center rounded-2xl bg-[color:var(--orange)]/15 text-[color:var(--orange)]">
              <Sparkles className="size-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--orange)]">
                Backstage Preparation
              </p>
              <h2 className="text-base font-bold leading-tight">
                {persona.name} is preparing your lecture
              </h2>
            </div>
          </div>
          {scope && (
            <span className="rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-3 py-1 text-[11px] font-semibold">
              pp. {scope.startPage}–{scope.endPage}
            </span>
          )}
        </div>

        {scope?.topicTitle && (
          <div className="mb-4 rounded-2xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-3.5 py-2.5 text-xs font-semibold">
            <BiDiText text={scope.topicTitle} />
          </div>
        )}

        {errorMessage ? (
          <div className="mb-4 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-600 dark:text-rose-300">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <p className="leading-relaxed">{errorMessage}</p>
            </div>
          </div>
        ) : (
          <div className="mb-4 space-y-2.5">
            {STEP_LABELS.map((step) => {
              const status = checklist[step.key];
              return (
                <div
                  key={step.key}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-xs transition-colors ${
                    status === "active"
                      ? "border-[color:var(--orange)]/60 bg-[color:var(--orange)]/10 font-semibold"
                      : status === "done"
                        ? "border-emerald-500/30 bg-emerald-500/5 text-[var(--study-text)]"
                        : "border-[var(--study-border)] text-[var(--study-text-muted)]"
                  }`}
                >
                  <StepIndicator status={status} />
                  <span>{step.label}</span>
                </div>
              );
            })}
          </div>
        )}

        {outline.length > 0 && (
          <div className="mb-5">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[var(--study-text-muted)]">
              Storyboard ({outline.length} Beats)
            </p>
            <div className="flex flex-wrap gap-1.5">
              {outline.map((item) => (
                <span
                  key={item.sectionIndex}
                  className="rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-2.5 py-1 text-[11px] font-medium"
                >
                  {item.sectionIndex + 1}. {item.title}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border)] px-3.5 py-2 text-xs font-semibold hover:bg-[var(--study-glass-hover)]"
          >
            <ArrowLeft className="size-3.5" />
            <span>Change Scope</span>
          </button>

          {errorMessage && (
            <button
              type="button"
              onClick={onRetry}
              className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-[color:var(--orange)] px-4 py-2 text-xs font-bold text-[color:var(--ink)]"
            >
              <RotateCcw className="size-3.5" />
              <span>Retry Preparation</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
