"use client";

import React from "react";
import { Handle, Position } from "@xyflow/react";
import { AlertTriangle, Lightbulb, Sparkles } from "lucide-react";
import { BiDiText } from "@/components/ui/BiDiText";
import type { ThoughtWidgetSpec } from "@/types/lecturer";

interface ThoughtBubbleNodeProps {
  data: {
    sectionIndex: number;
    thought: ThoughtWidgetSpec;
    isActive?: boolean;
  };
}

export function ThoughtBubbleNode({ data }: ThoughtBubbleNodeProps) {
  const { thought, isActive } = data;

  const toneStyles =
    thought.tone === "trap"
      ? {
          border: "border-rose-500/60",
          badge: "bg-rose-500/15 text-rose-600 dark:text-rose-300",
          dot: "bg-rose-500/50",
          Icon: AlertTriangle,
          title: "Exam Trap",
        }
      : thought.tone === "pearl"
        ? {
            border: "border-emerald-500/60",
            badge: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
            dot: "bg-emerald-500/50",
            Icon: Sparkles,
            title: "Clinical Pearl",
          }
        : {
            border: "border-amber-500/60",
            badge: "bg-amber-500/15 text-amber-600 dark:text-amber-300",
            dot: "bg-amber-500/50",
            Icon: Lightbulb,
            title: "Professor Intuition",
          };

  const { Icon } = toneStyles;

  return (
    <div className="relative w-[340px] pb-5">
      <Handle type="target" position={Position.Bottom} className="!opacity-0" />
      <div
        className={`rounded-3xl border-2 bg-[var(--study-surface-solid)]/95 p-3.5 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] backdrop-blur-md transition-all duration-300 ${
          toneStyles.border
        } ${
          isActive
            ? "scale-100 opacity-100 ring-2 ring-[color:var(--orange)]/25"
            : "scale-[0.98] opacity-85"
        }`}
      >
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${toneStyles.badge}`}
          >
            <Icon className="size-3" />
            <span>{thought.label || toneStyles.title}</span>
          </span>
          <span className="text-[10px] font-semibold text-[var(--study-text-muted)]">
            Dr. Ascleon Thought
          </span>
        </div>
        <p className="text-[14px] font-medium leading-relaxed text-[var(--study-text)]">
          <BiDiText text={thought.insight} />
        </p>
      </div>
      <div className="pointer-events-none absolute bottom-0 left-10 flex flex-col items-center gap-1">
        <span className={`size-2.5 rounded-full ${toneStyles.dot}`} />
        <span className={`size-1.5 rounded-full ${toneStyles.dot}`} />
      </div>
    </div>
  );
}
