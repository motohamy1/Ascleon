"use client";

import React from "react";
import { AlertCircle, BookOpen, CornerDownLeft, EyeOff, FileText, Link2 } from "lucide-react";
import { BiDiText } from "@/components/ui/BiDiText";
import type { PdfNavigationIntent } from "@/lib/lecturer/professor/evidence";

export interface ProfessorSourceProps {
  intent: PdfNavigationIntent;
  syncPdfPages: boolean;
  pdfOwnedByUser: boolean;
  highlightApplied: boolean;
  currentPdfPage: number;
  onJumpToPage: (page: number) => void;
  onReturnToProfessorSource: () => void;
  onTogglePdfSync: () => void;
}

export function ProfessorSource({
  intent,
  syncPdfPages,
  pdfOwnedByUser,
  highlightApplied,
  currentPdfPage,
  onJumpToPage,
  onReturnToProfessorSource,
  onTogglePdfSync,
}: ProfessorSourceProps) {
  const showPrintedLabel =
    intent.printedPage &&
    intent.targetPage !== null &&
    intent.printedPage.trim() !== String(intent.targetPage);

  return (
    <div
      data-professor-source="true"
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--study-border)] bg-[var(--study-surface-solid)]/95 px-3.5 py-2 text-[var(--study-text)] backdrop-blur-sm"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {intent.evidenceStatus === "verified" && intent.targetPage !== null ? (
          <>
            <button
              type="button"
              onClick={() => onJumpToPage(intent.targetPage!)}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[color:var(--orange)]/50 bg-[color:var(--orange)]/12 px-2.5 py-0.5 text-sm font-bold text-[color:var(--orange)] transition hover:bg-[color:var(--orange)]/20"
            >
              <BookOpen className="size-3.5" />
              <span>
                p. {intent.targetPage}
                {showPrintedLabel ? ` (Printed p. ${intent.printedPage})` : ""}
              </span>
            </button>

            {intent.quote && (
              <span
                className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--study-text-soft)]"
                title={intent.quote}
              >
                &ldquo;
                <BiDiText text={intent.quote} />
                &rdquo;
              </span>
            )}

            {!highlightApplied && intent.quote && (
              <span className="shrink-0 rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-2 py-0.5 text-sm font-medium text-[var(--study-text-muted)]">
                Excerpt shown
              </span>
            )}
          </>
        ) : intent.evidenceStatus === "ambiguous" ? (
          <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--study-text-soft)]">
            <AlertCircle className="size-4 shrink-0 text-amber-500" />
            <span>
              Multiple source matches (
              {intent.candidatePages.map((p) => `p. ${p}`).join(", ")}) — manual view preserved
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {intent.candidatePages.map((page) => (
                <button
                  key={page}
                  type="button"
                  onClick={() => onJumpToPage(page)}
                  className="cursor-pointer rounded-full border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] px-2.5 py-0.5 text-sm font-semibold text-[var(--study-text)] hover:border-[color:var(--orange)]"
                >
                  p. {page}
                </button>
              ))}
            </div>
          </div>
        ) : intent.evidenceStatus === "unverified" ? (
          <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--study-text-muted)]">
            <AlertCircle className="size-4 shrink-0 text-amber-500" />
            <span>Highlight unavailable for this point</span>
            {intent.anchorPage != null && (
              <button
                type="button"
                onClick={() => onJumpToPage(intent.anchorPage!)}
                className="cursor-pointer rounded-full border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] px-2.5 py-0.5 text-sm font-semibold text-[var(--study-text)] hover:border-[color:var(--orange)]"
              >
                Beat p. {intent.anchorPage}
              </button>
            )}
          </div>
        ) : intent.targetPage !== null ? (
          <button
            type="button"
            onClick={() => onJumpToPage(intent.targetPage!)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-2.5 py-0.5 text-sm font-semibold text-[var(--study-text-soft)] hover:border-[color:var(--orange)] hover:text-[var(--study-text)]"
          >
            <FileText className="size-3.5 text-[color:var(--orange)]" />
            <span>Reference: p. {intent.targetPage}</span>
          </button>
        ) : (
          <span className="flex items-center gap-1.5 text-sm text-[var(--study-text-muted)]">
            <Link2 className="size-3.5" />
            <span>Source page p. {currentPdfPage}</span>
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {!syncPdfPages && intent.targetPage !== null && intent.evidenceStatus === "verified" && (
          <button
            type="button"
            onClick={() => onJumpToPage(intent.targetPage!)}
            className="cursor-pointer rounded-full border border-[var(--study-border-strong)] px-2.5 py-0.5 text-sm font-semibold text-[var(--study-text)] hover:border-[color:var(--orange)]"
          >
            Open p. {intent.targetPage}
          </button>
        )}

        {syncPdfPages && pdfOwnedByUser && intent.targetPage !== null && intent.evidenceStatus === "verified" && (
          <button
            type="button"
            onClick={onReturnToProfessorSource}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-3 py-0.5 text-sm font-bold text-[color:var(--ink)] transition hover:brightness-105"
          >
            <CornerDownLeft className="size-3.5" />
            <span>Return to p. {intent.targetPage}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onTogglePdfSync}
          aria-pressed={syncPdfPages}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2.5 py-0.5 text-sm font-medium text-[var(--study-text-soft)] hover:border-[color:var(--orange)] hover:text-[var(--study-text)]"
          title={syncPdfPages ? "Pause automatic PDF page sync" : "Enable automatic PDF page sync"}
        >
          {syncPdfPages ? <Link2 className="size-3.5" /> : <EyeOff className="size-3.5" />}
          <span>{syncPdfPages ? "Sync On" : "Sync Off"}</span>
        </button>
      </div>
    </div>
  );
}
