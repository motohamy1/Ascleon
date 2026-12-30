"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  GitFork,
  Map as MapIcon,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { BiDiText } from "@/components/ui/BiDiText";
import type { ProfessorRecapModel } from "@/lib/lecturer/professor/recap";
import {
  reduceCheckInInteraction,
  type CheckInInteractionState,
} from "./ProfessorQuestion";

export interface ProfessorReviewProps {
  recap: ProfessorRecapModel;
  sessionId: string | null;
  topicTitle: string;
  onReplayLesson: () => void;
  onExploreConceptMap: () => void;
  onChangeScope: () => void;
  onRevisitSection: (sectionIndex: number) => void;
  onJumpToSourcePage: (page: number) => void;
}

export function ProfessorReview({
  recap,
  sessionId,
  topicTitle,
  onReplayLesson,
  onExploreConceptMap,
  onChangeScope,
  onRevisitSection,
  onJumpToSourcePage,
}: ProfessorReviewProps) {
  const { recordQuizAttempt } = useStudyWorkspace();
  const [practiceState, setPracticeState] = useState<CheckInInteractionState>({
    cueKey: recap.transferQuestion ? `recap-${recap.transferQuestion.sourceSectionIndex}` : null,
    selectedIndex: null,
    outcome: "idle",
    attemptCount: 0,
    recordedAttempt: false,
  });

  const tq = recap?.transferQuestion;
  const distinctions = Array.isArray(recap?.distinctions) ? recap.distinctions : [];
  const topicNodes = Array.isArray(recap?.topicNodes) ? recap.topicNodes : [];
  const readySectionCount = Number.isFinite(recap?.readySectionCount) ? recap.readySectionCount : 0;
  const totalSectionCount = Number.isFinite(recap?.totalSectionCount) ? recap.totalSectionCount : topicNodes.length;
  const quarantinedCount = Number.isFinite(recap?.quarantinedCount) ? recap.quarantinedCount : 0;

  const handleSelectTransfer = (idx: number) => {
    if (!tq) return;
    const { next, shouldRecordAttempt } = reduceCheckInInteraction(practiceState, {
      type: "select",
      optionIndex: idx,
      correctIndex: tq.correctIndex,
      optionsLength: tq.options.length,
    });
    setPracticeState(next);
    if (shouldRecordAttempt) {
      void recordQuizAttempt({
        topicTitle: topicTitle || "Transfer Review",
        question: tq.prompt,
        selectedIndex: idx,
        isCorrect: idx === tq.correctIndex,
        source: "lecturer",
        lectureSessionId: sessionId || undefined,
      });
    }
  };

  return (
    <section
      data-professor-review="true"
      aria-label="Lecture recap and understanding review"
      className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto px-4 py-5 pb-24 sm:px-6"
    >
      <header className="mb-5 space-y-3 rounded-2xl border-2 border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-4 shadow-[var(--study-shadow)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {recap.sessionComplete ? (
              <CheckCircle2 className="size-5 shrink-0 text-emerald-500" />
            ) : (
              <AlertTriangle className="size-5 shrink-0 text-amber-500" />
            )}
            <h2 className="text-[18px] font-bold text-[var(--study-text)] sm:text-[20px]">
              {recap.sessionComplete
                ? "Lesson Recap"
                : "Partial session — some beats unavailable"}
            </h2>
          </div>
          <span className="rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-3 py-0.5 text-[14px] font-semibold text-[var(--study-text-soft)]">
            {readySectionCount}/{totalSectionCount} beats ready
          </span>
        </div>

        <p className="text-[16px] leading-relaxed text-[var(--study-text-soft)]">
          Built directly from the validated distinctions taught in this session.
        </p>

        {quarantinedCount > 0 && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-[14px] text-amber-900 dark:text-amber-200"
          >
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />
            <span>
              {quarantinedCount} conflicting or unverified claim
              {quarantinedCount === 1 ? "" : "s"} excluded from this recap.
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onReplayLesson}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[color:var(--orange)] px-3.5 py-2 text-[14px] font-bold text-[color:var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
          >
            <RotateCcw className="size-4" />
            <span>Replay Lesson</span>
          </button>
          <button
            type="button"
            onClick={onExploreConceptMap}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] px-3.5 py-2 text-[14px] font-semibold text-[var(--study-text)] hover:border-[color:var(--orange)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
          >
            <MapIcon className="size-4 text-[color:var(--orange)]" />
            <span>Explore Concept Map</span>
          </button>
          <button
            type="button"
            onClick={onChangeScope}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border)] px-3.5 py-2 text-[14px] font-semibold text-[var(--study-text-soft)] hover:border-[color:var(--orange)] hover:text-[var(--study-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
          >
            <SlidersHorizontal className="size-4" />
            <span>Change Scope</span>
          </button>
        </div>
      </header>

      <div className="space-y-5">
        {/* Key Taught Distinctions */}
        <div className="space-y-3">
          <h3 className="text-[16px] font-bold text-[var(--study-text)]">
            Key Distinctions Taught ({distinctions.length})
          </h3>

          {distinctions.length === 0 ? (
            <p className="rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-4 text-[16px] text-[var(--study-text-soft)]">
              No verified distinctions were recorded for this session yet.
            </p>
          ) : (
            <ul className="space-y-3">
              {distinctions.map((d) => (
                <li
                  key={d.id}
                  className="space-y-2 rounded-2xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-4 shadow-[var(--study-shadow)]"
                >
                  <p className="text-[16px] font-semibold leading-snug text-[var(--study-text)]">
                    <BiDiText text={d.label} />
                  </p>

                  {d.condition && (
                    <p className="text-[14px] font-semibold text-amber-700 dark:text-amber-300">
                      {d.condition}
                    </p>
                  )}

                  {d.qualifier && (
                    <p className="rounded-lg bg-[var(--study-surface-muted)] px-3 py-1.5 text-[14px] font-medium text-[var(--study-text-soft)]">
                      <BiDiText text={d.qualifier} />
                    </p>
                  )}

                  {d.alternatives && d.alternatives.length > 0 && (
                    <ul className="space-y-1.5 pt-1">
                      {d.alternatives.map((alt, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2 rounded-lg border border-[var(--study-border)] px-3 py-1.5 text-[14px] text-[var(--study-text)]"
                        >
                          <GitFork className="mt-0.5 size-4 shrink-0 text-[color:var(--orange)]" />
                          <span>
                            <strong>If <BiDiText text={alt.condition} />:</strong>{" "}
                            <BiDiText text={alt.outcome} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {d.evidenceQuote && (
                    <blockquote className="border-l-2 border-[color:var(--orange)]/60 pl-3 text-[14px] italic text-[var(--study-text-soft)]">
                      <BiDiText text={d.evidenceQuote} />
                    </blockquote>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onRevisitSection(d.sectionIndex)}
                      className="cursor-pointer rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-3 py-1 text-[14px] font-semibold text-[var(--study-text)] hover:border-[color:var(--orange)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
                    >
                      Revisit Beat {d.sectionIndex + 1}
                    </button>
                    {d.sourcePage !== null && (
                      <button
                        type="button"
                        onClick={() => onJumpToSourcePage(d.sourcePage!)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-3 py-1 text-[14px] font-semibold text-[var(--study-text-soft)] hover:border-[color:var(--orange)] hover:text-[var(--study-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
                      >
                        <BookOpen className="size-3.5 text-[color:var(--orange)]" />
                        <span>Source p. {d.sourcePage}</span>
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Optional Transfer Practice */}
        {tq && (
          <div className="space-y-3 rounded-2xl border-2 border-[color:var(--orange)]/65 bg-[var(--study-surface-solid)] p-4 shadow-[var(--study-shadow)]">
            <h3 className="text-[16px] font-bold text-[color:var(--orange)]">
              Transfer Practice
            </h3>
            <p className="text-[16px] font-semibold leading-snug text-[var(--study-text)]">
              <BiDiText text={tq.prompt} />
            </p>

            {practiceState.outcome === "idle" && (
              <div className="space-y-2">
                {tq.options.map((opt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelectTransfer(idx)}
                    className="w-full cursor-pointer rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] px-3.5 py-2.5 text-left text-[16px] font-medium text-[var(--study-text)] hover:border-[color:var(--orange)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
                  >
                    <BiDiText text={opt} />
                  </button>
                ))}
              </div>
            )}

            {(practiceState.outcome === "correct" || practiceState.outcome === "incorrect") && (
              <div
                role="status"
                className={`space-y-2 rounded-xl border px-3.5 py-2.5 text-[14px] leading-relaxed ${
                  practiceState.outcome === "correct"
                    ? "border-emerald-500/55 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200"
                    : "border-amber-500/55 bg-amber-500/12 text-amber-900 dark:text-amber-200"
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold">
                  {practiceState.outcome === "correct" ? (
                    <>
                      <CheckCircle2 className="size-4 text-emerald-500" />
                      <span>Applied correctly</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="size-4 text-rose-500" />
                      <span>Review needed</span>
                    </>
                  )}
                  {tq.sourcePage !== null && (
                    <span className="ml-auto text-[14px] font-semibold">
                      p. {tq.sourcePage}
                    </span>
                  )}
                </div>
                <p className="text-[14px]">
                  <BiDiText text={tq.rationale} />
                </p>
                {practiceState.outcome === "incorrect" && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setPracticeState(
                          reduceCheckInInteraction(practiceState, { type: "retry" }).next
                        )
                      }
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-3 py-1.5 text-[14px] font-semibold text-[var(--study-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>Retry</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRevisitSection(tq.sourceSectionIndex)}
                      className="cursor-pointer rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-3 py-1.5 text-[14px] font-semibold text-[var(--study-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
                    >
                      Review Beat {tq.sourceSectionIndex + 1}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Review Topics Navigation */}
        <div className="space-y-2.5">
          <h3 className="text-[16px] font-bold text-[var(--study-text)]">
            Review Topics
          </h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {topicNodes.map((node) => (
              <button
                key={node.sectionIndex}
                type="button"
                onClick={() => onRevisitSection(node.sectionIndex)}
                className="flex cursor-pointer flex-col items-start gap-1 rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-3 text-left transition hover:border-[color:var(--orange)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
              >
                <div className="flex w-full items-center justify-between gap-2 text-[14px] font-semibold text-[var(--study-text-muted)]">
                  <span>Beat {node.sectionIndex + 1} · p. {node.pageAnchor}</span>
                  <span>{node.status === "ready" ? `${node.distinctionCount} pts` : node.status}</span>
                </div>
                <span className="text-[16px] font-semibold leading-snug text-[var(--study-text)]">
                  <BiDiText text={node.title} />
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
