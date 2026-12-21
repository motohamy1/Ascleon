"use client";

import React, { useEffect, useRef } from "react";
import { useNodesInitialized, useReactFlow } from "@xyflow/react";
import { Video } from "lucide-react";
import { computeCameraTargetForShot } from "@/lib/lecturer/spatial-stage";
import type { CameraShotKind } from "@/types/lecturer";

interface VirtualCameraRigProps {
  shot: CameraShotKind;
  sectionIndex: number;
  totalBeats: number;
  hasThought: boolean;
  hasQuiz: boolean;
  hasExhibit?: boolean;
  isOverview: boolean;
  isFreeRoam: boolean;
  onResumeFollow: () => void;
}

export function VirtualCameraRig({
  shot,
  sectionIndex,
  totalBeats,
  hasThought,
  hasQuiz,
  hasExhibit = false,
  isOverview,
  isFreeRoam,
  onResumeFollow,
}: VirtualCameraRigProps) {
  const { setCenter } = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const lastCameraKeyRef = useRef<string>("");
  const hasCenteredOnceRef = useRef<boolean>(false);

  const effectiveShot: CameraShotKind = isOverview ? "journey_overview" : shot;

  useEffect(() => {
    if (isFreeRoam) {
      lastCameraKeyRef.current = "";
      return;
    }

    if (!nodesInitialized || totalBeats <= 0) {
      return;
    }

    const key = `${effectiveShot}:${sectionIndex}:${totalBeats}:${hasThought}:${hasQuiz}:${hasExhibit}`;
    if (lastCameraKeyRef.current === key) return;
    lastCameraKeyRef.current = key;

    const target = computeCameraTargetForShot({
      shot: effectiveShot,
      sectionIndex,
      totalBeats,
      hasThought,
      hasQuiz,
      hasExhibit,
    });

    const isInitialMove = !hasCenteredOnceRef.current;
    hasCenteredOnceRef.current = true;

    const rafId = window.requestAnimationFrame(() => {
      void setCenter(target.x, target.y, {
        zoom: target.zoom,
        duration: isInitialMove ? 0 : 750,
      });
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [
    effectiveShot,
    sectionIndex,
    totalBeats,
    hasThought,
    hasQuiz,
    hasExhibit,
    isFreeRoam,
    nodesInitialized,
    setCenter,
  ]);

  if (!isFreeRoam) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center">
      <button
        type="button"
        onClick={onResumeFollow}
        className="pointer-events-auto flex cursor-pointer items-center gap-2 rounded-full border border-[color:var(--orange)]/60 bg-[var(--study-surface-solid)]/95 px-4 py-1.5 text-xs font-bold text-[var(--study-text)] shadow-[var(--study-shadow-lg)] backdrop-blur-md transition hover:scale-[1.02] hover:border-[color:var(--orange)]"
      >
        <Video className="size-3.5 text-[color:var(--orange)]" />
        <span>Follow Dr. Ascleon</span>
      </button>
    </div>
  );
}
