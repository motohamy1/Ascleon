"use client";

import React, { useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { CheckCircle2, HelpCircle, XCircle } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { BiDiText } from "@/components/ui/BiDiText";
import type { LectureSectionSpec } from "@/types/lecturer";

interface QuizNodeProps {
  data: {
    sectionIndex: number;
    section: LectureSectionSpec;
    sessionId?: string | null;
    topicTitle?: string;
  };
}

export function QuizNode({ data }: QuizNodeProps) {
  const { recordQuizAttempt } = useStudyWorkspace();
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const quiz = data.section.quizSpec;
  if (!quiz) return null;

  const isAnswered = selectedIdx !== null;
  const isCorrect = selectedIdx === quiz.correctIndex;

  const handleSelect = (idx: number) => {
    if (isAnswered) return;
    setSelectedIdx(idx);
    void recordQuizAttempt({
      topicTitle: data.topicTitle || data.section.title,
      question: quiz.question,
      selectedIndex: idx,
      isCorrect: idx === quiz.correctIndex,
      source: "lecturer",
      lectureSessionId: data.sessionId || undefined,
    });
  };

  return (
    <div className="nodrag nowheel w-[320px] rounded-2xl border-2 border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-3.5 text-[var(--study-text)] shadow-[var(--study-shadow)]">
      <Handle type="target" position={Position.Top} className="!opacity-0" />
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[color:var(--orange)]">
        <HelpCircle className="size-3.5" />
        <span>Recall Checkpoint</span>
      </div>

      <p className="mb-2.5 text-xs font-semibold leading-snug">
        <BiDiText text={quiz.question} />
      </p>

      <div className="space-y-1.5">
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
              disabled={isAnswered}
              onClick={() => handleSelect(idx)}
              className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors disabled:cursor-default ${cls}`}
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
