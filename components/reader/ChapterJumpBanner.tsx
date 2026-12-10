"use client";

import React from "react";
import { Compass, X } from "lucide-react";

interface ChapterJumpBannerProps {
  currentPage: number;
  activeScope: { startPage: number; endPage: number; topicTitle?: string };
  onSwitchToCurrentPage: () => void;
  onDismiss: () => void;
}

export function ChapterJumpBanner({
  currentPage,
  activeScope,
  onSwitchToCurrentPage,
  onDismiss,
}: ChapterJumpBannerProps) {
  return (
    <div className="mx-3 mt-2 flex items-center justify-between gap-2 rounded-2xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] px-3 py-2 text-xs text-[var(--study-text)] shadow-[var(--study-shadow)] backdrop-blur-xl">
      <div className="flex items-center gap-2 min-w-0">
        <Compass className="size-4 shrink-0 text-[color:var(--orange)]" />
        <span className="truncate">
          Viewing p. {currentPage} (outside lecture pp. {activeScope.startPage}-
          {activeScope.endPage})
        </span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onSwitchToCurrentPage}
          className="cursor-pointer rounded-full bg-[color:var(--orange)] px-2.5 py-1 text-[11px] font-bold text-[color:var(--ink)] transition-opacity hover:opacity-90"
        >
          Switch lecture here
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss chapter jump banner"
          className="cursor-pointer rounded-full p-1 text-[var(--study-text-muted)] hover:bg-[var(--study-glass-hover)] hover:text-[var(--study-text)]"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
