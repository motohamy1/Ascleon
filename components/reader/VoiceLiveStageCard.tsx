"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Download,
  Eye,
  HelpCircle,
  Lightbulb,
  Sparkles,
  X,
} from "lucide-react";
import {
  HandwrittenBoardSurface,
  type HandwrittenBoardSurfaceHandle,
} from "@/components/board/HandwrittenBoardSurface";
import { BiDiText, resolveTextDirection } from "@/components/ui/BiDiText";
import { layoutBoardOps } from "@/lib/board/ops-layout";
import type { StudyLanguage } from "@/lib/language";
import type {
  ClinicalChallengePayload,
  LiveSketchPayload,
} from "@/lib/voice/mentor-ui";
import type { BoardOp, LessonSection, LessonTone } from "@/types/lesson-board";

function stepToneToLessonTone(tone?: "normal" | "pathology" | "pearl"): LessonTone {
  if (tone === "pathology") return "pathology";
  if (tone === "normal") return "normal";
  return "neutral";
}

export function buildSketchBoardOps(sketch: LiveSketchPayload): BoardOp[] {
  const ops: BoardOp[] = [
    {
      t: "title",
      text: sketch.title,
      subtitle: sketch.sourcePage ? `LIVE SKETCH · P.${sketch.sourcePage}` : "LIVE SKETCH",
      tone: "neutral",
    },
  ];

  if (sketch.layout === "formula" && sketch.formula) {
    ops.push({
      t: "formula",
      tex: sketch.formula,
      label: sketch.title,
      wash: "sky",
    });
    if (sketch.steps.length > 0) {
      ops.push({
        t: "bullets",
        heading: "Key Terms",
        items: sketch.steps.slice(0, 4).map((s) => (s.detail ? `${s.title}: ${s.detail}` : s.title)),
        wash: "sand",
      });
    }
    return ops;
  }

  if (sketch.layout === "compare" && sketch.steps.length >= 2) {
    const left = sketch.steps[0];
    const right = sketch.steps[1];
    const extras = sketch.steps.slice(2);
    const rows: Array<{ left: string; right: string }> = [
      {
        left: left.detail || left.title,
        right: right.detail || right.title,
      },
    ];
    for (let i = 0; i < extras.length; i += 2) {
      rows.push({
        left: extras[i] ? (extras[i].detail ? `${extras[i].title}: ${extras[i].detail}` : extras[i].title) : "",
        right: extras[i + 1]
          ? extras[i + 1].detail
            ? `${extras[i + 1].title}: ${extras[i + 1].detail}`
            : extras[i + 1].title
          : "",
      });
    }
    ops.push({
      t: "compare",
      leftTitle: left.title,
      rightTitle: right.title,
      leftTone: stepToneToLessonTone(left.tone),
      rightTone: stepToneToLessonTone(right.tone),
      rows,
    });
    return ops;
  }

  ops.push({
    t: "flow",
    direction: "row",
    steps: sketch.steps.slice(0, 5).map((s) => ({
      label: s.title,
      sub: s.detail,
      tone: stepToneToLessonTone(s.tone),
    })),
  });

  if (sketch.formula) {
    ops.push({
      t: "formula",
      tex: sketch.formula,
      wash: "mint",
    });
  }

  return ops;
}

interface LiveSketchBoardCardProps {
  sketch: LiveSketchPayload;
  language: StudyLanguage;
  onJumpToPage?: (page: number) => void;
  onDismiss: () => void;
}

export function LiveSketchBoardCard({
  sketch,
  language,
  onJumpToPage,
  onDismiss,
}: LiveSketchBoardCardProps) {
  const [fraction, setFraction] = useState(0);
  const surfaceRef = useRef<HandwrittenBoardSurfaceHandle | null>(null);

  const handleExportPng = () => {
    const canvas = surfaceRef.current?.exportToCanvas(1600);
    if (!canvas) return;
    const safeName = sketch.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "ascleon-sketch";
    const link = document.createElement("a");
    link.download = `${safeName}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    const durationMs = reduced ? 0 : 1100;
    let raf = 0;
    const tick = (now: number) => {
      if (durationMs === 0) {
        setFraction(1);
        return;
      }
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setFraction(eased);
      if (t < 1) {
        raf = window.requestAnimationFrame(tick);
      }
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [sketch.id]);

  const layout = useMemo(() => {
    const ops = buildSketchBoardOps(sketch);
    const isRtl =
      /[\u0600-\u06FF]/.test(sketch.title) ||
      sketch.steps.some((s) => /[\u0600-\u06FF]/.test(s.title));
    const section = {
      id: sketch.id,
      title: sketch.title,
      kind: "mechanism",
      narration: "",
      durationSec: 5,
      nodes: [],
      ops,
      pageRefs: sketch.sourcePage ? [sketch.sourcePage] : [],
      audioStatus: "ready",
    } as unknown as LessonSection;
    return layoutBoardOps({
      lessonId: sketch.id,
      section,
      sectionIndex: 0,
      links: [],
      rtl: isRtl,
    });
  }, [sketch]);

  return (
    <div className="overflow-hidden rounded-2xl border-2 border-[var(--study-panel-border)] bg-[#fffdf7] shadow-[var(--study-shadow)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--study-border)] bg-[var(--study-surface)] px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold text-[var(--study-text)]">
          <Sparkles className="size-3.5 shrink-0 text-[color:var(--orange)]" />
          <span className="truncate">{sketch.title}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {sketch.sourcePage && onJumpToPage && (
            <button
              type="button"
              onClick={() => onJumpToPage(sketch.sourcePage!)}
              className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-pill-border)] bg-[var(--study-surface-solid)] px-2 py-0.5 text-[10px] font-bold text-[var(--study-text-soft)] hover:border-[color:var(--orange)]"
            >
              <BookOpen className="size-3" />
              <span>p.{sketch.sourcePage}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportPng}
            className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-pill-border)] bg-[var(--study-surface-solid)] px-2 py-0.5 text-[10px] font-bold text-[var(--study-text-soft)] hover:border-[color:var(--orange)]"
            title={language === "ar" ? "حفظ السبورة كصورة PNG" : "Save board as PNG"}
          >
            <Download className="size-3" />
            <span className="hidden sm:inline">PNG</span>
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="cursor-pointer rounded-full p-0.5 text-[var(--study-text-muted)] hover:bg-[var(--study-glass-hover)] hover:text-[var(--study-text)]"
            aria-label={language === "ar" ? "إغلاق الرسمة" : "Close sketch"}
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="relative h-[220px] w-full overflow-hidden">
        <HandwrittenBoardSurface
          ref={surfaceRef}
          layout={layout}
          fraction={fraction}
          isPlaying={fraction < 1}
          isPosterFull={fraction >= 1}
          hideEmbeddedZoomControls
          autoFollow={false}
          onNavigateToPage={onJumpToPage}
        />
      </div>
    </div>
  );
}

interface ClinicalChallengeCardProps {
  challenge: ClinicalChallengePayload;
  language: StudyLanguage;
  onAskCue: (cue: string) => void;
  onJumpToPage?: (page: number) => void;
  onDismiss: () => void;
}

export function ClinicalChallengeCard({
  challenge,
  language,
  onAskCue,
  onJumpToPage,
  onDismiss,
}: ClinicalChallengeCardProps) {
  const [showHint, setShowHint] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);

  const isAr = language === "ar" || language === "mixed";

  return (
    <div
      dir={resolveTextDirection(`${challenge.title} ${challenge.vignette} ${challenge.question}`)}
      className="ascleon-bidi overflow-hidden rounded-2xl border-2 border-amber-500/70 bg-amber-50/95 p-3 text-amber-950 shadow-[var(--study-shadow)] dark:bg-amber-950/40 dark:text-amber-50"
    >
      <div dir="ltr" className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300">
          <HelpCircle className="size-3.5 shrink-0" />
          <span className="truncate">{challenge.title}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {challenge.sourcePage && onJumpToPage && (
            <button
              type="button"
              onClick={() => onJumpToPage(challenge.sourcePage!)}
              className="cursor-pointer rounded-full border border-amber-500/50 bg-white/80 px-2 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-white dark:bg-amber-900/50 dark:text-amber-100"
            >
              p.{challenge.sourcePage}
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            className="cursor-pointer rounded-full p-0.5 text-amber-800/70 hover:bg-amber-200/60 hover:text-amber-950 dark:text-amber-200"
            aria-label="Close case card"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      <BiDiText as="p" className="text-xs leading-relaxed font-medium" text={challenge.vignette} />

      {challenge.clues && challenge.clues.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {challenge.clues.map((clue, idx) => (
            <span
              key={idx}
              className="rounded-full border border-amber-500/40 bg-white/80 px-2 py-0.5 text-[10.5px] font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-100"
            >
              {clue}
            </span>
          ))}
        </div>
      )}

      <div className="mt-2 rounded-xl border border-amber-500/40 bg-white/75 px-2.5 py-2 text-xs font-bold text-amber-950 dark:bg-amber-900/35 dark:text-amber-50">
        <BiDiText text={challenge.question} />
      </div>

      {showHint && challenge.hint && (
        <div className="mt-2 rounded-xl border border-amber-400/60 bg-amber-100/90 px-2.5 py-1.5 text-[11.5px] font-medium text-amber-950 dark:bg-amber-900/60 dark:text-amber-100">
          <BiDiText text={challenge.hint} />
        </div>
      )}

      {showAnswer && challenge.answer && (
        <div className="mt-2 rounded-xl border border-emerald-500/50 bg-emerald-50 px-2.5 py-1.5 text-[11.5px] font-semibold text-emerald-950 dark:bg-emerald-950/60 dark:text-emerald-100">
          <BiDiText text={challenge.answer} />
        </div>
      )}

      <div dir="ltr" className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            if (challenge.hint) {
              setShowHint(true);
            } else {
              onAskCue(
                isAr
                  ? `اديني تلميح صغير للحالة دي "${challenge.title}" من غير ما تقول الإجابة.`
                  : `Give me a short hint for the case "${challenge.title}" without revealing the answer.`
              );
            }
          }}
          className="flex cursor-pointer items-center gap-1 rounded-full border border-amber-500/60 bg-white px-2.5 py-1 text-[10.5px] font-bold text-amber-900 hover:bg-amber-100 dark:bg-amber-900/50 dark:text-amber-100"
        >
          <Lightbulb className="size-3" />
          <span>{isAr ? "تلميح" : "Hint"}</span>
        </button>

        <button
          type="button"
          onClick={() =>
            onAskCue(
              isAr
                ? `مش متأكد — مشّيني خطوة بخطوة في حل حالة "${challenge.title}": ${challenge.question}`
                : `Walk me through "${challenge.title}" step by step: ${challenge.question}`
            )
          }
          className="cursor-pointer rounded-full border border-amber-500/60 bg-white px-2.5 py-1 text-[10.5px] font-bold text-amber-900 hover:bg-amber-100 dark:bg-amber-900/50 dark:text-amber-100"
        >
          {isAr ? "مشّيني خطوة بخطوة" : "Walk me through it"}
        </button>

        <button
          type="button"
          onClick={() => {
            if (challenge.answer) setShowAnswer(true);
            onAskCue(
              isAr
                ? `اشرحلي الإجابة الصح لحالة "${challenge.title}" وليـه هي الصح في جملتين: ${challenge.question}`
                : `Reveal and briefly explain the answer to "${challenge.title}": ${challenge.question}`
            );
          }}
          className="flex cursor-pointer items-center gap-1 rounded-full border border-amber-700 bg-amber-600 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-amber-500"
        >
          <Eye className="size-3" />
          <span>{isAr ? "الإجابة" : "Reveal answer"}</span>
        </button>
      </div>
    </div>
  );
}
