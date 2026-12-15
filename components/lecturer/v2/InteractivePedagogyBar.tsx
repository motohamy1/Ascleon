"use client";

import React, { useState } from "react";
import {
  BookmarkPlus,
  CheckCircle2,
  Clock,
  HelpCircle,
  MessageSquare,
  Mic,
  MicOff,
  Play,
  Send,
  SkipForward,
  Sparkles,
  Undo2,
  X,
  XCircle,
} from "lucide-react";
import { BiDiText } from "@/components/ui/BiDiText";
import type {
  HighYieldSuggestion,
  InterludeExhibitCard,
  QuizCheckpointSpec,
  SocraticCheckinSpec,
} from "@/types/lecturer";

/* -------------------------------------------------------------------------- */
/* 1. Opt-In Non-Blocking High-Yield Note Toast                               */
/* -------------------------------------------------------------------------- */

interface HighYieldNoteToastProps {
  suggestion: HighYieldSuggestion;
  isPinned: boolean;
  wasAutoPinned?: boolean;
  onPin: () => void;
  onUndoPin?: () => void;
  onDismiss: () => void;
}

export function HighYieldNoteToast({
  suggestion,
  isPinned,
  wasAutoPinned = false,
  onPin,
  onUndoPin,
  onDismiss,
}: HighYieldNoteToastProps) {
  return (
    <div className="pointer-events-auto flex max-w-md items-start gap-3 rounded-xl border border-amber-400/40 bg-[#131b26]/95 p-3.5 text-slate-100 shadow-2xl backdrop-blur-md">
      <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-300">
        <BookmarkPlus className="h-4 w-4" />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
            High-Yield Pearl · p. {suggestion.pageNumber}
          </span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss note suggestion"
            className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <BiDiText
          text={suggestion.noteText}
          className="mt-1 text-xs leading-relaxed text-slate-200"
        />

        <div className="mt-2.5 flex items-center gap-2">
          {!isPinned ? (
            <button
              type="button"
              onClick={onPin}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-amber-300"
            >
              <BookmarkPlus className="h-3 w-3" />
              <span>Pin to Notes</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Pinned to Source Study & Board</span>
            </span>
          )}

          {isPinned && wasAutoPinned && onUndoPin && (
            <button
              type="button"
              onClick={onUndoPin}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
            >
              <Undo2 className="h-3 w-3" />
              <span>Undo</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Checkpoint MCQ Card (Immediate Exam Trap Feedback)                      */
/* -------------------------------------------------------------------------- */

interface CheckpointQuizCardProps {
  quiz: QuizCheckpointSpec;
  selectedIndex: number | null;
  skipped?: boolean;
  onSelectOption: (index: number) => void;
  onSkipAndExplain: () => void;
  onContinue?: () => void;
}

export function CheckpointQuizCard({
  quiz,
  selectedIndex,
  skipped = false,
  onSelectOption,
  onSkipAndExplain,
  onContinue,
}: CheckpointQuizCardProps) {
  const isAnswered = selectedIndex !== null || skipped;
  const isCorrect = selectedIndex === quiz.correctIndex;

  return (
    <div className="pointer-events-auto w-full max-w-xl rounded-2xl border border-emerald-500/35 bg-[#101824]/95 p-4 text-slate-100 shadow-2xl backdrop-blur-md">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
          <HelpCircle className="h-3.5 w-3.5" />
          <span>Active Recall Check-in</span>
        </span>
        {!isAnswered && (
          <button
            type="button"
            onClick={onSkipAndExplain}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
          >
            <SkipForward className="h-3 w-3" />
            <span>Skip & Explain</span>
          </button>
        )}
      </div>

      <BiDiText text={quiz.question} className="text-sm font-semibold text-white" />

      <div className="mt-3 space-y-2">
        {quiz.options.map((option, idx) => {
          const picked = selectedIndex === idx;
          const correct = idx === quiz.correctIndex;
          let cls =
            "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-slate-500";
          if (isAnswered) {
            if (correct) {
              cls = "border-emerald-400/70 bg-emerald-500/15 text-emerald-100";
            } else if (picked && !correct) {
              cls = "border-rose-400/70 bg-rose-500/15 text-rose-100";
            } else {
              cls = "border-slate-800 bg-slate-900/40 text-slate-500";
            }
          }

          return (
            <button
              key={idx}
              type="button"
              disabled={isAnswered}
              onClick={() => onSelectOption(idx)}
              className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${cls}`}
            >
              <BiDiText text={option} />
              {isAnswered && correct && (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              )}
              {isAnswered && picked && !correct && (
                <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
              )}
            </button>
          );
        })}
      </div>

      {isAnswered && (
        <div
          className={`mt-3 rounded-xl border p-3 text-xs leading-relaxed ${
            isCorrect
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-100"
              : "border-amber-500/35 bg-amber-500/10 text-amber-100"
          }`}
        >
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wider">
            {isCorrect
              ? "Spot On — Mechanism Locked"
              : skipped
                ? "Dr. Ascleon's Takeaway"
                : "Exam Trap Alert — Here's Why"}
          </div>
          <BiDiText text={quiz.rationale} />
          {onContinue && (
            <div className="mt-2.5 flex justify-end">
              <button
                type="button"
                onClick={onContinue}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>Continue Lecture</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Socratic Check-in (Voice + Quick Chips + Text + Skip)                   */
/* -------------------------------------------------------------------------- */

interface SocraticCheckinCardProps {
  checkin: SocraticCheckinSpec;
  onSubmitAnswer: (answer: string) => void;
  onUseVoice: () => void;
  onSkipAndExplain: () => void;
}

export function SocraticCheckinCard({
  checkin,
  onSubmitAnswer,
  onUseVoice,
  onSkipAndExplain,
}: SocraticCheckinCardProps) {
  const [draft, setDraft] = useState("");
  const [revealed, setRevealed] = useState(false);

  const commit = (ans: string) => {
    setRevealed(true);
    onSubmitAnswer(ans);
  };

  return (
    <div className="pointer-events-auto w-full max-w-xl rounded-2xl border border-sky-500/35 bg-[#101824]/95 p-4 text-slate-100 shadow-2xl backdrop-blur-md">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Quick Clinical Check-in</span>
        </span>
        {!revealed && (
          <button
            type="button"
            onClick={() => {
              setRevealed(true);
              onSkipAndExplain();
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
          >
            <SkipForward className="h-3 w-3" />
            <span>Skip & Explain</span>
          </button>
        )}
      </div>

      <BiDiText text={checkin.question} className="text-sm font-semibold text-white" />

      {!revealed && (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            {checkin.quickChips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => commit(chip)}
                className="rounded-full border border-sky-500/40 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-200 hover:bg-sky-500/20"
              >
                <BiDiText text={chip} />
              </button>
            ))}
          </div>

          <form
            className="mt-3 flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.trim()) return;
              commit(draft.trim());
            }}
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Or type a short answer..."
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={onUseVoice}
              title="Answer with voice (Gemini Live)"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              <Mic className="h-3.5 w-3.5 text-emerald-400" />
            </button>
            <button
              type="submit"
              disabled={!draft.trim()}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </>
      )}

      {revealed && (
        <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-100">
          <div className="mb-1 text-[11px] font-bold uppercase">Professor Key Insight</div>
          <BiDiText text={checkin.idealTakeaway} />
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. Live Interlude Panel (gemini-4-live + Text Fallback + Exhibits)         */
/* -------------------------------------------------------------------------- */

interface LiveInterludePanelProps {
  isTextFallback: boolean;
  isSubmittingText: boolean;
  isMuted: boolean;
  silenceCountdownSec: number | null;
  remainingInterludes: number;
  exhibits: InterludeExhibitCard[];
  caption?: string;
  onToggleMute: () => void;
  onSendQuestion: (q: string) => void;
  onResumeLecture: () => void;
}

export function LiveInterludePanel({
  isTextFallback,
  isSubmittingText,
  isMuted,
  silenceCountdownSec,
  remainingInterludes,
  exhibits,
  caption,
  onToggleMute,
  onSendQuestion,
  onResumeLecture,
}: LiveInterludePanelProps) {
  const [questionDraft, setQuestionDraft] = useState("");
  const latestExhibit = exhibits[exhibits.length - 1];

  return (
    <div className="pointer-events-auto w-full max-w-xl rounded-2xl border border-amber-400/50 bg-[#0e1521]/95 p-4 text-slate-100 shadow-2xl backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-amber-400" />
          <span className="text-xs font-semibold text-amber-200">
            Live Interlude {isTextFallback ? "(Text Fallback)" : "(Gemini 4 Live)"}
          </span>
          <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-400">
            {remainingInterludes} left
          </span>
        </div>

        <div className="flex items-center gap-2">
          {silenceCountdownSec !== null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-[11px] text-amber-300">
              <Clock className="h-3 w-3" />
              <span>Resuming in {silenceCountdownSec}s</span>
            </span>
          )}

          {!isTextFallback && (
            <button
              type="button"
              onClick={onToggleMute}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs ${
                isMuted
                  ? "border-rose-500/40 bg-rose-500/15 text-rose-200"
                  : "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
              }`}
            >
              {isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              <span>{isMuted ? "Muted" : "Mic Live"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onResumeLecture}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>Resume Lecture</span>
          </button>
        </div>
      </div>

      {caption && (
        <div className="mt-2.5 rounded-lg bg-slate-900/80 px-3 py-2 text-xs text-slate-200">
          <BiDiText text={caption} />
        </div>
      )}

      {latestExhibit && (
        <div className="mt-3 rounded-xl border border-slate-700/80 bg-slate-900/70 p-3 text-xs">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase text-emerald-300">
            <MessageSquare className="h-3.5 w-3.5" />
            <BiDiText text={latestExhibit.title} />
          </div>
          <BiDiText text={latestExhibit.summary} className="leading-relaxed text-slate-200" />
          {latestExhibit.bullets && latestExhibit.bullets.length > 0 && (
            <ul className="mt-2 space-y-1 text-[11px] text-slate-300">
              {latestExhibit.bullets.map((b, i) => (
                <li key={i}>• <BiDiText text={b} /></li>
              ))}
            </ul>
          )}
        </div>
      )}

      <form
        className="mt-3 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const clean = questionDraft.trim();
          if (!clean) return;
          setQuestionDraft("");
          onSendQuestion(clean);
        }}
      >
        <input
          type="text"
          value={questionDraft}
          onChange={(e) => setQuestionDraft(e.target.value)}
          disabled={isSubmittingText}
          placeholder="Ask Dr. Ascleon a question (audio stays paused)..."
          className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!questionDraft.trim() || isSubmittingText}
          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300 disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          <span>{isSubmittingText ? "Sending..." : "Ask"}</span>
        </button>
      </form>
    </div>
  );
}
