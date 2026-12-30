"use client";

import React, { useEffect, useMemo, useRef } from "react";
import {
  ArrowDown,
  ArrowRight,
  GitFork,
  History,
  Maximize2,
  Scale,
  Target,
} from "lucide-react";
import { BiDiText } from "@/components/ui/BiDiText";
import type {
  ComposedProfessorBoard,
  ProfessorBoardMark,
} from "@/lib/lecturer/professor/compose";
import type { SectionQuizResolution } from "@/lib/lecturer/professor/project";
import type { QuizAnswerPayload } from "@/lib/lecturer/spatial-stage";
import {
  INITIAL_SECTION_QUIZ_RESOLUTION,
  ProfessorSectionQuiz,
} from "./ProfessorSectionQuiz";

export interface ProfessorBoardProps {
  composed: ComposedProfessorBoard;
  isPlaying: boolean;
  isPaused: boolean;
  reducedMotion?: boolean;
  fallbackHighlightMarkId?: string | null;
  quizActionable?: boolean;
  sectionQuizResolution?: SectionQuizResolution;
  sourcePage?: number | null;
  sectionTitle?: string;
  onUpdateSectionQuiz?: (next: SectionQuizResolution) => void;
  onRecordQuizAttempt?: (args: {
    topicTitle: string;
    question: string;
    selectedIndex: number;
    isCorrect: boolean;
  }) => void;
  onAnswerSectionQuiz?: (payload: QuizAnswerPayload) => void;
  onContinueAfterQuiz?: () => void;
  onShowQuizClue?: (markId: string | null, page: number | null) => void;
  onOpenExpandedWhiteboard?: () => void;
  onSelectPriorSection?: (sectionIndex: number) => void;
  onActiveMarkBoundsChange?: (
    bounds: Record<string, { x: number; y: number; width: number; height: number }>
  ) => void;
}

function toneBorder(tone: ProfessorBoardMark["tone"], isActive: boolean): string {
  if (isActive) {
    return "border-[color:var(--orange)] ring-2 ring-[color:var(--orange)]/35 bg-[var(--study-surface-solid)]";
  }
  switch (tone) {
    case "pathology":
      return "border-rose-500/55 bg-[var(--study-surface-solid)]";
    case "pearl":
      return "border-amber-500/60 bg-[var(--study-surface-solid)]";
    case "normal":
      return "border-sky-500/50 bg-[var(--study-surface-solid)]";
    default:
      return "border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]";
  }
}

export function ProfessorBoard({
  composed,
  isPlaying,
  isPaused,
  reducedMotion = false,
  fallbackHighlightMarkId = null,
  quizActionable = false,
  sectionQuizResolution,
  sourcePage = null,
  sectionTitle,
  onUpdateSectionQuiz,
  onRecordQuizAttempt,
  onAnswerSectionQuiz,
  onContinueAfterQuiz,
  onShowQuizClue,
  onOpenExpandedWhiteboard,
  onSelectPriorSection,
  onActiveMarkBoundsChange,
}: ProfessorBoardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const highlightedMarkId = fallbackHighlightMarkId || composed.activeMarkId;

  const visibleSet = useMemo(
    () => new Set(composed.visibleMarkIds),
    [composed.visibleMarkIds]
  );
  const visibleMarks = useMemo(
    () => composed.marks.filter((m) => visibleSet.has(m.id)),
    [composed.marks, visibleSet]
  );

  useEffect(() => {
    if (!onActiveMarkBoundsChange || !containerRef.current) return;
    const host = containerRef.current;
    const measure = () => {
      const hostRect = host.getBoundingClientRect();
      const map: Record<string, { x: number; y: number; width: number; height: number }> = {};
      host.querySelectorAll("[data-professor-mark-id]").forEach((el) => {
        const id = el.getAttribute("data-professor-mark-id");
        if (!id) return;
        const r = el.getBoundingClientRect();
        map[id] = {
          x: r.left - hostRect.left,
          y: r.top - hostRect.top,
          width: r.width,
          height: r.height,
        };
      });
      onActiveMarkBoundsChange(map);
    };
    const raf = window.requestAnimationFrame(measure);
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [visibleMarks, onActiveMarkBoundsChange]);

  const animClass = reducedMotion ? "" : "transition-all duration-300";

  const renderMarkBadge = (isActive: boolean, label?: string) => (
    <div className="mb-1.5 flex items-center gap-1.5 text-[14px] font-bold text-[var(--study-text-soft)]">
      {isActive && (
        <span
          className="inline-flex items-center gap-1 rounded-full bg-[color:var(--orange)]/15 px-2 py-0.5 text-[14px] font-bold text-[color:var(--orange)]"
          aria-label="Active teaching focus"
        >
          <Target className="size-3.5 shrink-0" />
          <span>Active</span>
        </span>
      )}
      {label && (
        <span className="text-[14px] font-semibold">
          <BiDiText text={label} />
        </span>
      )}
    </div>
  );

  const renderDecisionFork = () => {
    const splitMark = visibleMarks.find((m) => m.role === "condition_split");
    const branches = visibleMarks.filter((m) => m.role === "branch");

    return (
      <div className="flex flex-col items-center gap-3">
        {splitMark && (
          <div
            data-professor-mark-id={splitMark.id}
            data-professor-op-id={`sec-${composed.sectionIndex}-op-${splitMark.opIndex}`}
            className={`w-full max-w-xl rounded-2xl border-2 px-4 py-3 text-center shadow-[var(--study-shadow)] ${toneBorder(
              splitMark.tone,
              highlightedMarkId === splitMark.id
            )} ${fallbackHighlightMarkId === splitMark.id ? "outline-2 outline-offset-2 outline-[color:var(--orange)]" : ""} ${animClass}`}
          >
            <div className="mb-1 inline-flex items-center gap-1.5 text-[14px] font-bold uppercase tracking-wide text-[color:var(--orange)]">
              <GitFork className="size-4" />
              <span>Decision Condition</span>
            </div>
            <p className="text-[16px] font-bold leading-snug text-[var(--study-text)]">
              <BiDiText text={splitMark.label} />
            </p>
            {splitMark.detail && (
              <p className="mt-1 text-[14px] font-medium text-[var(--study-text-soft)]">
                <BiDiText text={splitMark.detail} />
              </p>
            )}
          </div>
        )}

        {branches.length > 0 && (
          <>
            <svg
              aria-hidden="true"
              viewBox="0 0 400 32"
              className="hidden h-8 w-full max-w-xl overflow-visible sm:block"
              preserveAspectRatio="none"
            >
              <path
                data-professor-trace-path="fork-left"
                d="M 200 0 C 200 18, 100 14, 100 32"
                fill="none"
                stroke="var(--study-border-strong)"
                strokeWidth="2.5"
              />
              <path
                data-professor-trace-path="fork-right"
                d="M 200 0 C 200 18, 300 14, 300 32"
                fill="none"
                stroke="var(--study-border-strong)"
                strokeWidth="2.5"
              />
            </svg>

            <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
              {branches.map((br) => {
                const isActive = highlightedMarkId === br.id;
                return (
                  <div
                    key={br.id}
                    data-professor-mark-id={br.id}
                    data-professor-op-id={`sec-${composed.sectionIndex}-op-${br.opIndex}`}
                    className={`rounded-2xl border-2 p-4 shadow-[var(--study-shadow)] ${toneBorder(
                      br.tone,
                      isActive
                    )} ${fallbackHighlightMarkId === br.id ? "outline-2 outline-offset-2 outline-[color:var(--orange)]" : ""} ${animClass}`}
                  >
                    {renderMarkBadge(isActive, br.condition ? `If ${br.condition}` : undefined)}
                    <p className="text-[16px] font-bold leading-snug text-[var(--study-text)]">
                      <BiDiText text={br.label} />
                    </p>
                    {br.qualifier && (
                      <p className="mt-1.5 text-[14px] font-medium text-[var(--study-text-soft)]">
                        <BiDiText text={br.qualifier} />
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    );
  };

  const renderDiscriminationTable = () => {
    const pairs: Array<{ a?: ProfessorBoardMark; b?: ProfessorBoardMark }> = [];
    for (const m of visibleMarks) {
      if (m.role === "clue_a") {
        pairs.push({ a: m });
      } else if (m.role === "clue_b") {
        const open = pairs.find((p) => p.a && !p.b);
        if (open) open.b = m;
        else pairs.push({ b: m });
      }
    }

    return (
      <div className="space-y-3">
        <div className="hidden grid-cols-2 gap-3 sm:grid">
          <div className="flex items-center gap-1.5 rounded-xl bg-[var(--study-surface-muted)] px-3 py-2 text-[14px] font-bold text-[var(--study-text)]">
            <Scale className="size-4 shrink-0 text-[color:var(--orange)]" />
            <BiDiText text={composed.leftHeading || "Option A"} />
          </div>
          <div className="flex items-center gap-1.5 rounded-xl bg-[var(--study-surface-muted)] px-3 py-2 text-[14px] font-bold text-[var(--study-text)]">
            <Scale className="size-4 shrink-0 text-[color:var(--orange)]" />
            <BiDiText text={composed.rightHeading || "Option B"} />
          </div>
        </div>

        <div className="space-y-2.5">
          {pairs.map((row, idx) => (
            <div key={idx} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {row.a && (
                <div
                  data-professor-mark-id={row.a.id}
                  data-professor-op-id={`sec-${composed.sectionIndex}-op-${row.a.opIndex}`}
                  className={`rounded-2xl border-2 p-3.5 shadow-[var(--study-shadow)] ${toneBorder(
                    row.a.tone,
                    highlightedMarkId === row.a.id
                  )} ${fallbackHighlightMarkId === row.a.id ? "outline-2 outline-offset-2 outline-[color:var(--orange)]" : ""} ${animClass}`}
                >
                  <div className="mb-1 text-[14px] font-bold text-[var(--study-text-muted)] sm:hidden">
                    <BiDiText text={composed.leftHeading || "Option A"} />
                  </div>
                  {renderMarkBadge(highlightedMarkId === row.a.id)}
                  <p className="text-[16px] font-semibold leading-snug text-[var(--study-text)]">
                    <BiDiText text={row.a.label} />
                  </p>
                  {row.a.detail && (
                    <p className="mt-1 text-[14px] text-[var(--study-text-soft)]">
                      <BiDiText text={row.a.detail} />
                    </p>
                  )}
                </div>
              )}
              {row.b && (
                <div
                  data-professor-mark-id={row.b.id}
                  data-professor-op-id={`sec-${composed.sectionIndex}-op-${row.b.opIndex}`}
                  className={`rounded-2xl border-2 p-3.5 shadow-[var(--study-shadow)] ${toneBorder(
                    row.b.tone,
                    highlightedMarkId === row.b.id
                  )} ${fallbackHighlightMarkId === row.b.id ? "outline-2 outline-offset-2 outline-[color:var(--orange)]" : ""} ${animClass}`}
                >
                  <div className="mb-1 text-[14px] font-bold text-[var(--study-text-muted)] sm:hidden">
                    <BiDiText text={composed.rightHeading || "Option B"} />
                  </div>
                  {renderMarkBadge(highlightedMarkId === row.b.id)}
                  <p className="text-[16px] font-semibold leading-snug text-[var(--study-text)]">
                    <BiDiText text={row.b.label} />
                  </p>
                  {row.b.detail && (
                    <p className="mt-1 text-[14px] text-[var(--study-text-soft)]">
                      <BiDiText text={row.b.detail} />
                    </p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderAnnotatedFigure = () => {
    const imgUrl = composed.exhibit?.imageUrl;
    return (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {imgUrl && (
          <div className="relative overflow-hidden rounded-2xl border border-[var(--study-border-strong)] bg-[#FCFBF8]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imgUrl}
              alt={composed.exhibit?.title || composed.questionHeader}
              className="h-full max-h-[300px] w-full object-contain"
            />
          </div>
        )}
        <div className={`space-y-2.5 ${imgUrl ? "" : "md:col-span-2"}`}>
          {visibleMarks.map((m, idx) => {
            const isActive = highlightedMarkId === m.id;
            return (
              <div
                key={m.id}
                data-professor-mark-id={m.id}
                data-professor-op-id={`sec-${composed.sectionIndex}-op-${m.opIndex}`}
                className={`rounded-2xl border-2 p-3.5 shadow-[var(--study-shadow)] ${toneBorder(
                  m.tone,
                  isActive
                )} ${fallbackHighlightMarkId === m.id ? "outline-2 outline-offset-2 outline-[color:var(--orange)]" : ""} ${animClass}`}
              >
                {renderMarkBadge(isActive, `Finding ${idx + 1}`)}
                <p className="text-[16px] font-semibold leading-snug text-[var(--study-text)]">
                  <BiDiText text={m.label} />
                </p>
                {m.detail && (
                  <p className="mt-1 text-[14px] text-[var(--study-text-soft)]">
                    <BiDiText text={m.detail} />
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderMagnitudeChart = () => {
    const maxVal = Math.max(
      1,
      ...visibleMarks.map((m) => Math.abs(m.numericValue || 0))
    );
    return (
      <div className="space-y-3 rounded-2xl border-2 border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-4 shadow-[var(--study-shadow)]">
        {composed.chartUnit && (
          <p className="text-[14px] font-bold text-[var(--study-text-muted)]">
            Unit: {composed.chartUnit}
          </p>
        )}
        <div className="space-y-2.5">
          {visibleMarks.map((m) => {
            const val = m.numericValue ?? 0;
            const pct = Math.max(6, Math.round((Math.abs(val) / maxVal) * 100));
            const isActive = highlightedMarkId === m.id;
            return (
              <div
                key={m.id}
                data-professor-mark-id={m.id}
                data-professor-op-id={`sec-${composed.sectionIndex}-op-${m.opIndex}`}
                className={`space-y-1 rounded-xl p-2 ${
                  isActive ? "ring-2 ring-[color:var(--orange)]/40" : ""
                } ${fallbackHighlightMarkId === m.id ? "outline-2 outline-offset-2 outline-[color:var(--orange)]" : ""}`}
              >
                <div className="flex items-center justify-between gap-2 text-[16px] font-semibold text-[var(--study-text)]">
                  <BiDiText text={m.label} />
                  <span className="shrink-0 font-mono text-[14px] font-bold">
                    {val} {m.unit || composed.chartUnit || ""}
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-[var(--study-surface-muted)]">
                  <div
                    className={`h-full rounded-full ${
                      m.tone === "pathology"
                        ? "bg-rose-500"
                        : m.tone === "normal"
                          ? "bg-sky-500"
                          : "bg-[color:var(--orange)]"
                    } ${animClass}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderSequenceOrMechanism = () => (
    <div className="flex flex-col gap-2">
      {visibleMarks.map((m, idx) => {
        const isActive = highlightedMarkId === m.id;
        return (
          <React.Fragment key={m.id}>
            <div
              data-professor-mark-id={m.id}
              data-professor-op-id={`sec-${composed.sectionIndex}-op-${m.opIndex}`}
              className={`rounded-2xl border-2 p-4 shadow-[var(--study-shadow)] ${toneBorder(
                m.tone,
                isActive
              )} ${fallbackHighlightMarkId === m.id ? "outline-2 outline-offset-2 outline-[color:var(--orange)]" : ""} ${animClass}`}
            >
              {renderMarkBadge(isActive, m.condition)}
              <p className="text-[16px] font-semibold leading-snug text-[var(--study-text)]">
                <BiDiText text={m.label} />
              </p>
              {m.detail && (
                <p className="mt-1 text-[14px] leading-relaxed text-[var(--study-text-soft)]">
                  <BiDiText text={m.detail} />
                </p>
              )}
            </div>
            {idx < visibleMarks.length - 1 && (
              <div
                aria-hidden="true"
                data-professor-trace-path={`step-${idx}`}
                className="flex justify-center text-[var(--study-text-muted)]"
              >
                {composed.relationKind === "chronology" ? (
                  <ArrowRight className="size-4 rotate-90 sm:rotate-0" />
                ) : (
                  <ArrowDown className="size-4" />
                )}
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );

  return (
    <section
      ref={containerRef}
      data-professor-board="true"
      data-relation-kind={composed.relationKind}
      data-playback-state={isPaused ? "paused" : isPlaying ? "playing" : "idle"}
      className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4 sm:px-6"
    >
      <div className="sr-only" aria-live="polite">
        {composed.accessibilitySummary}
      </div>

      {/* Single Question Header + Optional Prior Distinction Link + Expand Action */}
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <h2 className="text-[18px] font-bold leading-snug text-[var(--study-text)] sm:text-[20px]">
            <BiDiText text={composed.questionHeader} />
          </h2>
          {composed.priorAnchor && onSelectPriorSection && (
            <button
              type="button"
              onClick={() => onSelectPriorSection(composed.priorAnchor!.sectionIndex)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-3 py-1 text-[14px] font-medium text-[var(--study-text-soft)] hover:border-[color:var(--orange)] hover:text-[var(--study-text)]"
            >
              <History className="size-3.5 shrink-0 text-[color:var(--orange)]" />
              <span className="truncate">
                Prior: <BiDiText text={composed.priorAnchor.title} />
              </span>
            </button>
          )}
        </div>

        {onOpenExpandedWhiteboard && (
          <button
            type="button"
            onClick={onOpenExpandedWhiteboard}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-3 py-1.5 text-[14px] font-semibold text-[var(--study-text)] shadow-xs hover:border-[color:var(--orange)]"
          >
            <Maximize2 className="size-3.5 text-[color:var(--orange)]" />
            <span>Expand Board &amp; Ink</span>
          </button>
        )}
      </header>

      <div className="flex-1 pb-24">
        {composed.relationKind === "decision_fork"
          ? renderDecisionFork()
          : composed.relationKind === "discrimination_table"
            ? renderDiscriminationTable()
            : composed.relationKind === "annotated_figure"
              ? renderAnnotatedFigure()
              : composed.relationKind === "magnitude_chart"
                ? renderMagnitudeChart()
                : renderSequenceOrMechanism()}
        {composed.quizSpec && onUpdateSectionQuiz && (
          <ProfessorSectionQuiz
            sectionIndex={composed.sectionIndex}
            sectionTitle={sectionTitle || composed.questionHeader}
            quiz={composed.quizSpec}
            actionable={quizActionable}
            resolution={sectionQuizResolution ?? INITIAL_SECTION_QUIZ_RESOLUTION}
            sourcePage={sourcePage}
            activeMarkId={composed.activeMarkId}
            onUpdateResolution={onUpdateSectionQuiz}
            onRecordQuizAttempt={onRecordQuizAttempt}
            onAnswerSectionQuiz={onAnswerSectionQuiz}
            onContinue={onContinueAfterQuiz}
            onShowClue={onShowQuizClue}
          />
        )}
      </div>
    </section>
  );
}
