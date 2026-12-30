"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookmarkCheck,
  BookOpen,
  Languages,
  Loader2,
  Play,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";
import type { ArabicDialect, StudyLanguage } from "@/lib/language";
import {
  ARABIC_DIALECT_OPTIONS,
  DEFAULT_ARABIC_DIALECT,
  STUDY_LANGUAGES,
} from "@/lib/language";
import {
  buildLecturerTopicCandidates,
  MAX_LECTURER_PAGE_SPAN,
  pickBestTopicForPage,
} from "@/lib/lecturer/scope";
import { calculateDynamicCreditCost } from "@/lib/subscription-constants";
import { DEFAULT_LECTURER_VOICE, LECTURER_VOICES } from "@/lib/voice-config";
import type { LectureScope, LecturerPermissions } from "@/types/lecturer";

interface TopicScopeGateProps {
  bookTitle: string;
  totalPages: number;
  currentPage: number;
  language: StudyLanguage;
  arabicDialect?: ArabicDialect;
  voiceId?: string;
  blueprint?: { topicMap?: { topics?: unknown }; chapterMap?: unknown } | null;
  segments?: Array<{ pageNumber: number; headings?: string[] }>;
  initialStudyScope?: {
    type: "page" | "range" | "topic";
    startPage: number;
    endPage: number;
    topicTitle?: string;
  };
  initialPermissions?: LecturerPermissions;
  isBootstrapping: boolean;
  onLanguageChange?: (lang: StudyLanguage) => void;
  onArabicDialectChange?: (dialect: ArabicDialect) => void;
  onVoiceChange?: (voiceId: string) => void;
  onStart: (scope: LectureScope, permissions: LecturerPermissions) => void;
}

export function TopicScopeGate({
  bookTitle,
  totalPages,
  currentPage,
  language,
  arabicDialect = DEFAULT_ARABIC_DIALECT,
  voiceId = DEFAULT_LECTURER_VOICE,
  blueprint,
  segments,
  initialStudyScope,
  initialPermissions,
  isBootstrapping,
  onLanguageChange,
  onArabicDialectChange,
  onVoiceChange,
  onStart,
}: TopicScopeGateProps) {
  const safeTotalPages = Math.max(1, totalPages || 1);
  const safeCurrentPage = Math.max(1, Math.min(safeTotalPages, currentPage || 1));

  const candidates = useMemo(
    () =>
      buildLecturerTopicCandidates({
        blueprint,
        segments,
        totalPages: safeTotalPages,
        maxSpan: MAX_LECTURER_PAGE_SPAN,
      }),
    [blueprint, segments, safeTotalPages]
  );

  const detectedTopic = useMemo(
    () => pickBestTopicForPage(candidates, safeCurrentPage),
    [candidates, safeCurrentPage]
  );

  const resolvedVoiceId = useMemo(
    () =>
      LECTURER_VOICES.some((v) => v.id === voiceId)
        ? voiceId
        : DEFAULT_LECTURER_VOICE,
    [voiceId]
  );

  const defaultScope = useMemo<{
    scopeMode: "topic" | "range";
    selectedTopicTitle: string | undefined;
    startPage: number;
    endPage: number;
    startInput: string;
    endInput: string;
    spanWarning: string | null;
  }>(() => {
    if (
      initialStudyScope &&
      (initialStudyScope.type === "topic" ||
        initialStudyScope.type === "range" ||
        initialStudyScope.type === "page")
    ) {
      const s = Math.max(1, Math.min(safeTotalPages, initialStudyScope.startPage || safeCurrentPage));
      const maxE = Math.min(safeTotalPages, s + MAX_LECTURER_PAGE_SPAN - 1);
      const e =
        initialStudyScope.type === "page"
          ? s
          : Math.max(s, Math.min(maxE, initialStudyScope.endPage || s));
      return {
        scopeMode:
          initialStudyScope.type === "topic" && initialStudyScope.topicTitle
            ? "topic"
            : "range",
        selectedTopicTitle:
          initialStudyScope.type === "topic" ? initialStudyScope.topicTitle : undefined,
        startPage: s,
        endPage: e,
        startInput: String(s),
        endInput: String(e),
        spanWarning: null,
      };
    }

    if (detectedTopic) {
      const s = Math.max(1, Math.min(safeTotalPages, detectedTopic.startPage));
      if (safeCurrentPage - s > 2) {
        const rangeEnd = Math.max(
          safeCurrentPage,
          Math.min(safeTotalPages, detectedTopic.endPage, safeCurrentPage + 9)
        );
        return {
          scopeMode: "range",
          selectedTopicTitle: undefined,
          startPage: safeCurrentPage,
          endPage: rangeEnd,
          startInput: String(safeCurrentPage),
          endInput: String(rangeEnd),
          spanWarning: null,
        };
      }
      const e = Math.max(
        s,
        Math.min(safeTotalPages, detectedTopic.endPage, s + MAX_LECTURER_PAGE_SPAN - 1)
      );
      return {
        scopeMode: "topic",
        selectedTopicTitle: detectedTopic.title,
        startPage: s,
        endPage: e,
        startInput: String(s),
        endInput: String(e),
        spanWarning: null,
      };
    }

    if (safeTotalPages <= 30) {
      return {
        scopeMode: "range",
        selectedTopicTitle: undefined,
        startPage: 1,
        endPage: safeTotalPages,
        startInput: "1",
        endInput: String(safeTotalPages),
        spanWarning: null,
      };
    }

    const fallbackEnd = Math.min(safeTotalPages, safeCurrentPage + 11);
    return {
      scopeMode: "range",
      selectedTopicTitle: undefined,
      startPage: safeCurrentPage,
      endPage: fallbackEnd,
      startInput: String(safeCurrentPage),
      endInput: String(fallbackEnd),
      spanWarning: null,
    };
  }, [initialStudyScope, detectedTopic, safeTotalPages, safeCurrentPage]);

  const [customScope, setCustomScope] = useState<typeof defaultScope | null>(null);
  const effectiveScope = customScope ?? defaultScope;
  const {
    scopeMode,
    selectedTopicTitle,
    startPage,
    endPage,
    startInput,
    endInput,
    spanWarning,
  } = effectiveScope;

  const [permissions, setPermissions] = useState<LecturerPermissions>(
    () =>
      initialPermissions || {
        syncPdfPages: true,
        allowAiAnnotations: true,
      }
  );

  const previewKey = `${resolvedVoiceId}:${language}:${arabicDialect}`;
  const [previewState, setPreviewState] = useState<{
    key: string;
    loading: boolean;
    playing: boolean;
  }>({ key: "", loading: false, playing: false });
  const isPreviewLoading = previewState.key === previewKey && previewState.loading;
  const isPreviewPlaying = previewState.key === previewKey && previewState.playing;
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const pausePreviewAudioOnly = useCallback(() => {
    if (previewAudioRef.current) {
      try {
        previewAudioRef.current.pause();
        previewAudioRef.current.src = "";
      } catch {
      }
      previewAudioRef.current = null;
    }
  }, []);

  const stopVoicePreview = useCallback(() => {
    pausePreviewAudioOnly();
    setPreviewState({ key: "", loading: false, playing: false });
  }, [pausePreviewAudioOnly]);

  useEffect(() => {
    pausePreviewAudioOnly();
    return () => {
      pausePreviewAudioOnly();
    };
  }, [resolvedVoiceId, language, arabicDialect, pausePreviewAudioOnly]);

  const commitDraftBounds = useCallback(
    (rawStart: string, rawEnd: string): { start: number; end: number } => {
      const parsedStart = parseInt(rawStart.trim(), 10);
      const s = Number.isFinite(parsedStart)
        ? Math.max(1, Math.min(safeTotalPages, parsedStart))
        : startPage;
      const parsedEnd = parseInt(rawEnd.trim(), 10);
      const rawE = Number.isFinite(parsedEnd)
        ? Math.max(s, Math.min(safeTotalPages, parsedEnd))
        : Math.max(s, endPage);
      const maxAllowedEnd = Math.min(safeTotalPages, s + MAX_LECTURER_PAGE_SPAN - 1);
      const e = Math.min(rawE, maxAllowedEnd);

      const warning =
        rawE > maxAllowedEnd
          ? `Single lecture sessions cover up to ${MAX_LECTURER_PAGE_SPAN} pages (clamped to p.${e}).`
          : null;

      setCustomScope({
        scopeMode: "range",
        selectedTopicTitle: undefined,
        startPage: s,
        endPage: e,
        startInput: String(s),
        endInput: String(e),
        spanWarning: warning,
      });
      return { start: s, end: e };
    },
    [endPage, safeTotalPages, startPage]
  );

  const applyPresetRange = useCallback(
    (s: number, e: number) => {
      const validS = Math.max(1, Math.min(safeTotalPages, s));
      const maxE = Math.min(safeTotalPages, validS + MAX_LECTURER_PAGE_SPAN - 1);
      const validE = Math.max(validS, Math.min(maxE, e));
      setCustomScope({
        scopeMode: "range",
        selectedTopicTitle: undefined,
        startPage: validS,
        endPage: validE,
        startInput: String(validS),
        endInput: String(validE),
        spanWarning: null,
      });
    },
    [safeTotalPages]
  );

  const handleToggleVoicePreview = useCallback(async () => {
    if (isPreviewPlaying) {
      stopVoicePreview();
      return;
    }
    const activeKey = previewKey;
    setPreviewState({ key: activeKey, loading: true, playing: false });
    try {
      const res = await fetch("/api/whiteboard/voices/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voiceId: resolvedVoiceId, language, arabicDialect }),
      });
      if (!res.ok) {
        setPreviewState({ key: "", loading: false, playing: false });
        return;
      }
      const data = await res.json();
      if (!data?.audioUrl) {
        setPreviewState({ key: "", loading: false, playing: false });
        return;
      }
      const audio = new Audio(data.audioUrl);
      previewAudioRef.current = audio;
      audio.onended = () => {
        setPreviewState({ key: "", loading: false, playing: false });
      };
      audio.onerror = () => {
        setPreviewState({ key: "", loading: false, playing: false });
      };
      await audio.play();
      setPreviewState({ key: activeKey, loading: false, playing: true });
    } catch {
      setPreviewState({ key: "", loading: false, playing: false });
    }
  }, [isPreviewPlaying, language, arabicDialect, previewKey, resolvedVoiceId, stopVoicePreview]);

  const draftStartNum = parseInt(startInput, 10);
  const draftEndNum = parseInt(endInput, 10);
  const previewStart = Number.isFinite(draftStartNum)
    ? Math.max(1, Math.min(safeTotalPages, draftStartNum))
    : startPage;
  const previewEnd = Number.isFinite(draftEndNum)
    ? Math.max(
        previewStart,
        Math.min(safeTotalPages, previewStart + MAX_LECTURER_PAGE_SPAN - 1, draftEndNum)
      )
    : Math.max(previewStart, endPage);

  const clampedSpan = Math.max(1, Math.min(MAX_LECTURER_PAGE_SPAN, previewEnd - previewStart + 1));
  const estimatedCredits = calculateDynamicCreditCost({
    feature: "lecturer_session",
    pageSpan: clampedSpan,
  }).total;

  const selectedVoiceMeta =
    LECTURER_VOICES.find((v) => v.id === resolvedVoiceId) || LECTURER_VOICES[0];

  return (
    <div className="study-dotted-canvas flex h-full items-center justify-center overflow-y-auto p-5">
      <div className="w-full max-w-md rounded-3xl border-2 border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-5 text-[var(--study-text)] shadow-[var(--study-shadow-lg)]">
        <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[color:var(--orange)]">
          <Sparkles className="size-4" />
          <span>Dr. Ascleon · 3D Live Lecturer</span>
        </div>

        <h2 className="mb-1 text-base font-bold leading-snug">
          {scopeMode === "topic" && selectedTopicTitle
            ? selectedTopicTitle
            : `${bookTitle} (pp. ${previewStart}-${previewEnd})`}
        </h2>
        <p className="mb-3.5 text-xs leading-relaxed text-[var(--study-text-soft)]">
          Senior attending clinical mentoring with live whiteboards, figure inspection,
          high-yield exam pearls & interactive recall checks.
        </p>

        {candidates.length > 0 && (
          <div className="mb-3.5">
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--study-text-muted)]">
              Detected Topics & Chapters
            </div>
            <div className="flex max-h-[96px] flex-wrap gap-1.5 overflow-y-auto pr-1">
              {candidates.slice(0, 18).map((c, idx) => {
                const clampedEnd = Math.min(
                  safeTotalPages,
                  c.endPage,
                  c.startPage + MAX_LECTURER_PAGE_SPAN - 1
                );
                const isSelected =
                  scopeMode === "topic" &&
                  selectedTopicTitle === c.title &&
                  startPage === c.startPage &&
                  endPage === clampedEnd;
                return (
                  <button
                    key={`${c.title}-${idx}`}
                    type="button"
                    onClick={() => {
                      setCustomScope({
                        scopeMode: "topic",
                        selectedTopicTitle: c.title,
                        startPage: c.startPage,
                        endPage: clampedEnd,
                        startInput: String(c.startPage),
                        endInput: String(clampedEnd),
                        spanWarning: null,
                      });
                    }}
                    className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      isSelected
                        ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                        : "border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text-soft)] hover:border-[var(--study-border-strong)]"
                    }`}
                  >
                    {c.title} (p.{c.startPage}-{clampedEnd})
                  </button>
                );
              })}
            </div>
          </div>
        )}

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
            {(language === "ar" || language === "mixed") && (
              <div className="mt-1.5 flex gap-1" role="group" aria-label="Arabic dialect">
                {ARABIC_DIALECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onArabicDialectChange?.(opt.id)}
                    title={opt.sublabel}
                    className={`flex-1 cursor-pointer rounded-lg border px-1.5 py-1 text-[10px] font-bold transition-colors ${
                      arabicDialect === opt.id
                        ? "border-[color:var(--orange)] bg-[color:var(--orange)]/15 text-[color:var(--orange)]"
                        : "border-[var(--study-border)] bg-[var(--study-surface-solid)] text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-1 text-[10px] font-bold uppercase text-[var(--study-text-muted)]">
              <span className="flex items-center gap-1">
                <Volume2 className="size-3 text-[color:var(--orange)]" />
                <span>Professor Voice</span>
              </span>
              <button
                type="button"
                onClick={() => void handleToggleVoicePreview()}
                disabled={isPreviewLoading}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-1.5 py-0.5 text-[9.5px] font-bold text-[color:var(--orange)] hover:border-[color:var(--orange)] disabled:opacity-60"
                title="Listen to voice sample"
              >
                {isPreviewLoading ? (
                  <Loader2 className="size-2.5 animate-spin" />
                ) : isPreviewPlaying ? (
                  <Square className="size-2.5 fill-current" />
                ) : (
                  <Play className="size-2.5 fill-current" />
                )}
                <span>{isPreviewPlaying ? "Stop" : "Preview"}</span>
              </button>
            </div>
            <select
              value={resolvedVoiceId}
              onChange={(e) => onVoiceChange?.(e.target.value)}
              className="w-full cursor-pointer rounded-lg border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2 py-1 text-[11px] font-semibold text-[var(--study-text)] outline-none focus:border-[color:var(--orange)]"
            >
              {LECTURER_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · {v.tone}
                </option>
              ))}
            </select>
            {selectedVoiceMeta && (
              <div className="mt-1 truncate text-[10px] text-[var(--study-text-muted)]">
                {selectedVoiceMeta.description}
              </div>
            )}
          </div>
        </div>

        <div className="mb-3 space-y-2.5 rounded-2xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-semibold">
              <BookOpen className="size-3.5 text-[color:var(--orange)]" />
              <span>Scope (max {MAX_LECTURER_PAGE_SPAN} pages · book {safeTotalPages}p)</span>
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
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={startInput}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!/^\d*$/.test(val)) return;
                  setCustomScope((prev) => ({
                    ...(prev ?? defaultScope),
                    scopeMode: "range",
                    selectedTopicTitle: undefined,
                    startInput: val,
                    spanWarning: null,
                  }));
                }}
                onBlur={() => {
                  commitDraftBounds(startInput, endInput);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitDraftBounds(startInput, endInput);
                  }
                }}
                className="rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2.5 py-1 text-xs font-semibold outline-none focus:border-[color:var(--orange)]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-bold uppercase text-[var(--study-text-muted)]">
                End Page
              </span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={endInput}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!/^\d*$/.test(val)) return;
                  setCustomScope((prev) => ({
                    ...(prev ?? defaultScope),
                    scopeMode: "range",
                    selectedTopicTitle: undefined,
                    endInput: val,
                    spanWarning: null,
                  }));
                }}
                onBlur={() => {
                  commitDraftBounds(startInput, endInput);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitDraftBounds(startInput, endInput);
                  }
                }}
                className="rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2.5 py-1 text-xs font-semibold outline-none focus:border-[color:var(--orange)]"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() =>
                applyPresetRange(
                  safeCurrentPage,
                  Math.min(safeTotalPages, safeCurrentPage + 9)
                )
              }
              className="cursor-pointer rounded-full border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2 py-0.5 text-[10px] font-semibold hover:border-[color:var(--orange)]"
            >
              From p.{safeCurrentPage}
            </button>
            <button
              type="button"
              onClick={() => applyPresetRange(previewStart, previewStart + 9)}
              className="cursor-pointer rounded-full border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2 py-0.5 text-[10px] font-semibold hover:border-[color:var(--orange)]"
            >
              +10p
            </button>
            <button
              type="button"
              onClick={() => applyPresetRange(previewStart, previewStart + 19)}
              className="cursor-pointer rounded-full border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2 py-0.5 text-[10px] font-semibold hover:border-[color:var(--orange)]"
            >
              +20p
            </button>
            {safeTotalPages <= MAX_LECTURER_PAGE_SPAN && (
              <button
                type="button"
                onClick={() => applyPresetRange(1, safeTotalPages)}
                className="cursor-pointer rounded-full border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2 py-0.5 text-[10px] font-semibold hover:border-[color:var(--orange)]"
              >
                All Pages (1–{safeTotalPages})
              </button>
            )}
          </div>

          {spanWarning && (
            <p className="text-[10.5px] font-medium text-amber-600 dark:text-amber-300">
              {spanWarning}
            </p>
          )}
        </div>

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
          onClick={() => {
            stopVoicePreview();
            const committed = commitDraftBounds(startInput, endInput);
            const useTopic = scopeMode === "topic" && Boolean(selectedTopicTitle);
            onStart(
              {
                type: useTopic ? "topic" : "range",
                topicTitle: useTopic
                  ? selectedTopicTitle
                  : `${bookTitle} (pp. ${committed.start}-${committed.end})`,
                startPage: committed.start,
                endPage: committed.end,
              },
              permissions
            );
          }}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[color:var(--orange)] px-4 py-3 text-sm font-bold text-[color:var(--ink)] shadow-[var(--study-shadow)] transition-transform hover:-translate-y-0.5 disabled:opacity-60"
        >
          <Play className="size-4 fill-current" />
          <span>{isBootstrapping ? "Connecting Dr. Ascleon..." : "Start Live Lecture"}</span>
        </button>
      </div>
    </div>
  );
}
