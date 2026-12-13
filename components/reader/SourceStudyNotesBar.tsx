"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { BiDiText } from "@/components/ui/BiDiText";

export function SourceStudyNotesBar() {
  const {
    currentPage,
    annotations,
    savingNotes,
    failedNotes,
    retryNote,
    addAnnotation,
    updateAnnotation,
    dismissAnnotation,
    onNavigateToPage,
    activeLectureSessionId,
  } = useStudyWorkspace();

  const [isOpen, setIsOpen] = useState(false);
  const [viewTab, setViewTab] = useState<"page" | "all">("page");
  const [draftPage, setDraftPage] = useState(currentPage);
  const [isAdding, setIsAdding] = useState(false);
  const [newDraft, setNewDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [pulseAi, setPulseAi] = useState(false);

  const visibleNotes = useMemo(
    () => annotations.filter((a) => !a.dismissed),
    [annotations]
  );

  const pageNotes = useMemo(
    () => visibleNotes.filter((a) => a.pageNumber === currentPage),
    [visibleNotes, currentPage]
  );

  const aiPageCount = useMemo(
    () => pageNotes.filter((a) => a.author === "ai").length,
    [pageNotes]
  );

  // Highlight and auto-reveal briefly when Dr. Ascleon pins a new AI note
  const prevAiCountRef = useRef(visibleNotes.filter((a) => a.author === "ai").length);
  useEffect(() => {
    const nextAiTotal = visibleNotes.filter((a) => a.author === "ai").length;
    if (nextAiTotal > prevAiCountRef.current) {
      const showT = window.setTimeout(() => {
        setPulseAi(true);
        setViewTab(visibleNotes.find(n => n.author === "ai")?.pageNumber === currentPage ? "page" : "all");
        setIsOpen(true);
      }, 0);
      const clearT = window.setTimeout(() => {
        setPulseAi(false);
      }, 4000);
      prevAiCountRef.current = nextAiTotal;
      return () => {
        window.clearTimeout(showT);
        window.clearTimeout(clearT);
      };
    }
    prevAiCountRef.current = nextAiTotal;
  }, [visibleNotes, currentPage]);

  const displayedNotes = viewTab === "page" ? pageNotes : visibleNotes;

  if (visibleNotes.length === 0 && !isOpen && !isAdding) {
    return (
      <div className="mx-3 mt-1.5 flex shrink-0 items-center justify-between rounded-xl border border-[var(--study-border)] bg-[var(--study-surface)] px-3 py-1 text-[11px] text-[var(--study-text-soft)]">
        <span className="flex items-center gap-1.5 font-semibold">
          <StickyNote className="size-3.5 text-[color:var(--orange)]" />
          <span>Source Notes · p. {currentPage}</span>
        </span>
        <button
          type="button"
          onClick={() => {
            if (!isAdding) setDraftPage(currentPage);
            setIsAdding(true);
            setIsOpen(true);
          }}
          className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--study-text)] hover:border-[color:var(--orange)]"
        >
          <Plus className="size-3 text-[color:var(--orange)]" />
          <span>Add Note</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className={`mx-3 mt-1.5 shrink-0 rounded-xl border bg-[var(--study-surface-solid)]/95 text-[11px] text-[var(--study-text)] shadow-xs transition-all ${
        pulseAi
          ? "border-[color:var(--orange)] ring-2 ring-[color:var(--orange)]/25"
          : "border-[var(--study-border-strong)]"
      }`}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-1.5">
        <button
          type="button"
          onClick={() => setIsOpen((p) => !p)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left font-bold"
        >
          <StickyNote className="size-3.5 shrink-0 text-[color:var(--orange)]" />
          <span className="truncate">
            Page {currentPage} Notes · {pageNotes.length}
          </span>
          {aiPageCount > 0 && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[color:var(--orange)]/15 px-2 py-0.5 text-[9.5px] font-bold text-[color:var(--orange)]">
              <Bot className="size-2.5" />
              <span>{aiPageCount} AI</span>
            </span>
          )}
          {visibleNotes.length > pageNotes.length && (
            <span className="hidden text-[10px] font-medium text-[var(--study-text-muted)] sm:inline">
              ({visibleNotes.length} total)
            </span>
          )}
          {isOpen ? (
            <ChevronUp className="size-3.5 shrink-0 opacity-70" />
          ) : (
            <ChevronDown className="size-3.5 shrink-0 opacity-70" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (!isAdding) setDraftPage(currentPage);
            setIsAdding(true);
            setIsOpen(true);
          }}
          className="flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[color:var(--orange)] px-2.5 py-0.5 text-[10px] font-bold text-[color:var(--ink)]"
        >
          <Plus className="size-3" />
          <span>Add Note</span>
        </button>
      </div>

      {isOpen && (
        <div className="border-t border-[var(--study-border)] px-3 py-2 space-y-2">
          <div className="flex items-center gap-1.5 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => setViewTab("page")}
              className={`cursor-pointer rounded-full px-2.5 py-0.5 ${
                viewTab === "page"
                  ? "bg-[color:var(--orange)] text-[color:var(--ink)]"
                  : "border border-[var(--study-border)] text-[var(--study-text-soft)]"
              }`}
            >
              This Page ({pageNotes.length})
            </button>
            <button
              type="button"
              onClick={() => setViewTab("all")}
              className={`cursor-pointer rounded-full px-2.5 py-0.5 ${
                viewTab === "all"
                  ? "bg-[color:var(--orange)] text-[color:var(--ink)]"
                  : "border border-[var(--study-border)] text-[var(--study-text-soft)]"
              }`}
            >
              All Pages ({visibleNotes.length})
            </button>
          </div>

          {isAdding && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = newDraft.trim();
                if (!clean) return;
                if (draftPage !== currentPage) setViewTab("all");
                setNewDraft("");
                setIsAdding(false);
                void addAnnotation({
                  anchorType: "pdf_page",
                  pageNumber: draftPage,
                  content: clean,
                  author: "user",
                  lectureSessionId: activeLectureSessionId || undefined,
                });
              }}
              className="flex items-start gap-1.5 rounded-xl border border-[color:var(--orange)] bg-[var(--study-surface-muted)] p-2"
            >
              <textarea
                autoFocus
                maxLength={4000}
                rows={2}
                value={newDraft}
                onChange={(e) => setNewDraft(e.target.value)}
                placeholder={`Write a note on Source Page ${draftPage}...`}
                className="flex-1 resize-none bg-transparent text-[11px] outline-none"
              />
              <div className="flex flex-col gap-1">
                <button
                  type="submit"
                  className="cursor-pointer rounded-lg bg-[color:var(--orange)] px-2 py-1 text-[10px] font-bold text-[color:var(--ink)]"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setIsAdding(false)}
                  className="cursor-pointer rounded-lg border border-[var(--study-border)] px-2 py-0.5 text-[10px]"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {displayedNotes.length === 0 ? (
            <div className="py-2 text-center text-[11px] text-[var(--study-text-muted)]">
              No notes pinned on Page {currentPage} yet.
            </div>
          ) : (
            <div className="max-h-[150px] space-y-1.5 overflow-y-auto pr-1">
              {displayedNotes.map((ann) => {
                const isSaving = savingNotes.has(ann._id);
                const isAi = ann.author === "ai";
                const isEditing = editingId === ann._id;
                return (
                  <div
                    key={ann._id}
                    className={`rounded-xl border p-2 ${
                      isAi
                        ? "border-[color:var(--orange)]/40 bg-[color:var(--orange)]/8"
                        : "border-amber-400/40 bg-amber-500/8"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-[var(--study-text-muted)]">
                        {isAi ? (
                          <Bot className="size-3 text-[color:var(--orange)]" />
                        ) : (
                          <StickyNote className="size-3 text-amber-500" />
                        )}
                        <span>{isAi ? "Dr. Ascleon Note" : "My Note"}</span>
                        {ann.pageNumber && (
                          <button
                            type="button"
                            onClick={() => onNavigateToPage(ann.pageNumber!)}
                            className="cursor-pointer underline hover:text-[color:var(--orange)]"
                          >
                            p. {ann.pageNumber}
                          </button>
                        )}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(ann._id);
                            setEditDraft(ann.content);
                          }}
                          className="cursor-pointer rounded p-0.5 opacity-70 hover:opacity-100"
                          disabled={isSaving}
                          title="Edit note"
                        >
                          <Pencil className="size-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void dismissAnnotation(ann._id)}
                          className="cursor-pointer rounded p-0.5 opacity-70 hover:text-rose-500 hover:opacity-100"
                          disabled={isSaving}
                          title="Delete note"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>
                    </div>

                    {failedNotes.includes(ann._id) ? (
                      <div role="alert" className="text-xs text-rose-600">Not saved · kept in this tab. <button type="button" className="underline" onClick={() => retryNote(ann._id)}>Retry</button></div>
                    ) : isSaving && <span role="status">Saving…</span>}
                    {ann.quote && (
                      <div className="mb-1 border-l-2 border-[color:var(--orange)] pl-1.5 text-[10px] italic opacity-75">
                        &ldquo;{ann.quote.slice(0, 90)}&rdquo;
                      </div>
                    )}

                    {isEditing ? (
                      <div className="space-y-1">
                        <textarea
                          disabled={isSaving}
                          maxLength={4000}
                          rows={2}
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          className="w-full resize-none rounded-lg border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] p-1.5 text-[11px] outline-none"
                        />
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="flex cursor-pointer items-center gap-0.5 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px]"
                          >
                            <X className="size-2.5" />
                            <span>Cancel</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => {
                              if (editDraft.trim()) {
                                void updateAnnotation(ann._id, editDraft);
                                setEditingId(null);
                              }
                            }}
                            className="flex cursor-pointer items-center gap-0.5 rounded-full bg-[color:var(--orange)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--ink)]"
                          >
                            <Check className="size-2.5" />
                            <span>Save</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] leading-snug">
                        <BiDiText text={ann.content} />
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
