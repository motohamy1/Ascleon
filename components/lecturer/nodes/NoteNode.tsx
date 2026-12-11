"use client";

import React from "react";
import { Handle, Position } from "@xyflow/react";
import { Bot, StickyNote, Undo2 } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import type { StudyAnnotationRecord } from "@/types/lecturer";

interface NoteNodeProps {
  data: {
    annotation: StudyAnnotationRecord;
  };
}

export function NoteNode({ data }: NoteNodeProps) {
  const { dismissAnnotation, onNavigateToPage } = useStudyWorkspace();
  const { annotation } = data;
  const isAi = annotation.author === "ai";

  return (
    <div className="nodrag nowheel w-[230px] rounded-2xl border-2 border-amber-400/60 bg-amber-50/95 p-3 text-zinc-900 shadow-md dark:bg-amber-950/80 dark:text-amber-50">
      <Handle type="target" position={Position.Bottom} className="!opacity-0" />
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">
          {isAi ? <Bot className="size-3" /> : <StickyNote className="size-3" />}
          <span>{isAi ? "AI Pin" : "Note"}</span>
          {annotation.pageNumber ? `· p.${annotation.pageNumber}` : ""}
        </span>
        <button
          type="button"
          onClick={() => void dismissAnnotation(annotation._id)}
          title="Undo / Remove note"
          className="cursor-pointer rounded-full p-1 text-zinc-600 hover:bg-black/10 dark:text-amber-200"
        >
          <Undo2 className="size-3" />
        </button>
      </div>

      {annotation.quote && (
        <p className="mb-1.5 border-l-2 border-amber-500 pl-2 text-[10px] italic opacity-80">
          &ldquo;{annotation.quote.slice(0, 100)}&rdquo;
        </p>
      )}
      <p className="text-[11px] leading-snug">{annotation.content}</p>
      {annotation.pageNumber && (
        <button
          type="button"
          onClick={() => onNavigateToPage(annotation.pageNumber!)}
          className="mt-1.5 cursor-pointer text-[10px] font-semibold underline opacity-80 hover:opacity-100"
        >
          Jump to p. {annotation.pageNumber}
        </button>
      )}
    </div>
  );
}
