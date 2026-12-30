"use client";

import React, { useEffect, useRef } from "react";
import { useNodesInitialized, useReactFlow } from "@xyflow/react";
import { Video } from "lucide-react";
import { computeCameraTargetForShot } from "@/lib/lecturer/spatial-stage";
import type { CameraShotKind } from "@/types/lecturer";

interface VirtualCameraRigProps {
  shot: CameraShotKind;
  focusTarget?: string | null;
  sectionIndex: number;
  totalBeats: number;
  hasThought?: boolean;
  hasQuiz?: boolean;
  hasExhibit?: boolean;
  isOverview: boolean;
  isFreeRoam: boolean;
  isPaused?: boolean;
  onResumeFollow: () => void;
}

export function VirtualCameraRig({
  shot,
  focusTarget = null,
  sectionIndex,
  totalBeats,
  hasThought = false,
  hasQuiz = false,
  hasExhibit = false,
  isOverview,
  isFreeRoam,
  isPaused = false,
  onResumeFollow,
}: VirtualCameraRigProps) {
  const { setCenter, fitBounds, getInternalNode, getNodes } = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const lastCameraKeyRef = useRef<string>("");
  const lastSectionRef = useRef<number>(-1);
  const hasCenteredOnceRef = useRef<boolean>(false);

  const effectiveShot: CameraShotKind = isOverview ? "journey_overview" : shot;

  useEffect(() => {
    if (isFreeRoam) {
      lastCameraKeyRef.current = "";
      return;
    }

    if (isPaused && hasCenteredOnceRef.current && !isOverview) {
      return;
    }

    if (!nodesInitialized || totalBeats <= 0) {
      return;
    }

    const preferredRaw = focusTarget || `board-${sectionIndex}`;
    const preferredId = preferredRaw.startsWith("beat-")
      ? `board-${sectionIndex}`
      : preferredRaw.startsWith("thought-")
        ? `board-${sectionIndex}`
        : preferredRaw;
    const preNode = getInternalNode(preferredId) || getInternalNode(`board-${sectionIndex}`);
    const measuredW = preNode?.measured?.width ?? 0;
    const measuredH = preNode?.measured?.height ?? 0;

    const key = `${effectiveShot}:${preferredId}:${sectionIndex}:${totalBeats}:${Math.round(measuredW)}x${Math.round(measuredH)}`;
    if (lastCameraKeyRef.current === key) return;
    lastCameraKeyRef.current = key;

    const isInitialMove = !hasCenteredOnceRef.current;
    const isStationChange = lastSectionRef.current !== sectionIndex && !isOverview;
    lastSectionRef.current = sectionIndex;
    hasCenteredOnceRef.current = true;

    const duration = isInitialMove ? 0 : isStationChange ? 650 : 520;

    const rafId = window.requestAnimationFrame(() => {
      if (isOverview) {
        const allNodes = getNodes();
        if (allNodes.length > 0) {
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const n of allNodes) {
            const w = n.measured?.width ?? 420;
            const h = n.measured?.height ?? 300;
            minX = Math.min(minX, n.position.x);
            minY = Math.min(minY, n.position.y);
            maxX = Math.max(maxX, n.position.x + w);
            maxY = Math.max(maxY, n.position.y + h);
          }
          if (Number.isFinite(minX) && Number.isFinite(maxX)) {
            void fitBounds(
              { x: minX, y: minY, width: Math.max(400, maxX - minX), height: Math.max(300, maxY - minY) },
              { padding: 0.14, duration: 700 }
            );
            return;
          }
        }
      }

      // Frame the exact target node tightly so text on cards/whiteboards is crisp and readable
      const targetNode = getInternalNode(preferredId) || getInternalNode(`board-${sectionIndex}`);
      if (targetNode) {
        const tx = targetNode.internals.positionAbsolute.x;
        const ty = targetNode.internals.positionAbsolute.y;
        const tw = targetNode.measured?.width ?? (preferredId.startsWith("quiz-") ? 340 : preferredId.startsWith("exhibit-") || preferredId.startsWith("chart-") ? 420 : 464);
        const th = targetNode.measured?.height ?? (preferredId.startsWith("quiz-") ? 260 : 320);
        void fitBounds(
          {
            x: tx - 14,
            y: ty - 16,
            width: tw + 44,
            height: th + 54,
          },
          {
            padding: 0.08,
            duration,
          }
        );
        return;
      }

      const fallback = computeCameraTargetForShot({
        shot: effectiveShot,
        sectionIndex,
        totalBeats,
        hasThought,
        hasQuiz,
        hasExhibit,
      });
      void setCenter(fallback.x, fallback.y, { zoom: fallback.zoom, duration });
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [
    effectiveShot,
    focusTarget,
    sectionIndex,
    totalBeats,
    hasThought,
    hasQuiz,
    hasExhibit,
    isFreeRoam,
    isPaused,
    isOverview,
    nodesInitialized,
    setCenter,
    fitBounds,
    getInternalNode,
    getNodes,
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
