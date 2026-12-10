"use client";

import React, { useMemo, useState } from "react";
import { BookOpen, Play, Sparkles } from "lucide-react";
import { sanitizeTopicCandidates } from "@/lib/ai/rag/topic-resolution";
import { calculateDynamicCreditCost } from "@/lib/subscription-constants";
import type { LectureScope } from "@/types/lecturer";

interface TopicScopeGateProps {
  bookTitle: string;
  totalPages: number;
  currentPage: number;
  blueprint?: { topicMap?: { topics?: unknown }; chapterMap?: unknown } | null;
  isBootstrapping: boolean;
  onStart: (scope: LectureScope) => void;
}

export function TopicScopeGate({
  bookTitle,
  totalPages,
  currentPage,
  blueprint,
  isBootstrapping,
  onStart,
}: TopicScopeGateProps) {
  const candidates = useMemo(() => {
    const t = sanitizeTopicCandidates(blueprint?.topicMap?.topics, 25);
    const c = sanitizeTopicCandidates(blueprint?.chapterMap, 25);
    return [...t, ...c];
  }, [blueprint]);

  const detectedTopic = useMemo(() => {
    return candidates.find(
      (c) => currentPage >= c.startPage && currentPage <= c.endPage
    );
  }, [candidates, currentPage]);

  const [startPage, setStartPage] = useState<number>(() =>
    detectedTopic ? detectedTopic.startPage : Math.max(1, currentPage)
  );
  const [endPage, setEndPage] = useState<number>(() =>
    detectedTopic
      ? Math.min(totalPages, detectedTopic.endPage)
      : Math.min(totalPages, Math.max(1, currentPage) + 11)
  );

  const clampedSpan = Math.max(1, Math.min(25, endPage - startPage + 1));
  const effectiveEnd = Math.min(totalPages, startPage + clampedSpan - 1);
  const estimatedCredits = calculateDynamicCreditCost({
    feature: "lecturer_session",
    pageSpan: clampedSpan,
  }).total;

  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="w-full max-w-md rounded-3xl border-2 border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-6 text-[var(--study-text)] shadow-[var(--study-shadow-lg)]">
        <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[color:var(--orange)]">
          <Sparkles className="size-4" />
          <span>AI Lecturer Canvas</span>
        </div>

        <h2 className="mb-1 text-lg font-bold leading-snug">
          {detectedTopic?.title || bookTitle}
        </h2>
        <p className="mb-4 text-xs leading-relaxed text-[var(--study-text-soft)]">
          Compiles a scoped clinical lecture (beats, interactive whiteboard,
          recall checks) grounded in your source pages. Free plan includes 1
          unrestricted topic trial.
        </p>

        <div className="mb-4 space-y-3 rounded-2xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-semibold">
              <BookOpen className="size-3.5 text-[color:var(--orange)]" />
              <span>Scope (max 25 pages)</span>
            </span>
            <span className="rounded-full bg-[var(--study-surface-solid)] px-2 py-0.5 text-[11px] font-bold">
              {clampedSpan} page{clampedSpan === 1 ? "" : "s"} · ~{estimatedCredits} credits
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-bold uppercase text-[var(--study-text-muted)]">
                Start Page
              </span>
              <input
                type="number"
                min={1}
                max={totalPages}
                value={startPage}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(totalPages, Number(e.target.value) || 1));
                  setStartPage(val);
                  if (endPage < val) setEndPage(val);
                }}
                className="rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-[color:var(--orange)]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-bold uppercase text-[var(--study-text-muted)]">
                End Page
              </span>
              <input
                type="number"
                min={startPage}
                max={Math.min(totalPages, startPage + 24)}
                value={effectiveEnd}
                onChange={(e) => {
                  const val = Math.max(
                    startPage,
                    Math.min(totalPages, startPage + 24, Number(e.target.value) || startPage)
                  );
                  setEndPage(val);
                }}
                className="rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-[color:var(--orange)]"
              />
            </label>
          </div>
        </div>

        <button
          type="button"
          disabled={isBootstrapping}
          onClick={() =>
            onStart({
              type: detectedTopic ? "topic" : "range",
              topicTitle: detectedTopic?.title || `${bookTitle} (pp. ${startPage}-${effectiveEnd})`,
              startPage,
              endPage: effectiveEnd,
            })
          }
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[color:var(--orange)] px-4 py-3 text-sm font-bold text-[color:var(--ink)] shadow-[var(--study-shadow)] transition-transform hover:-translate-y-0.5 disabled:opacity-60"
        >
          <Play className="size-4 fill-current" />
          <span>{isBootstrapping ? "Preparing Beat 1..." : "Start AI Lecture"}</span>
        </button>
      </div>
    </div>
  );
}
