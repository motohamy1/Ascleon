"use client";

import React, { useEffect, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Compass,
  Layers,
  Loader2,
  Play,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
} from "lucide-react";
import { BiDiText } from "@/components/ui/BiDiText";
import type { StudyLanguage } from "@/lib/language";
import type {
  LectureScope,
  PreparationLobbyPhase,
  PreparationLobbyState,
} from "@/types/lecturer";

interface PreparationLobbyProps {
  scope: LectureScope;
  lobby: PreparationLobbyState;
  bookTitle: string;
  language: StudyLanguage;
  onStartLecture: () => void;
  onChangeScope: () => void;
}

const LOBBY_STEPS: Array<{
  phase: PreparationLobbyPhase;
  labelEn: string;
  labelAr: string;
}> = [
  { phase: "analyzing_scope", labelEn: "Analyzing Scope", labelAr: "تحليل نطاق الصفحات" },
  { phase: "grounding_references", labelEn: "Grounding Medical References", labelAr: "ربط المراجع الطبية" },
  { phase: "generating_media", labelEn: "Generating Visuals & Voice", labelAr: "توليد الصوت والسبورة" },
  { phase: "ready", labelEn: "Ready", labelAr: "جاهز للبدء" },
];

const PLATFORM_TIPS = [
  {
    icon: Stethoscope,
    tag: "Bedside Mentor Engine",
    titleEn: "Deep Clinical Reasoning — Zero Textbook Paraphrasing",
    titleAr: "شرح عميق للفسيولوجيا والفخاخ السريرية — مش مجرد إعادة صياغة للكتاب",
    bodyEn:
      "Dr. Ascleon synthesizes mechanisms, threshold traps, and peer-reviewed clinical references anchored strictly to your locked pages.",
  },
  {
    icon: Layers,
    tag: "Harvard Hybrid Stage",
    titleEn: "Pan & Zoom Freely — Without Fighting the Professor",
    titleAr: "اسحب وزوم براحتك في السبورة — وارجع لتركيز الدكتور بضغطة واحدة",
    bodyEn:
      "Inspect any comic sheet, physiology curve, or chalk diagram up close. Tap Follow Dr. Ascleon anytime to glide right back.",
  },
  {
    icon: Sparkles,
    tag: "Live Interlude Handoff",
    titleEn: "Interrupt Mid-Sentence, Ask Live, Resume Exactly Where You Stopped",
    titleAr: "اسأل لايف في أي لحظة وكمل الشرح من بداية نفس الجملة بدون تقطيع",
    bodyEn:
      "Your preloaded lecture stays warm in memory while Gemini 4 Live opens a focused Q&A card directly beneath the active beat.",
  },
  {
    icon: Compass,
    tag: "Active Recall & Notes",
    titleEn: "Checkpoint Quizzes & Dual-Linked High-Yield Pearls",
    titleAr: "كويزات سريعة ونوتس عالية الأهمية مربوطة بالكتاب والسبورة",
    bodyEn:
      "Pin high-yield pearls back to your PDF page and lock clinical concepts with rapid check-ins every 2 to 3 beats.",
  },
] as const;

export function PreparationLobby({
  scope,
  lobby,
  bookTitle,
  language,
  onStartLecture,
  onChangeScope,
}: PreparationLobbyProps) {
  const [tipIndex, setTipIndex] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTipIndex((prev) => (prev + 1) % PLATFORM_TIPS.length);
    }, 6000);
    return () => window.clearInterval(id);
  }, []);

  const currentPhaseIdx = Math.max(
    0,
    LOBBY_STEPS.findIndex((s) => s.phase === lobby.phase)
  );
  const activeTip = PLATFORM_TIPS[tipIndex];
  const TipIcon = activeTip.icon;
  const isArabicUi = language === "ar";

  return (
    <div className="flex h-full w-full items-center justify-center bg-[#090d14] p-4 text-slate-100 sm:p-8">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800/90 bg-[#0f1622] p-6 shadow-2xl sm:p-8">
        {/* Locked Scope Pill + Change Action */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <BookOpen className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-emerald-400">
                <span>Locked Lecture Scope</span>
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                  p. {scope.startPage}–{scope.endPage}
                </span>
              </div>
              <BiDiText
                text={scope.topicTitle || bookTitle}
                className="mt-0.5 truncate text-sm font-semibold text-slate-100"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onChangeScope}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/60 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:bg-slate-800 hover:text-white"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Change Scope</span>
          </button>
        </div>

        {/* 4-Step Phased Preparation Rail */}
        <div className="mt-6">
          <div className="mb-2.5 flex items-center justify-between text-xs text-slate-400">
            <span>
              {lobby.canStart
                ? "Initial lecture buffer verified and ready"
                : "Preloading synchronized voice, alignment & visuals..."}
            </span>
            <span className="font-mono tabular-nums text-slate-200">
              {lobby.readyBeats} / {lobby.targetBufferBeats} buffered
              {lobby.totalBeats > 0 ? ` (${lobby.totalBeats} total beats)` : ""}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {LOBBY_STEPS.map((step, idx) => {
              const isDone = lobby.canStart || idx < currentPhaseIdx;
              const isCurrent = !lobby.canStart && idx === currentPhaseIdx;
              return (
                <div
                  key={step.phase}
                  className={`rounded-xl border px-3 py-2.5 transition ${
                    isDone
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                      : isCurrent
                        ? "border-amber-400/50 bg-amber-500/10 text-amber-200"
                        : "border-slate-800 bg-slate-900/60 text-slate-500"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                    {isDone ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : isCurrent ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-400" />
                    ) : (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-slate-700" />
                    )}
                    <span className="truncate">{step.labelEn}</span>
                  </div>
                  {isArabicUi && (
                    <BiDiText
                      text={step.labelAr}
                      className="mt-1 text-[11px] opacity-80"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Rotating Platform Tips & Benefits Card */}
        <div className="mt-6 rounded-xl border border-slate-800 bg-[#131c2b] p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-300">
                <TipIcon className="h-4 w-4" />
              </span>
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                  {activeTip.tag}
                </span>
                <BiDiText
                  text={isArabicUi ? activeTip.titleAr : activeTip.titleEn}
                  className="text-sm font-semibold text-slate-100"
                />
              </div>
            </div>
          </div>

          <BiDiText
            text={activeTip.bodyEn}
            className="mt-3 text-xs leading-relaxed text-slate-300"
          />

          <div className="mt-4 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {PLATFORM_TIPS.map((tip, idx) => (
                <button
                  key={tip.tag}
                  type="button"
                  aria-label={`Show tip ${idx + 1}`}
                  onClick={() => setTipIndex(idx)}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === tipIndex
                      ? "w-6 bg-amber-400"
                      : "w-1.5 bg-slate-700 hover:bg-slate-600"
                  }`}
                />
              ))}
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              Tip {tipIndex + 1}/{PLATFORM_TIPS.length}
            </span>
          </div>
        </div>

        {/* Explicit Start Lecture CTA (prevents unexpected autoplay audio) */}
        <div className="mt-6 flex items-center justify-end">
          <button
            type="button"
            disabled={!lobby.canStart}
            onClick={onStartLecture}
            className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold transition sm:w-auto ${
              lobby.canStart
                ? "bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400"
                : "cursor-not-allowed border border-slate-800 bg-slate-900 text-slate-500"
            }`}
          >
            {lobby.canStart ? (
              <>
                <Play className="h-4 w-4 fill-current" />
                <span>Start Lecture</span>
              </>
            ) : (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Preparing your lecture buffer...</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
