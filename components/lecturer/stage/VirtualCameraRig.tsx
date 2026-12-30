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

    const key = `${effectiveShot}:${focusTarget || ""}:${sectionIndex}:${totalBeats}`;
    if (lastCameraKeyRef.current === key) return;
    lastCameraKeyRef.current = key;

    const isInitialMove = !hasCenteredOnceRef.current;
    const isStationChange = lastSectionRef.current !== sectionIndex && !isOverview;
    lastSectionRef.current = sectionIndex;
    hasCenteredOnceRef.current = true;

    const duration = isInitialMove ? 0 : 700;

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
              { padding: 0.14, duration: 750 }
            );
            return;
          }
        }
      }

      // Compute exact measured bounds for the active station / active target node
      const preferredId = focusTarget || `board-${sectionIndex}`;
      const targetNode = getInternalNode(preferredId) || getInternalNode(`board-${sectionIndex}`);
      const headerNode = getInternalNode(`station-${sectionIndex}`);

      if (isStationChange && headerNode) {
        // Brief station establishing framing showing header + hero board + right visual
        const hx = headerNode.internals.positionAbsolute.x;
        const hy = headerNode.internals.positionAbsolute.y;
        const hw = headerNode.measured?.width ?? 940;
        const stationRect = {
          x: hx - 20,
          y: hy - 16,
          width: hw + 140,
          height: 620,
        };
        void fitBounds(stationRect, {
          padding: 0.12,
          duration,
        });
        return;
      }

      if (targetNode) {
        const tx = targetNode.internals.positionAbsolute.x;
        const ty = targetNode.internals.positionAbsolute.y;
        const tw = targetNode.measured?.width ?? 440;
        const th = targetNode.measured?.height ?? 320;
        // Shift slightly down-right inside bounds so the owl standing area on the bottom-right stays unobstructed
        void fitBounds(
          {
            x: tx - 24,
            y: ty - 36,
            width: tw + 110,
            height: th + 95,
          },
          {
            padding: 0.16,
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
