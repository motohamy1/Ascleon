"use client";

import React from "react";
import {
  CheckCircle2,
  CornerUpLeft,
  HelpCircle,
  Lock,
  RotateCcw,
  SkipForward,
  Target,
  XCircle,
} from "lucide-react";
import { BiDiText } from "@/components/ui/BiDiText";
import { gradeMultipleChoiceAnswer } from "@/lib/lecturer/professor/grading";
import type { SectionQuizResolution } from "@/lib/lecturer/professor/project";
import type { QuizAnswerPayload } from "@/lib/lecturer/spatial-stage";
import type { QuizCheckpointSpec } from "@/types/lecturer";

export const INITIAL_SECTION_QUIZ_RESOLUTION: SectionQuizResolution = {
  status: "idle",
  selectedIndex: null,
  attemptCount: 0,
  recordedAttempt: false,
};

export type SectionQuizAction =
  | { type: "select"; optionIndex: number; correctIndex: number; optionsLength?: number }
  | { type: "retry" }
  | { type: "skip" }
  | { type: "reset" };

export function reduceSectionQuizInteraction(
  state: SectionQuizResolution,
  action: SectionQuizAction
): { next: SectionQuizResolution; shouldRecordAttempt: boolean } {
  switch (action.type) {
    case "reset":
      return {
        next: { ...INITIAL_SECTION_QUIZ_RESOLUTION },
        shouldRecordAttempt: false,
      };
    case "select": {
      if (state.status === "correct" || state.status === "skipped") {
        return { next: state, shouldRecordAttempt: false };
      }
      if (state.status === "incorrect" && state.selectedIndex === action.optionIndex) {
        return { next: state, shouldRecordAttempt: false };
      }
      const inferredLen =
        typeof action.optionsLength === "number"
          ? action.optionsLength
          : Math.max(action.optionIndex + 1, action.correctIndex + 1, 2);
      const graded = gradeMultipleChoiceAnswer({
        selectedIndex: action.optionIndex,
        correctIndex: action.correctIndex,
        optionsLength: inferredLen,
      });
      if (!graded.isGraded) {
        return { next: state, shouldRecordAttempt: false };
      }
      const isCorrect = graded.isCorrect;
      const shouldRecordAttempt = !state.recordedAttempt;
      return {
        next: {
          status: isCorrect ? "correct" : "incorrect",
          selectedIndex: action.optionIndex,
          attemptCount: state.attemptCount + 1,
          recordedAttempt: state.recordedAttempt || shouldRecordAttempt,
        },
        shouldRecordAttempt,
      };
    }
    case "retry":
      if (state.status !== "incorrect") {
        return { next: state, shouldRecordAttempt: false };
      }
      return {
        next: {
          ...state,
          status: "idle",
          selectedIndex: null,
        },
        shouldRecordAttempt: false,
      };
    case "skip":
      return {
        next: {
          ...state,
          status: "skipped",
          selectedIndex: null,
        },
        shouldRecordAttempt: false,
      };
  }
}

export interface ProfessorSectionQuizProps {
  sectionIndex: number;
  sectionTitle: string;
  quiz: QuizCheckpointSpec;
  actionable: boolean;
  resolution: SectionQuizResolution;
  sourcePage: number | null;
  activeMarkId: string | null;
  onUpdateResolution: (next: SectionQuizResolution) => void;
  onRecordQuizAttempt?: (args: {
    topicTitle: string;
    question: string;
    selectedIndex: number;
    isCorrect: boolean;
  }) => void;
  onAnswerSectionQuiz?: (payload: QuizAnswerPayload) => void;
  onContinue?: () => void;
  onShowClue?: (markId: string | null, page: number | null) => void;
}

export function ProfessorSectionQuiz({
  sectionIndex,
  sectionTitle,
  quiz,
  actionable,
  resolution,
  sourcePage,
  activeMarkId,
  onUpdateResolution,
  onRecordQuizAttempt,
  onAnswerSectionQuiz,
  onContinue,
  onShowClue,
}: ProfessorSectionQuizProps) {
  const isLocked = !actionable && resolution.status === "idle";
  const isResolved =
    resolution.status === "correct" ||
    resolution.status === "incorrect" ||
    resolution.status === "skipped";
  const correctOption = quiz.options[quiz.correctIndex];

  const handleSelectOption = (idx: number) => {
    if (isLocked || isResolved) return;
    const { next, shouldRecordAttempt } = reduceSectionQuizInteraction(resolution, {
      type: "select",
      optionIndex: idx,
      correctIndex: quiz.correctIndex,
      optionsLength: quiz.options.length,
    });
    onUpdateResolution(next);
    const graded = gradeMultipleChoiceAnswer({
      selectedIndex: idx,
      correctIndex: quiz.correctIndex,
      optionsLength: quiz.options.length,
    });
    if (!graded.isGraded) return;
    const isCorrect = graded.isCorrect;
    if (shouldRecordAttempt) {
      onRecordQuizAttempt?.({
        topicTitle: sectionTitle || "Recall Checkpoint",
        question: quiz.question,
        selectedIndex: idx,
        isCorrect,
      });
    }
    onAnswerSectionQuiz?.({
      sectionIndex,
      isCorrect,
      selectedIndex: idx,
      selectedOption: quiz.options[idx] || "",
      question: quiz.question,
    });
  };

  const handleRetry = () => {
    const { next } = reduceSectionQuizInteraction(resolution, { type: "retry" });
    onUpdateResolution(next);
  };

  const handleSkip = () => {
    const { next } = reduceSectionQuizInteraction(resolution, { type: "skip" });
    onUpdateResolution(next);
  };

  return (
    <div
      data-professor-section-quiz="true"
      className="mt-4 space-y-3 rounded-2xl border-2 border-[color:var(--orange)]/65 bg-[var(--study-surface-solid)] p-4 shadow-[var(--study-shadow)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[color:var(--orange)]/15 px-3 py-0.5 text-[14px] font-bold text-[color:var(--orange)]">
          <HelpCircle className="size-4 shrink-0" />
          <span>Recall Checkpoint</span>
        </span>
        {actionable && resolution.status === "idle" && (
          <button
            type="button"
            onClick={handleSkip}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[14px] font-semibold text-[var(--study-text-muted)] hover:bg-[var(--study-glass-hover)] hover:text-[var(--study-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
          >
            <SkipForward className="size-3.5" />
            <span>Skip</span>
          </button>
        )}
      </div>

      <p className="text-[16px] font-semibold leading-snug text-[var(--study-text)]">
        <BiDiText text={quiz.question} />
      </p>

      {isLocked && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-3 py-2 text-[14px] font-medium text-[var(--study-text-soft)]"
        >
          <Lock className="size-4 shrink-0 text-[var(--study-text-muted)]" />
          <span>Finish listening to this explanation to unlock the recall check.</span>
        </div>
      )}

      {!isResolved && (
        <div className="space-y-2">
          {quiz.options.map((opt, idx) => (
            <button
              key={idx}
              type="button"
              disabled={isLocked}
              onClick={() => handleSelectOption(idx)}
              className="w-full cursor-pointer rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] px-3.5 py-2.5 text-left text-[16px] font-medium leading-snug text-[var(--study-text)] transition hover:border-[color:var(--orange)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)] disabled:cursor-default disabled:opacity-65"
            >
              <BiDiText text={opt} />
            </button>
          ))}
        </div>
      )}

      {isResolved && (
        <div
          role="status"
          className={`space-y-2 rounded-xl border px-3.5 py-3 text-[14px] leading-relaxed ${
            resolution.status === "correct"
              ? "border-emerald-500/55 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200"
              : resolution.status === "incorrect"
                ? "border-amber-500/55 bg-amber-500/12 text-amber-900 dark:text-amber-200"
                : "border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] text-[var(--study-text-soft)]"
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5 font-bold">
            {resolution.status === "correct" ? (
              <>
                <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                <span>Correct</span>
              </>
            ) : resolution.status === "incorrect" ? (
              <>
                <XCircle className="size-4 shrink-0 text-rose-500" />
                <span>Not quite</span>
              </>
            ) : (
              <>
                <SkipForward className="size-4 shrink-0 text-[var(--study-text-muted)]" />
                <span>Skipped</span>
              </>
            )}
            {sourcePage !== null && (
              <span className="ml-auto text-[14px] font-semibold opacity-85">
                Source p. {sourcePage}
              </span>
            )}
          </div>

          {resolution.status === "skipped" && correctOption && (
            <p className="text-[14px] font-semibold text-[var(--study-text)]">
              Answer: <BiDiText text={correctOption} />
            </p>
          )}

          <p className="text-[14px]">
            <BiDiText text={quiz.rationale} />
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {resolution.status === "incorrect" && (
              <>
                <button
                  type="button"
                  onClick={handleRetry}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-3 py-1.5 text-[14px] font-semibold text-[var(--study-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
                >
                  <RotateCcw className="size-3.5" />
                  <span>Retry</span>
                </button>
                {onShowClue && (activeMarkId || sourcePage !== null) && (
                  <button
                    type="button"
                    onClick={() => onShowClue(activeMarkId, sourcePage)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-3 py-1.5 text-[14px] font-semibold text-[var(--study-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
                  >
                    <Target className="size-3.5 text-[color:var(--orange)]" />
                    <span>Show clue</span>
                  </button>
                )}
              </>
            )}
            {onContinue && (
              <button
                type="button"
                onClick={onContinue}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[color:var(--orange)] px-3.5 py-1.5 text-[14px] font-bold text-[color:var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
              >
                <CornerUpLeft className="size-3.5" />
                <span>Continue</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
