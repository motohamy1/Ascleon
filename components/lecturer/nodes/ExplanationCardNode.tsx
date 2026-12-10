"use client";

import React from "react";
import { BookmarkPlus, Check, FileText, AlertTriangle } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { BiDiText } from "@/components/ui/BiDiText";
import type { LectureOutlineItem, LectureSectionSpec } from "@/types/lecturer";

interface ExplanationCardNodeProps {
  data: {
    sectionIndex: number;
    outlineItem: LectureOutlineItem;
    section?: LectureSectionSpec;
    isActive?: boolean;
    allowAiAnnotations?: boolean;
    sessionId?: string | null;
    onEnableAlwaysAllowAi?: () => void;
    onJumpToSection?: (idx: number) => void;
  };
}

export function ExplanationCardNode({ data }: ExplanationCardNodeProps) {
  const { onNavigateToPage, addAnnotation, weakTopics } = useStudyWorkspace();
  const [pinnedSet, setPinnedSet] = React.useState<Set<number>>(new Set());

  const { outlineItem, section, isActive, allowAiAnnotations, sessionId } = data;
  const matchedWeak = weakTopics.find(
    (w) =>
      outlineItem.title.toLowerCase().includes(w.topicTitle.toLowerCase()) ||
      w.topicTitle.toLowerCase().includes(outlineItem.title.toLowerCase())
  );

  return (
    <div
      className={`w-[380px] rounded-2xl border-2 bg-[var(--study-surface-solid)] p-4 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] transition-all ${
        isActive
          ? "border-[color:var(--orange)] ring-2 ring-[color:var(--orange)]/30"
          : "border-[var(--study-border-strong)] opacity-90"
      }`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="rounded-full bg-[color:var(--orange)]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[color:var(--orange)]">
          Beat {outlineItem.sectionIndex + 1} · {outlineItem.clinicalPhase.replace("_", " ")}
        </span>
        <button
          type="button"
          onClick={() => onNavigateToPage(outlineItem.pageAnchor)}
          className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[11px] font-semibold hover:bg-[var(--study-glass-hover)]"
        >
          <FileText className="size-3 text-[color:var(--orange)]" />
          <span>p. {outlineItem.pageAnchor}</span>
        </button>
      </div>

      <h3
        onClick={() => data.onJumpToSection?.(outlineItem.sectionIndex)}
        className="nodrag mb-2 cursor-pointer text-sm font-bold leading-snug hover:text-[color:var(--orange)]"
      >
        <BiDiText text={outlineItem.title} />
      </h3>

      {matchedWeak && (
        <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-600 dark:text-amber-300">
          <AlertTriangle className="size-3.5 shrink-0" />
          <span>Focus area: {matchedWeak.incorrectCount} prior missed quiz check(s)</span>
        </div>
      )}

      {!section ? (
        <div className="space-y-2 py-2">
          <div className="h-3 w-4/5 animate-pulse rounded bg-[var(--study-surface-muted)]" />
          <div className="h-3 w-3/5 animate-pulse rounded bg-[var(--study-surface-muted)]" />
        </div>
      ) : (
        <div className="nodrag nowheel max-h-[210px] space-y-2 overflow-y-auto pr-1 text-xs leading-relaxed">
          <p className="font-medium text-[var(--study-text)]">
            <BiDiText text={section.explanationCard.summary} />
          </p>
          {section.explanationCard.bullets.length > 0 && (
            <ul className="list-disc space-y-1 pl-4 text-[var(--study-text-soft)]">
              {section.explanationCard.bullets.map((b, idx) => (
                <li key={idx}>
                  <BiDiText text={b} />
                </li>
              ))}
            </ul>
          )}

          {!allowAiAnnotations &&
            section.highYieldSuggestions &&
            section.highYieldSuggestions.length > 0 && (
              <div className="mt-2 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-2">
                <div className="mb-1 text-[10px] font-bold uppercase text-[color:var(--orange)]">
                  High-Yield Reminder (p. {section.highYieldSuggestions[0].pageNumber})
                </div>
                <p className="mb-2 text-[11px] text-[var(--study-text-soft)]">
                  {section.highYieldSuggestions[0].noteText}
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {section.highYieldSuggestions.map((s, idx) => (
                    <button
                      key={idx}
                      type="button"
                      disabled={pinnedSet.has(idx)}
                      onClick={() => {
                        setPinnedSet((prev) => new Set(prev).add(idx));
                        void addAnnotation({
                          anchorType: "pdf_page",
                          pageNumber: s.pageNumber,
                          quote: s.quote,
                          content: s.noteText,
                          author: "ai",
                          lectureSessionId: sessionId || undefined,
                        });
                      }}
                      className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-2 py-0.5 text-[10px] font-bold hover:bg-[var(--study-glass-hover)] disabled:opacity-60"
                    >
                      {pinnedSet.has(idx) ? (
                        <Check className="size-3 text-emerald-500" />
                      ) : (
                        <BookmarkPlus className="size-3 text-[color:var(--orange)]" />
                      )}
                      <span>{pinnedSet.has(idx) ? "Pinned" : `Pin note #${idx + 1}`}</span>
                    </button>
                  ))}
                  {data.onEnableAlwaysAllowAi && (
                    <button
                      type="button"
                      onClick={data.onEnableAlwaysAllowAi}
                      className="cursor-pointer rounded-full bg-[color:var(--orange)]/15 px-2 py-0.5 text-[10px] font-bold text-[color:var(--orange)] hover:bg-[color:var(--orange)]/25"
                    >
                      Always allow AI notes
                    </button>
                  )}
                </div>
              </div>
            )}
        </div>
      )}
    </div>
  );
}
