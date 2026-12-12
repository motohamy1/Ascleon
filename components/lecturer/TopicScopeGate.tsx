"use client";

import React, { useMemo, useState } from "react";
import { BookmarkCheck, BookOpen, Languages, Play, Sparkles, Volume2 } from "lucide-react";
import { sanitizeTopicCandidates } from "@/lib/ai/rag/topic-resolution";
import { STUDY_LANGUAGES, type StudyLanguage } from "@/lib/language";
import { calculateDynamicCreditCost } from "@/lib/subscription-constants";
import { AVAILABLE_LIVE_VOICES, DEFAULT_LIVE_VOICE } from "@/lib/voice-config";
import type { LectureScope, LecturerPermissions } from "@/types/lecturer";

interface TopicScopeGateProps {
  bookTitle: string;
  totalPages: number;
  currentPage: number;
  language: StudyLanguage;
  voiceId?: string;
  blueprint?: { topicMap?: { topics?: unknown }; chapterMap?: unknown } | null;
  initialPermissions?: LecturerPermissions;
  isBootstrapping: boolean;
  onLanguageChange?: (lang: StudyLanguage) => void;
  onVoiceChange?: (voiceId: string) => void;
  onStart: (scope: LectureScope, permissions: LecturerPermissions) => void;
}

export function TopicScopeGate({
  bookTitle,
  totalPages,
  currentPage,
  language,
  voiceId = DEFAULT_LIVE_VOICE,
  blueprint,
  initialPermissions,
  isBootstrapping,
  onLanguageChange,
  onVoiceChange,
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

  const [selectedTopicTitle, setSelectedTopicTitle] = useState<string | undefined>(
    () => detectedTopic?.title
  );
  const [startPage, setStartPage] = useState<number>(() =>
    detectedTopic ? detectedTopic.startPage : Math.max(1, currentPage)
  );
  const [endPage, setEndPage] = useState<number>(() =>
    detectedTopic
      ? Math.min(totalPages, detectedTopic.endPage)
      : Math.min(totalPages, Math.max(1, currentPage) + 11)
  );
  const [permissions, setPermissions] = useState<LecturerPermissions>(
    () =>
      initialPermissions || {
        syncPdfPages: true,
        allowAiAnnotations: true,
      }
  );

  const clampedSpan = Math.max(1, Math.min(25, endPage - startPage + 1));
  const effectiveEnd = Math.min(totalPages, startPage + clampedSpan - 1);
  const estimatedCredits = calculateDynamicCreditCost({
    feature: "lecturer_session",
    pageSpan: clampedSpan,
  }).total;

  return (
    <div className="study-dotted-canvas flex h-full items-center justify-center overflow-y-auto p-5">
      <div className="w-full max-w-md rounded-3xl border-2 border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-5 text-[var(--study-text)] shadow-[var(--study-shadow-lg)]">
        <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[color:var(--orange)]">
          <Sparkles className="size-4" />
          <span>Dr. Ascleon · 3D Live Lecturer</span>
        </div>

        <h2 className="mb-1 text-base font-bold leading-snug">
          {selectedTopicTitle || detectedTopic?.title || bookTitle}
        </h2>
        <p className="mb-3.5 text-xs leading-relaxed text-[var(--study-text-soft)]">
          Starts immediately with Dr. Ascleon face-to-face in 3D, dynamically opening
          whiteboards, cards, charts, comics & quizzes grounded in your source pages.
        </p>

        {candidates.length > 0 && (
          <div className="mb-3.5">
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--study-text-muted)]">
              Detected Topics & Chapters
            </div>
            <div className="flex max-h-[96px] flex-wrap gap-1.5 overflow-y-auto pr-1">
              {candidates.slice(0, 16).map((c, idx) => {
                const isSelected =
                  selectedTopicTitle === c.title &&
                  startPage === c.startPage &&
                  endPage === Math.min(totalPages, c.endPage);
                return (
                  <button
                    key={`${c.title}-${idx}`}
                    type="button"
                    onClick={() => {
                      setSelectedTopicTitle(c.title);
                      setStartPage(c.startPage);
                      setEndPage(Math.min(totalPages, c.endPage));
                    }}
                    className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      isSelected
                        ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                        : "border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text-soft)] hover:border-[var(--study-border-strong)]"
                    }`}
                  >
                    {c.title} (p.{c.startPage}-{Math.min(totalPages, c.endPage)})
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Language & Voice Row */}
        <div className="mb-3 grid grid-cols-1 gap-2.5 rounded-2xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-3 text-xs sm:grid-cols-2">
          <div>
            <div className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--study-text-muted)]">
              <Languages className="size-3 text-[color:var(--orange)]" />
              <span>Language</span>
            </div>
            <div className="flex gap-1">
              {STUDY_LANGUAGES.map((lang) => (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => onLanguageChange?.(lang.id)}
                  className={`flex-1 cursor-pointer rounded-lg border px-1.5 py-1 text-[10.5px] font-bold transition-colors ${
                    language === lang.id
                      ? "border-[color:var(--orange)] bg-[color:var(--orange)] text-[color:var(--ink)]"
                      : "border-[var(--study-border)] bg-[var(--study-surface-solid)] text-[var(--study-text-soft)]"
                  }`}
                >
                  {lang.id === "mixed" ? "Mix" : lang.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--study-text-muted)]">
              <Volume2 className="size-3 text-[color:var(--orange)]" />
              <span>Voice</span>
            </div>
            <select
              value={voiceId}
              onChange={(e) => onVoiceChange?.(e.target.value)}
              className="w-full cursor-pointer rounded-lg border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2 py-1 text-[11px] font-semibold text-[var(--study-text)] outline-none focus:border-[color:var(--orange)]"
            >
              {AVAILABLE_LIVE_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · {v.tone}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Scope Page Range */}
        <div className="mb-3 space-y-2.5 rounded-2xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-3 text-xs">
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
                  setSelectedTopicTitle(undefined);
                  setStartPage(val);
                  if (endPage < val) setEndPage(val);
                }}
                className="rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2.5 py-1 text-xs font-semibold outline-none focus:border-[color:var(--orange)]"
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
                  setSelectedTopicTitle(undefined);
                  setEndPage(val);
                }}
                className="rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2.5 py-1 text-xs font-semibold outline-none focus:border-[color:var(--orange)]"
              />
            </label>
          </div>
        </div>

        {/* Source Study Permissions */}
        <div className="mb-4 space-y-2 rounded-2xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-3 text-xs">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--study-text-muted)]">
            Source Study Permissions
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--study-text-soft)]">
              Auto-flip Source PDF pages while explaining
            </span>
            <input
              type="checkbox"
              checked={permissions.syncPdfPages}
              onChange={(e) =>
                setPermissions((p) => ({ ...p, syncPdfPages: e.target.checked }))
              }
              className="size-4 accent-[color:var(--orange)]"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-[11px] font-medium text-[var(--study-text-soft)]">
              <BookmarkCheck className="size-3.5 text-[color:var(--orange)]" />
              <span>Allow Dr. Ascleon to add Notes on Source Study</span>
            </span>
            <input
              type="checkbox"
              checked={permissions.allowAiAnnotations}
              onChange={(e) =>
                setPermissions((p) => ({ ...p, allowAiAnnotations: e.target.checked }))
              }
              className="size-4 accent-[color:var(--orange)]"
            />
          </label>
        </div>

        <button
          type="button"
          disabled={isBootstrapping}
          onClick={() =>
            onStart(
              {
                type: selectedTopicTitle || detectedTopic ? "topic" : "range",
                topicTitle:
                  selectedTopicTitle ||
                  detectedTopic?.title ||
                  `${bookTitle} (pp. ${startPage}-${effectiveEnd})`,
                startPage,
                endPage: effectiveEnd,
              },
              permissions
            )
          }
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[color:var(--orange)] px-4 py-3 text-sm font-bold text-[color:var(--ink)] shadow-[var(--study-shadow)] transition-transform hover:-translate-y-0.5 disabled:opacity-60"
        >
          <Play className="size-4 fill-current" />
          <span>{isBootstrapping ? "Connecting Dr. Ascleon..." : "Start Live Lecture"}</span>
        </button>
      </div>
    </div>
  );
}
