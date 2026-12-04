"use client";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Eraser, Highlighter, PenTool, CircleDot } from "lucide-react";
import {
  decimateStrokePoints,
  eraseFromInkStroke,
  InkStroke,
  SketchPoint,
  strokeToPath2D,
} from "@/lib/board/prng-sketch";

export type StageInkTool = "none" | "pen" | "highlighter" | "circle" | "eraser";

export interface StageInkOverlayHandle {
  exportInkCanvas: (targetW: number, targetH: number) => HTMLCanvasElement | null;
  undo: () => void;
  redo: () => void;
  clear: () => void;
  getCount: () => number;
}

interface StageInkOverlayProps {
  tool: StageInkTool;
  color: string;
  width?: number;
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean; count: number }) => void;
}

function paintOverlayStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: InkStroke[],
  scaleX: number,
  scaleY: number
) {
  ctx.save();
  ctx.scale(scaleX, scaleY);

  for (const s of strokes) {
    if (s.points.length < 2) continue;
    ctx.save();
    if (s.k === "h") {
      ctx.globalCompositeOperation = "multiply";
      ctx.globalAlpha = 0.38;
      ctx.strokeStyle = s.c;
      ctx.lineWidth = s.w;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x, s.points[i].y);
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = s.c;
      ctx.strokeStyle = s.c;
      const path = strokeToPath2D(s.points, s.w);
      if (path) {
        ctx.fill(path);
      } else {
        ctx.lineWidth = s.w;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i].x, s.points[i].y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  ctx.restore();
}

export const StageInkOverlay = forwardRef<StageInkOverlayHandle, StageInkOverlayProps>(
  function StageInkOverlay({ tool, color, width = 4, onHistoryChange }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [size, setSize] = useState({ w: 1000, h: 600 });

    const [past, setPast] = useState<InkStroke[][]>([]);
    const [present, setPresent] = useState<InkStroke[]>([]);
    const [future, setFuture] = useState<InkStroke[][]>([]);
    const activeRef = useRef<InkStroke | null>(null);
    const isDrawingRef = useRef(false);
    const circleDragRef = useRef<{ cx: number; cy: number; rx: number; ry: number } | null>(null);

    const notify = useCallback(
      (p: InkStroke[][], cur: InkStroke[], f: InkStroke[][]) => {
        onHistoryChange?.({
          canUndo: p.length > 0,
          canRedo: f.length > 0,
          count: cur.length,
        });
      },
      [onHistoryChange]
    );

    const commit = useCallback(
      (next: InkStroke[]) => {
        setPast((prev) => {
          const nextPast = [...prev.slice(-24), present];
          setPresent(next);
          setFuture([]);
          notify(nextPast, next, []);
          return nextPast;
        });
      },
      [present, notify]
    );

    const undo = useCallback(() => {
      if (past.length === 0) return;
      const prev = past[past.length - 1];
      const nextPast = past.slice(0, -1);
      const nextFuture = [present, ...future.slice(0, 24)];
      setPast(nextPast);
      setPresent(prev);
      setFuture(nextFuture);
      notify(nextPast, prev, nextFuture);
    }, [past, present, future, notify]);

    const redo = useCallback(() => {
      if (future.length === 0) return;
      const next = future[0];
      const nextFuture = future.slice(1);
      const nextPast = [...past.slice(-24), present];
      setPast(nextPast);
      setPresent(next);
      setFuture(nextFuture);
      notify(nextPast, next, nextFuture);
    }, [past, present, future, notify]);

    const clear = useCallback(() => {
      if (present.length === 0) return;
      commit([]);
    }, [present.length, commit]);

    useEffect(() => {
      const el = containerRef.current;
      if (!el || typeof ResizeObserver === "undefined") return;
      const obs = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (rect && rect.width > 0 && rect.height > 0) {
          setSize({ w: rect.width, h: rect.height });
        }
      });
      obs.observe(el);
      return () => obs.disconnect();
    }, []);

    const paint = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr =
        typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      const cw = Math.max(200, Math.round(size.w * dpr));
      const ch = Math.max(150, Math.round(size.h * dpr));
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, cw, ch);

      const list = activeRef.current ? [...present, activeRef.current] : present;
      paintOverlayStrokes(ctx, list, dpr, dpr);
    }, [present, size]);

    useEffect(() => {
      paint();
    }, [paint]);

    useImperativeHandle(
      ref,
      () => ({
        exportInkCanvas: (targetW: number, targetH: number) => {
          if (typeof document === "undefined" || present.length === 0) return null;
          const off = document.createElement("canvas");
          off.width = targetW;
          off.height = targetH;
          const ctx = off.getContext("2d");
          if (!ctx) return null;
          paintOverlayStrokes(
            ctx,
            present,
            targetW / Math.max(1, size.w),
            targetH / Math.max(1, size.h)
          );
          return off;
        },
        undo,
        redo,
        clear,
        getCount: () => present.length,
      }),
      [present, size, undo, redo, clear]
    );

    const toPt = (e: React.PointerEvent<HTMLDivElement>): SketchPoint => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0, p: 0.9 };
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        p: e.pressure && e.pressure > 0 ? Math.max(0.45, Math.min(1.25, e.pressure * 1.1)) : 0.9,
      };
    };

    const handleDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (tool === "none") return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = toPt(e);
      isDrawingRef.current = true;

      if (tool === "eraser") {
        const next = present.flatMap((s) => eraseFromInkStroke(s, pt.x, pt.y, 18));
        if (next.length !== present.length) commit(next);
        return;
      }

      if (tool === "circle") {
        circleDragRef.current = { cx: pt.x, cy: pt.y, rx: 10, ry: 10 };
        activeRef.current = {
          id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          k: "p",
          c: color,
          w: width,
          points: [pt, pt],
        };
        paint();
        return;
      }

      activeRef.current = {
        id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        k: tool === "highlighter" ? "h" : "p",
        c: color,
        w: tool === "highlighter" ? 20 : width,
        points: [pt],
      };
      paint();
    };

    const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDrawingRef.current || tool === "none") return;
      const pt = toPt(e);

      if (tool === "eraser") {
        const next = present.flatMap((s) => eraseFromInkStroke(s, pt.x, pt.y, 18));
        if (next.length !== present.length || next.some((s, i) => s !== present[i])) {
          commit(next);
        }
        return;
      }

      if (tool === "circle" && circleDragRef.current && activeRef.current) {
        const { cx, cy } = circleDragRef.current;
        const rx = Math.max(14, Math.abs(pt.x - cx));
        const ry = Math.max(14, Math.abs(pt.y - cy));
        const ringPts: SketchPoint[] = [];
        for (let i = 0; i <= 32; i++) {
          const a = (i / 32) * Math.PI * 2;
          ringPts.push({
            x: cx + Math.cos(a) * rx,
            y: cy + Math.sin(a) * ry,
            p: 0.92,
          });
        }
        activeRef.current.points = ringPts;
        paint();
        return;
      }

      if (activeRef.current) {
        activeRef.current.points.push(pt);
        paint();
      }
    };

    const handleUp = () => {
      if (!isDrawingRef.current) return;
      isDrawingRef.current = false;
      circleDragRef.current = null;
      if (activeRef.current) {
        const finished: InkStroke = {
          ...activeRef.current,
          points: decimateStrokePoints(activeRef.current.points),
        };
        activeRef.current = null;
        commit([...present, finished]);
      }
    };

    const activeIcon =
      tool === "eraser"
        ? Eraser
        : tool === "highlighter"
        ? Highlighter
        : tool === "circle"
        ? CircleDot
        : PenTool;
    const Icon = activeIcon;

    return (
      <div
        ref={containerRef}
        data-stage-ink="true"
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        style={{
          pointerEvents: tool === "none" ? "none" : "auto",
          touchAction: tool === "none" ? "auto" : "none",
        }}
        className="absolute inset-0 z-30"
      >
        <canvas ref={canvasRef} className="size-full pointer-events-none" />
        {tool !== "none" && (
          <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full border border-[#18181B] bg-[#FF4C00] px-2.5 py-0.5 font-mono text-[9.5px] font-black uppercase text-[#0f0e10] shadow">
            <Icon className="size-3" />
            <span>
              Drawing on Stage ({tool === "circle" ? "Drag Oval Callout" : tool})
            </span>
          </div>
        )}
      </div>
    );
  }
);
