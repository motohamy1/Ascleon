"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  CornerUpLeft,
  Keyboard,
  MessageCircleQuestion,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  SkipForward,
  Square,
  Target,
  Volume2,
  XCircle,
} from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { BiDiText } from "@/components/ui/BiDiText";
import { gradeMultipleChoiceAnswer } from "@/lib/lecturer/professor/grading";
import type { LiveVoiceStatus } from "@/hooks/useLiveVoice";
import type { SocraticCheckInSpec } from "@/types/lecturer";

export type CheckInOutcomeKind = "idle" | "correct" | "incorrect" | "recorded" | "skipped";

export interface CheckInInteractionState {
  cueKey: string | null;
  selectedIndex: number | null;
  outcome: CheckInOutcomeKind;
  attemptCount: number;
  recordedAttempt: boolean;
}

export type CheckInInteractionAction =
  | { type: "reset"; cueKey: string | null }
  | {
      type: "select";
      optionIndex: number;
      correctIndex?: number;
      optionsLength?: number;
    }
  | { type: "retry" }
  | { type: "skip" };

export function reduceCheckInInteraction(
  state: CheckInInteractionState,
  action: CheckInInteractionAction
): { next: CheckInInteractionState; shouldRecordAttempt: boolean } {
  switch (action.type) {
    case "reset":
      return {
        next: {
          cueKey: action.cueKey,
          selectedIndex: null,
          outcome: "idle",
          attemptCount: 0,
          recordedAttempt: false,
        },
        shouldRecordAttempt: false,
      };
    case "select": {
      if (
        state.outcome === "correct" ||
        state.outcome === "recorded" ||
        state.outcome === "skipped"
      ) {
        return { next: state, shouldRecordAttempt: false };
      }
      // Prevent duplicate graded submits on the same attempt while incorrect feedback is active
      if (state.outcome === "incorrect" && state.selectedIndex === action.optionIndex) {
        return { next: state, shouldRecordAttempt: false };
      }
      const inferredLen =
        typeof action.optionsLength === "number"
          ? action.optionsLength
          : Math.max(
              action.optionIndex + 1,
              typeof action.correctIndex === "number" ? action.correctIndex + 1 : 0,
              2
            );
      const graded = gradeMultipleChoiceAnswer({
        selectedIndex: action.optionIndex,
        correctIndex: action.correctIndex,
        optionsLength: inferredLen,
      });
      const shouldRecordAttempt = graded.isGraded && !state.recordedAttempt;
      return {
        next: {
          ...state,
          selectedIndex: action.optionIndex,
          outcome: graded.isGraded
            ? graded.isCorrect
              ? "correct"
              : "incorrect"
            : "recorded",
          attemptCount: state.attemptCount + 1,
          recordedAttempt: state.recordedAttempt || shouldRecordAttempt,
        },
        shouldRecordAttempt,
      };
    }
    case "retry":
      if (state.outcome !== "incorrect") {
        return { next: state, shouldRecordAttempt: false };
      }
      return {
        next: {
          ...state,
          selectedIndex: null,
          outcome: "idle",
        },
        shouldRecordAttempt: false,
      };
    case "skip":
      return {
        next: {
          ...state,
          selectedIndex: null,
          outcome: "skipped",
        },
        shouldRecordAttempt: false,
      };
  }
}

export interface ProfessorQuestionProps {
  cueKey: string | null;
  checkIn: SocraticCheckInSpec | null;
  sectionTitle: string;
  sessionId: string | null;
  sourcePage: number | null;
  activeMarkId: string | null;
  isLiveActive: boolean;
  liveMode: "inactive" | "connecting" | "live" | "fallback_text";
  liveVoiceStatus: LiveVoiceStatus;
  liveCaption: string;
  isMuted: boolean;
  activeTransport: "direct" | "livekit";
  confirmedVoiceName: string;
  thinkingPausePrompt: boolean;
  onToggleMute?: () => void;
  onInterruptReply: () => void;
  onStartVoiceAnswer: () => void;
  onOpenTextAsk: () => void;
  onResumeLecture: (resumeOffsetMs?: number) => void;
  onEndLiveAside: () => void;
  onDismissThinkingPrompt: () => void;
  onDismissCheckIn: (outcome: CheckInOutcomeKind, resumePlayback: boolean) => void;
  onFocusMissedMark?: (markId: string | null, page: number | null) => void;
}

export function ProfessorQuestion({
  cueKey,
  checkIn,
  sectionTitle,
  sessionId,
  sourcePage,
  activeMarkId,
  isLiveActive,
  liveMode,
  liveVoiceStatus,
  liveCaption,
  isMuted,
  activeTransport,
  confirmedVoiceName,
  thinkingPausePrompt,
  onToggleMute,
  onInterruptReply,
  onStartVoiceAnswer,
  onOpenTextAsk,
  onResumeLecture,
  onEndLiveAside,
  onDismissThinkingPrompt,
  onDismissCheckIn,
  onFocusMissedMark,
}: ProfessorQuestionProps) {
  const { recordQuizAttempt } = useStudyWorkspace();
  const [state, setState] = useState<CheckInInteractionState>(() => ({
    cueKey,
    selectedIndex: null,
    outcome: "idle",
    attemptCount: 0,
    recordedAttempt: false,
  }));
  const prevCueKeyRef = useRef<string | null>(cueKey);

  useEffect(() => {
    if (prevCueKeyRef.current === cueKey) return;
    prevCueKeyRef.current = cueKey;
    const raf = window.requestAnimationFrame(() => {
      setState({
        cueKey,
        selectedIndex: null,
        outcome: "idle",
        attemptCount: 0,
        recordedAttempt: false,
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [cueKey]);

  useEffect(() => {
    if (!isLiveActive && !checkIn) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (isLiveActive) {
        onEndLiveAside();
      } else if (checkIn) {
        onDismissCheckIn(state.outcome, true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isLiveActive, checkIn, state.outcome, onEndLiveAside, onDismissCheckIn]);

  if (!isLiveActive && !checkIn) return null;

  const handleSelectOption = (idx: number) => {
    if (!checkIn) return;
    const optionsLength = checkIn.options?.length ?? 0;
    const { next, shouldRecordAttempt } = reduceCheckInInteraction(state, {
      type: "select",
      optionIndex: idx,
      correctIndex: checkIn.correctIndex,
      optionsLength,
    });
    setState(next);
    const graded = gradeMultipleChoiceAnswer({
      selectedIndex: idx,
      correctIndex: checkIn.correctIndex,
      optionsLength,
    });
    if (shouldRecordAttempt && graded.isGraded) {
      void recordQuizAttempt({
        topicTitle: sectionTitle || "Professor Check-In",
        question: checkIn.prompt,
        selectedIndex: idx,
        isCorrect: graded.isCorrect,
        source: "lecturer",
        lectureSessionId: sessionId || undefined,
      });
    }
  };

  const handleRetry = () => {
    const { next } = reduceCheckInInteraction(state, { type: "retry" });
    setState(next);
  };

  const handleSkip = () => {
    const { next } = reduceCheckInInteraction(state, { type: "skip" });
    setState(next);
    onDismissCheckIn("skipped", true);
  };

  if (isLiveActive) {
    return (
      <div
        role="region"
        aria-label="Live professor question aside"
        className="pointer-events-none absolute inset-x-3 top-14 z-30 flex justify-center sm:inset-x-4"
      >
        <div className="pointer-events-auto flex w-full max-w-xl flex-col gap-2.5 rounded-2xl border-2 border-[color:var(--orange)] bg-[var(--study-surface-solid)]/97 p-3.5 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-emerald-500" />
              <span className="text-[14px] font-bold text-[color:var(--orange)]">
                {liveMode === "connecting"
                  ? "Connecting Live Aside..."
                  : liveVoiceStatus === "speaking"
                    ? "Professor is replying"
                    : "Listening — take your time"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[14px] font-semibold">
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-2.5 py-0.5 text-[var(--study-text-soft)]">
                <Volume2 className="size-3.5 text-[color:var(--orange)]" />
                <span>{confirmedVoiceName}</span>
              </span>
              <span className="rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-2.5 py-0.5 text-[var(--study-text-soft)]">
                {activeTransport === "livekit" ? "LiveKit" : "Direct"}
              </span>
            </div>
          </div>

          {liveCaption && (
            <p className="rounded-xl bg-[var(--study-surface-muted)] px-3 py-2 text-[14px] leading-relaxed text-[var(--study-text)]">
              <BiDiText text={liveCaption} />
            </p>
          )}

          {thinkingPausePrompt && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/45 bg-amber-500/10 px-3 py-2 text-[14px]"
            >
              <span className="font-medium text-[var(--study-text)]">
                Still thinking? No rush.
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={onDismissThinkingPrompt}
                  className="cursor-pointer rounded-full border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-3 py-1 text-[14px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
                >
                  Wait
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onEndLiveAside();
                    onOpenTextAsk();
                  }}
                  className="cursor-pointer rounded-full border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-3 py-1 text-[14px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
                >
                  Ask by text
                </button>
                <button
                  type="button"
                  onClick={() => onResumeLecture()}
                  className="cursor-pointer rounded-full bg-[color:var(--orange)] px-3 py-1 text-[14px] font-bold text-[color:var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
                >
                  Resume
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {onToggleMute && (
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] px-3 py-1.5 text-[14px] font-semibold hover:border-[color:var(--orange)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
              >
                {isMuted ? (
                  <MicOff className="size-4 text-rose-500" />
                ) : (
                  <Mic className="size-4 text-emerald-500" />
                )}
                <span>{isMuted ? "Unmute" : "Mute"}</span>
              </button>
            )}

            {liveVoiceStatus === "speaking" && (
              <button
                type="button"
                onClick={onInterruptReply}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] px-3 py-1.5 text-[14px] font-semibold hover:border-[color:var(--orange)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
              >
                <Square className="size-3.5 text-[color:var(--orange)]" />
                <span>Interrupt reply</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onEndLiveAside();
                onOpenTextAsk();
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border)] px-3 py-1.5 text-[14px] font-semibold hover:border-[color:var(--orange)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
            >
              <Keyboard className="size-4 text-[color:var(--orange)]" />
              <span>Type instead</span>
            </button>

            <button
              type="button"
              onClick={onEndLiveAside}
              className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[color:var(--orange)] px-3.5 py-1.5 text-[14px] font-bold text-[color:var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
            >
              <PhoneOff className="size-4" />
              <span>Resume lecture</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!checkIn) return null;

  const isAnswered =
    state.outcome === "correct" ||
    state.outcome === "incorrect" ||
    state.outcome === "recorded";
  const feedbackText =
    state.outcome === "correct"
      ? checkIn.feedbackCorrect || checkIn.expectedInsight || "Strong clinical reasoning."
      : state.outcome === "incorrect"
        ? checkIn.feedbackIncorrect ||
          checkIn.expectedInsight ||
          "Review the distinguishing clue on the board and textbook page."
        : state.outcome === "recorded"
          ? checkIn.expectedInsight ||
            "Thought noted — let's compare it with the clinical reasoning next."
          : state.outcome === "skipped"
            ? checkIn.feedbackSkip || "Skipped — let's continue together."
            : "";

  return (
    <div
      role="dialog"
      aria-label="Professor understanding check"
      aria-modal="false"
      className="pointer-events-none absolute inset-x-3 bottom-16 z-30 flex justify-end sm:inset-x-6"
    >
      <div className="pointer-events-auto w-full max-w-md space-y-3 rounded-2xl border-2 border-[color:var(--orange)] bg-[var(--study-surface-solid)]/98 p-4 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] backdrop-blur-xl">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[color:var(--orange)]/15 px-3 py-0.5 text-[14px] font-bold text-[color:var(--orange)]">
            <MessageCircleQuestion className="size-4 shrink-0" />
            <span>Check Your Understanding</span>
          </span>
          <button
            type="button"
            onClick={handleSkip}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[14px] font-semibold text-[var(--study-text-muted)] hover:bg-[var(--study-glass-hover)] hover:text-[var(--study-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
          >
            <SkipForward className="size-3.5" />
            <span>Skip</span>
          </button>
        </div>

        <p className="text-[16px] font-semibold leading-snug text-[var(--study-text)]">
          <BiDiText text={checkIn.prompt} />
        </p>

        {Array.isArray(checkIn.options) && checkIn.options.length > 0 && !isAnswered && (
          <div className="space-y-2">
            {checkIn.options.map((opt, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleSelectOption(idx)}
                className="w-full cursor-pointer rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] px-3.5 py-2.5 text-left text-[16px] font-medium leading-snug text-[var(--study-text)] transition hover:border-[color:var(--orange)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
              >
                <BiDiText text={opt} />
              </button>
            ))}
          </div>
        )}

        {isAnswered && (
          <div
            role="status"
            className={`space-y-2 rounded-xl border px-3.5 py-2.5 text-[14px] leading-relaxed ${
              state.outcome === "correct"
                ? "border-emerald-500/55 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200"
                : state.outcome === "recorded"
                  ? "border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] text-[var(--study-text)]"
                  : "border-amber-500/55 bg-amber-500/12 text-amber-900 dark:text-amber-200"
            }`}
          >
            <div className="flex items-center gap-1.5 font-bold">
              {state.outcome === "correct" ? (
                <>
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                  <span>Correct</span>
                </>
              ) : state.outcome === "recorded" ? (
                <>
                  <MessageCircleQuestion className="size-4 shrink-0 text-[color:var(--orange)]" />
                  <span>Response noted</span>
                </>
              ) : (
                <>
                  <XCircle className="size-4 shrink-0 text-rose-500" />
                  <span>Not quite</span>
                </>
              )}
              {sourcePage !== null && (
                <span className="ml-auto text-[14px] font-semibold opacity-85">
                  Source p. {sourcePage}
                </span>
              )}
            </div>
            <p className="text-[14px]">
              <BiDiText text={feedbackText} />
            </p>
            {state.outcome === "incorrect" && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleRetry}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-3 py-1.5 text-[14px] font-semibold text-[var(--study-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
                >
                  <RotateCcw className="size-3.5" />
                  <span>Retry</span>
                </button>
                {onFocusMissedMark && (activeMarkId || sourcePage !== null) && (
                  <button
                    type="button"
                    onClick={() => onFocusMissedMark(activeMarkId, sourcePage)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-3 py-1.5 text-[14px] font-semibold text-[var(--study-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
                  >
                    <Target className="size-3.5 text-[color:var(--orange)]" />
                    <span>Show clue</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => {
              onStartVoiceAnswer();
              onDismissCheckIn(state.outcome, false);
            }}
            className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[color:var(--orange)] px-3 py-2 text-[14px] font-bold text-[color:var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
          >
            <Mic className="size-4" />
            <span>Answer by Voice</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onDismissCheckIn(state.outcome, false);
              onOpenTextAsk();
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--study-border-strong)] px-3 py-2 text-[14px] font-semibold hover:bg-[var(--study-glass-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
          >
            <Keyboard className="size-4" />
            <span>Ask by text</span>
          </button>
          <button
            type="button"
            onClick={() => onDismissCheckIn(state.outcome, true)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[var(--study-border)] px-3 py-2 text-[14px] font-semibold hover:bg-[var(--study-glass-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
          >
            <CornerUpLeft className="size-4" />
            <span>Continue</span>
          </button>
        </div>
      </div>
    </div>
  );
}
