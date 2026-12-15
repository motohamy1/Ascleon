"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Handle, Position } from "@xyflow/react";
import { Box, Eye, EyeOff, PenTool, RotateCcw, StickyNote } from "lucide-react";
import { BiDiText } from "@/components/ui/BiDiText";
import type { LabSceneDescriptor, LessonSection } from "@/types/lesson-board";
import type { LiveCanvasArtifact } from "@/types/lecturer";

const LabScene3D = dynamic(
  () => import("@/components/board/lab/LabScene3D").then((m) => m.LabScene3D),
  { ssr: false }
);

interface Anatomy3DNodeProps {
  data: {
    artifact: LiveCanvasArtifact;
    isActive?: boolean;
    onAddNote?: (artifact: LiveCanvasArtifact) => void;
    onReexplain?: (artifact: LiveCanvasArtifact) => void;
    onSummarizeWhiteboard?: (opts: { artifact: LiveCanvasArtifact }) => void;
  };
}

function buildSceneDescriptor(organKey: string, title: string): LabSceneDescriptor {
  const k = organKey.toLowerCase();
  if (k.includes("heart") || k.includes("card")) {
    return { tier: "anatomy-rig", title, model: "heart", cam: "iso" };
  }
  if (k.includes("lung") || k.includes("pulm") || k.includes("resp")) {
    return { tier: "anatomy-rig", title, model: "lung", cam: "front" };
  }
  if (k.includes("brain") || k.includes("neuro") || k.includes("cereb")) {
    return { tier: "anatomy-rig", title, model: "brain", cam: "iso" };
  }
  if (k.includes("kidney") || k.includes("renal") || k.includes("nephr")) {
    return { tier: "anatomy-rig", title, model: "nephron", cam: "iso" };
  }
  if (k.includes("eye") || k.includes("retina") || k.includes("optic")) {
    return { tier: "anatomy-rig", title, model: "eye", cam: "iso" };
  }
  if (k.includes("spine") || k.includes("vertebr")) {
    return { tier: "anatomy-rig", title, model: "spine", cam: "iso" };
  }
  if (k.includes("pancreas") || k.includes("gland") || k.includes("islet")) {
    return { tier: "procedural-3d", title, blueprint: "glandular-acinus", cam: "iso" };
  }
  if (k.includes("vessel") || k.includes("vascular") || k.includes("arter")) {
    return { tier: "procedural-3d", title, blueprint: "vessel-flow", cam: "iso" };
  }
  if (k.includes("cell") || k.includes("receptor") || k.includes("insulin")) {
    return { tier: "procedural-3d", title, blueprint: "receptor-membrane", cam: "iso" };
  }
  return { tier: "procedural-3d", title, blueprint: "compartment-exchange", cam: "iso" };
}

export function Anatomy3DNode({ data }: Anatomy3DNodeProps) {
  const { artifact, isActive } = data;
  const organKey = artifact.anatomy3dSpec?.organKey || "heart";
  const [userPinned3D, setUserPinned3D] = useState(false);

  useEffect(() => {
    if (!isActive) {
      setUserPinned3D(false);
    }
  }, [isActive]);

  const shouldRenderLive = Boolean(isActive || userPinned3D);

  const scene = useMemo(
    () => buildSceneDescriptor(organKey, artifact.title),
    [organKey, artifact.title]
  );

  const section = useMemo<LessonSection>(
    () => ({
      id: artifact.id,
      title: artifact.title,
      kind: "mechanism",
      nodes: [],
      script: [],
      ops: [],
    }),
    [artifact.id, artifact.title]
  );

  return (
    <div
      className={`w-[380px] rounded-2xl border-2 bg-[var(--study-surface-solid)] p-3 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] ${
        isActive
          ? "border-[color:var(--orange)] ring-2 ring-[color:var(--orange)]/30"
          : "border-[var(--study-border-strong)]"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-0 !bg-[color:var(--orange)]"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-0 !bg-[color:var(--orange)]"
      />
      <Handle type="source" position={Position.Top} id="top" className="!opacity-0" />
      <Handle type="source" position={Position.Bottom} id="bottom" className="!opacity-0" />

      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--orange)]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[color:var(--orange)]">
          <Box className="size-3" />
          <span>3D Interactive Model · {organKey}</span>
        </span>
        <div className="flex items-center gap-1">
          {data.onReexplain && (
            <button
              type="button"
              onClick={() => data.onReexplain?.(artifact)}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Ask Dr. Ascleon to re-explain this 3D structure"
            >
              <RotateCcw className="size-2.5 text-[color:var(--orange)]" />
            </button>
          )}
          {data.onSummarizeWhiteboard && (
            <button
              type="button"
              onClick={() => data.onSummarizeWhiteboard?.({ artifact })}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Summarize onto Whiteboard"
            >
              <PenTool className="size-2.5 text-[color:var(--orange)]" />
            </button>
          )}
          {data.onAddNote && (
            <button
              type="button"
              onClick={() => data.onAddNote?.(artifact)}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              title="Pin a note on this 3D model"
            >
              <StickyNote className="size-3 text-[color:var(--orange)]" />
              <span>Note</span>
            </button>
          )}
          {!isActive && (
            <button
              type="button"
              onClick={() => setUserPinned3D((prev) => !prev)}
              className="nodrag flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-2 py-0.5 text-[10px] font-bold hover:bg-[var(--study-glass-hover)]"
            >
              {userPinned3D ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
              <span>{userPinned3D ? "Pause 3D" : "Interact 3D"}</span>
            </button>
          )}
        </div>
      </div>

      <h3 className="mb-2 text-sm font-bold leading-snug">
        <BiDiText text={artifact.title} />
      </h3>

      {shouldRenderLive ? (
        <div className="nodrag nowheel h-[220px] w-full overflow-hidden rounded-xl border border-[var(--study-border)] bg-[#0c0d12]">
          <LabScene3D scene={scene} section={section} links={[]} />
        </div>
      ) : (
        <div className="flex h-[150px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--study-border)] bg-[var(--study-surface-muted)] p-4 text-center text-xs text-[var(--study-text-soft)]">
          <Box className="size-6 text-[color:var(--orange)]" />
          <span>Interactive 3D view paused offscreen to save GPU memory.</span>
          <button
            type="button"
            onClick={() => setUserPinned3D(true)}
            className="nodrag cursor-pointer rounded-full bg-[color:var(--orange)] px-3 py-1 text-[11px] font-bold text-[color:var(--ink)]"
          >
            Interact 3D
          </button>
        </div>
      )}

      {artifact.caption && (
        <p className="mt-2 text-xs leading-relaxed text-[var(--study-text-soft)]">
          <BiDiText text={artifact.caption} />
        </p>
      )}
    </div>
  );
}
