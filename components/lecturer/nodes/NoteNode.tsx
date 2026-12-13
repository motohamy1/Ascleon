"use client";

import React, { useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { Bot, Check, Pencil, StickyNote, Undo2, X } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { BiDiText } from "@/components/ui/BiDiText";
import type { StudyAnnotationRecord } from "@/types/lecturer";

interface NoteNodeProps {
  data: {
    annotation: StudyAnnotationRecord;
  };
}

export function NoteNode({ data }: NoteNodeProps) {
  const { savingNotes, dismissAnnotation, updateAnnotation, onNavigateToPage } = useStudyWorkspace();
  const { annotation } = data;
  const isSaving = savingNotes.has(annotation._id);
  const isAi = annotation.author === "ai";
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(annotation.content);

  const handleSave = () => {
    const clean = draft.trim();
    if (!clean) return;
    void updateAnnotation(annotation._id, clean);
    setIsEditing(false);
  };

  return (
    <div className="w-[260px] [overflow-wrap:anywhere] rounded-2xl border-2 border-amber-400/60 bg-amber-50/95 p-3 text-zinc-900 shadow-md dark:bg-amber-950/85 dark:text-amber-50">
      <Handle type="target" position={Position.Bottom} className="!opacity-0" />
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">
          {isAi ? <Bot className="size-3" /> : <StickyNote className="size-3" />}
          <span>{isAi ? "AI Pin" : "Note"}</span>
          {annotation.pageNumber ? `· p.${annotation.pageNumber}` : ""}
        </span>
        <div className="nodrag flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              setDraft(annotation.content);
              setIsEditing((prev) => !prev);
            }}
            disabled={isSaving}
            title="Edit note"
            className="cursor-pointer rounded-full p-1 text-zinc-600 hover:bg-black/10 dark:text-amber-200"
          >
            <Pencil className="size-3" />
          </button>
          <button
            type="button"
            onClick={() => void dismissAnnotation(annotation._id)}
            disabled={isSaving}
            title="Undo / Remove note"
            className="cursor-pointer rounded-full p-1 text-zinc-600 hover:bg-black/10 dark:text-amber-200"
          >
            <Undo2 className="size-3" />
          </button>
        </div>
      </div>

      {annotation.quote && (
        <p className="mb-1.5 border-l-2 border-amber-500 pl-2 text-[10px] italic opacity-80">
          &ldquo;{annotation.quote.slice(0, 100)}&rdquo;
        </p>
      )}

      {isEditing ? (
        <div className="nodrag nopan nowheel space-y-1.5">
          <textarea
            disabled={isSaving}
            autoFocus
            aria-label="Edit note text"
            rows={4}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full resize-none rounded-lg border border-amber-400/70 bg-white/90 p-1.5 text-[11px] text-zinc-900 outline-none dark:bg-zinc-900 dark:text-amber-50"
          />
          <div className="flex justify-end gap-1">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="flex cursor-pointer items-center gap-0.5 rounded-full border border-zinc-400/50 px-2 py-0.5 text-[10px] font-semibold"
            >
              <X className="size-2.5" />
              <span>Cancel</span>
            </button>
            <button
              type="button"
              disabled={isSaving || !draft.trim()}
              onClick={handleSave}
              className="flex cursor-pointer items-center gap-0.5 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-zinc-950"
            >
              <Check className="size-2.5" />
              <span>Save</span>
            </button>
          </div>
        </div>
      ) : (
        <p className="nodrag nopan nowheel max-h-64 select-text overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed">
          <BiDiText text={annotation.content} />
        </p>
      )}

      {annotation.pageNumber && (
        <button
          type="button"
          onClick={() => onNavigateToPage(annotation.pageNumber!)}
          className="nodrag mt-1.5 cursor-pointer text-[10px] font-semibold underline opacity-80 hover:opacity-100"
        >
          Jump to p. {annotation.pageNumber}
        </button>
      )}
    </div>
  );
}
