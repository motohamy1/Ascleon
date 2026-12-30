"use client";

import React, { useEffect, useRef, useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { CheckCircle2, HelpCircle, StickyNote, XCircle } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { BiDiText } from "@/components/ui/BiDiText";
import { gradeMultipleChoiceAnswer } from "@/lib/lecturer/professor/grading";
import type { LectureSectionSpec, LiveCanvasArtifact } from "@/types/lecturer";

interface QuizNodeProps {
  data: {
    sectionIndex?: number;
    section?: LectureSectionSpec;
    artifact?: LiveCanvasArtifact;
    sessionId?: string | null;
    topicTitle?: string;
    isActive?: boolean;
    hideFutureAnswers?: boolean;
    onAddNote?: (artifact: LiveCanvasArtifact) => void;
    onSelectOption?: (
      artifactId: string,
      selectedIndex: number,
      isCorrect: boolean,
      optionText: string
    ) => void;
    onAnswerSectionQuiz?: (payload: {
      sectionIndex: number;
      isCorrect: boolean;
      selectedOption: string;
      question: string;
    }) => void;
  };
}

export function QuizNode({ data }: QuizNodeProps) {
  const { recordQuizAttempt } = useStudyWorkspace();
  const [localSelectedIdx, setLocalSelectedIdx] = useState<number | null>(null);
  const quiz = data.artifact?.quizSpec || data.section?.quizSpec;
  const quizKey = quiz
    ? `${data.artifact?.id ?? data.sectionIndex ?? "q"}::${quiz.question}`
    : "";
  const prevQuizKeyRef = useRef<string>(quizKey);

  useEffect(() => {
    if (prevQuizKeyRef.current !== quizKey) {
      prevQuizKeyRef.current = quizKey;
      setLocalSelectedIdx(null);
    }
  }, [quizKey]);

  if (!quiz) return null;

  const selectedIdx =
    typeof data.artifact?.answeredIndex === "number"
      ? data.artifact.answeredIndex
      : localSelectedIdx;

  const graded =
    selectedIdx !== null
      ? gradeMultipleChoiceAnswer({
          selectedIndex: selectedIdx,
          correctIndex: quiz.correctIndex,
          optionsLength: quiz.options.length,
        })
      : null;
  const isAnswered = selectedIdx !== null;
  const isCorrect = Boolean(graded?.isCorrect);
  const isLockedUntilReady = Boolean(data.hideFutureAnswers && !isAnswered);

  const handleSelect = (idx: number) => {
    if (isAnswered || isLockedUntilReady) return;
    setLocalSelectedIdx(idx);
    const result = gradeMultipleChoiceAnswer({
      selectedIndex: idx,
      correctIndex: quiz.correctIndex,
      optionsLength: quiz.options.length,
    });
    const optionText = quiz.options[idx] || "";
    const topicTitle =
      data.topicTitle || data.artifact?.title || data.section?.title || "Recall Check";

    if (result.isGraded) {
      void recordQuizAttempt({
        topicTitle,
        question: quiz.question,
        selectedIndex: idx,
        isCorrect: result.isCorrect,
        source: "lecturer",
        lectureSessionId: data.sessionId || undefined,
      });
    }

    if (data.artifact) {
      data.onSelectOption?.(data.artifact.id, idx, result.isCorrect, optionText);
    }
    if (typeof data.sectionIndex === "number" && result.isGraded) {
      data.onAnswerSectionQuiz?.({
        sectionIndex: data.sectionIndex,
        isCorrect: result.isCorrect,
        selectedOption: optionText,
        question: quiz.question,
      });
    }
  };

  return (
    <div
      className={`w-[340px] rounded-2xl border-2 bg-[var(--study-surface-solid)] p-3.5 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] ${
        data.isActive
          ? "border-[color:var(--orange)] ring-2 ring-[color:var(--orange)]/30"
          : "border-[var(--study-border-strong)]"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-0 !bg-[color:var(--orange)]"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-0 !bg-[color:var(--orange)]"
      />
      <Handle type="target" position={Position.Top} className="!opacity-0" />
      <Handle type="source" position={Position.Top} id="top" className="!opacity-0" />
      <Handle type="source" position={Position.Bottom} id="bottom" className="!opacity-0" />

      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[color:var(--orange)]">
          <HelpCircle className="size-3.5" />
          <span>Recall Checkpoint</span>
        </span>
        {data.onAddNote && data.artifact && (
          <button
            type="button"
            onClick={() => data.onAddNote?.(data.artifact!)}
            className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
            title="Pin a note on this quiz"
          >
            <StickyNote className="size-3 text-[color:var(--orange)]" />
            <span>Note</span>
          </button>
        )}
      </div>

      <p className="mb-2.5 text-xs font-semibold leading-snug">
        <BiDiText text={quiz.question} />
      </p>

      <div className="nodrag nowheel space-y-1.5">
        {quiz.options.map((opt, idx) => {
          const picked = selectedIdx === idx;
          const correctChoice = idx === quiz.correctIndex;
          let cls =
            "border-[var(--study-border)] bg-[var(--study-surface-muted)] hover:bg-[var(--study-glass-hover)]";
          if (isAnswered && correctChoice) {
            cls = "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
          } else if (isAnswered && picked && !correctChoice) {
            cls = "border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300";
          }

          return (
            <button
              key={idx}
              type="button"
              disabled={isAnswered || isLockedUntilReady}
              onClick={() => handleSelect(idx)}
              className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors disabled:cursor-default disabled:opacity-65 ${cls}`}
            >
              <span>
                <BiDiText text={opt} />
              </span>
              {isAnswered && correctChoice && (
                <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />
              )}
              {isAnswered && picked && !correctChoice && (
                <XCircle className="size-3.5 shrink-0 text-rose-500" />
              )}
            </button>
          );
        })}
      </div>

      {isAnswered && (
        <div className="mt-2.5 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-2 text-[11px] leading-relaxed">
          <span className="font-bold">
            {isCorrect ? "Correct: " : "Review: "}
          </span>
          <BiDiText text={quiz.rationale} />
        </div>
      )}
    </div>
  );
}
