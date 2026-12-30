"use client";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import katex from "katex";
import { Compass, Minus, Plus, RotateCcw } from "lucide-react";
import {
  BOARD,
  BoardOpsLayout,
  BoardPrimitive,
  getNodeBounds,
  paintBoardOpsToCanvas,
  revealAt,
} from "@/lib/board/ops-layout";
import {
  decimateStrokePoints,
  eraseFromInkStroke,
  InkStroke,
  SketchPoint,
} from "@/lib/board/prng-sketch";
import { renderBidiNodes, resolveTextDirection } from "@/components/ui/BiDiText";

export type InkTool = "none" | "pen" | "highlighter" | "eraser";

export interface HandwrittenBoardSurfaceHandle {
  exportToCanvas: (targetWidth?: number) => HTMLCanvasElement | null;
  undoInk: () => void;
  redoInk: () => void;
  clearInk: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

interface HandwrittenBoardSurfaceProps {
  layout: BoardOpsLayout;
  fraction: number;
  isPlaying: boolean;
  isPosterFull?: boolean;
  activeNodeId?: string | null;
  revealedOpIndices?: number[] | null;
  activeOpIndex?: number | null;
  targetPrefix?: string;
  markIdsByOpIndex?: Record<number, string[]>;
  hideEmbeddedZoomControls?: boolean;
  autoFollow?: boolean;
  inkTool?: InkTool;
  inkColor?: string;
  inkWidth?: number;
  initialInkStrokes?: InkStroke[];
  onInkStrokesChange?: (strokes: InkStroke[]) => void;
  onNavigateToPage?: (page: number) => void;
  onSelectNode?: (nodeId: string, target3dId?: string) => void;
  onInkHistoryChange?: (state: { canUndo: boolean; canRedo: boolean; count: number }) => void;
}

function getFontStack(fontKind: "hand" | "body" | "mono", rtl?: boolean): string {
  if (fontKind === "mono") {
    return "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  }
  if (fontKind === "body") {
    return rtl
      ? "var(--font-playpen-arabic), var(--font-marhey), var(--font-mona-sans), sans-serif"
      : "var(--font-mona-sans), system-ui, sans-serif";
  }
  return rtl
    ? "var(--font-playpen-arabic), var(--font-marhey), var(--font-kalam), cursive"
    : "var(--font-kalam), var(--font-caveat), var(--font-playpen-arabic), cursive";
}

function PencilCursor({
  x,
  y,
  visible,
  isWriting,
  color,
}: {
  x: number;
  y: number;
  visible: boolean;
  isWriting: boolean;
  color: string;
}) {
  if (!visible) return null;
  const tilt = isWriting ? Math.sin(x * 0.12 + y * 0.12) * 3 : 0;
  const accent = color || "#18181B";

  return (
    <g
      transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${tilt.toFixed(2)})`}
      style={{ pointerEvents: "none" }}
      opacity={0.9}
    >
      <circle cx="0" cy="0" r="4.5" fill={accent} fillOpacity="0.18" />
      <circle cx="0" cy="0" r="1.8" fill={accent} />
      <polygon points="0,0 8.5,-5 11.5,-1.5" fill="#FDE68A" stroke="#18181B" strokeWidth="1" strokeLinejoin="round" />
      <polygon points="0,0 4.5,-2.6 5.8,-0.8" fill={accent} />
      <polygon points="8.5,-5 38,-28 42.5,-23 11.5,-1.5" fill="#F59E0B" stroke="#18181B" strokeWidth="1.2" strokeLinejoin="round" />
      <polygon points="38,-28 43,-32 47.5,-27 42.5,-23" fill="#CBD5E1" stroke="#334155" strokeWidth="1" />
      <polygon points="43,-32 47,-35.2 51.5,-30.2 47.5,-27" fill="#FB7185" stroke="#334155" strokeWidth="1" />
    </g>
  );
}

interface MeasuredTextNodeProps {
  prim: Extract<BoardPrimitive, { k: "text" }>;
  progress: number;
  isActiveNode: boolean;
  fontsReadySeq: number;
  targetPrefix?: string;
  markIdsByOpIndex?: Record<number, string[]>;
}

function MeasuredTextNode({
  prim,
  progress,
  isActiveNode,
  fontsReadySeq,
  targetPrefix,
  markIdsByOpIndex,
}: MeasuredTextNodeProps) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [scaleX, setScaleX] = useState(1);

  useEffect(() => {
    const span = spanRef.current;
    const box = boxRef.current;
    if (!span || !box) return;
    const avail = box.clientWidth;
    const needed = span.scrollWidth;
    if (avail > 0 && needed > avail + 2) {
      setScaleX(Math.max(BOARD.minScale, avail / needed));
    } else {
      setScaleX(1);
    }
  }, [prim.text, prim.w, prim.fontSize, fontsReadySeq]);

  if (progress <= 0.01) return null;

  const isRtl = Boolean(prim.rtl) || resolveTextDirection(prim.text) === "rtl";
  const allowMultiLine = prim.h >= 34 && prim.fontSize <= 22 && prim.align !== "center";
  const revealPct = Math.round((1 - progress) * 100);
  const justify =
    prim.align === "center"
      ? "center"
      : prim.align === "right"
      ? "flex-end"
      : "flex-start";

  const clipPath = isRtl
    ? `inset(-12% 0 -18% ${revealPct}%)`
    : `inset(-12% ${revealPct}% -18% 0)`;

  const shouldWrap = allowMultiLine && scaleX < 0.92;
  const effectiveFontSize = shouldWrap
    ? Math.max(9.5, Math.round(prim.fontSize * 0.86))
    : prim.fontSize;

  const opId =
    targetPrefix && typeof prim.opIndex === "number"
      ? `${targetPrefix}-op-${prim.opIndex}`
      : undefined;
  const markId =
    typeof prim.opIndex === "number"
      ? markIdsByOpIndex?.[prim.opIndex]?.[0] || opId
      : undefined;

  return (
    <div
      ref={boxRef}
      dir={isRtl ? "rtl" : "ltr"}
      data-board-text="true"
      data-op-index={prim.opIndex}
      data-professor-op-id={opId}
      data-professor-mark-id={markId}
      style={{
        position: "absolute",
        left: `${(prim.x / BOARD.w) * 100}%`,
        top: `${(prim.y / BOARD.h) * 100}%`,
        width: `${(prim.w / BOARD.w) * 100}%`,
        height: `${(prim.h / BOARD.h) * 100}%`,
        display: "flex",
        alignItems: "center",
        justifyContent: justify,
        color: isActiveNode ? "#0F172A" : prim.color,
        fontFamily: getFontStack(prim.fontKind, isRtl),
        fontWeight: prim.weight,
        fontSize: `clamp(7.5px, ${(effectiveFontSize / BOARD.w) * 100}cqw, ${effectiveFontSize * 1.2}px)`,
        lineHeight: isRtl ? 1.28 : 1.16,
        whiteSpace: shouldWrap ? "normal" : "nowrap",
        overflow: "hidden",
        overflowWrap: shouldWrap ? "break-word" : undefined,
        clipPath,
        pointerEvents: "none",
      }}
    >
      <span
        ref={spanRef}
        dir={isRtl ? "rtl" : "ltr"}
        style={
          shouldWrap
            ? {
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
                width: "100%",
                textAlign: prim.align,
                unicodeBidi: "plaintext",
              }
            : {
                display: "inline-block",
                unicodeBidi: "isolate",
                transform: scaleX < 0.99 ? `scaleX(${scaleX.toFixed(3)})` : undefined,
                transformOrigin:
                  prim.align === "center"
                    ? "center center"
                    : prim.align === "right" || isRtl
                    ? "right center"
                    : "left center",
              }
        }
      >
        {renderBidiNodes(prim.text, prim.id)}
      </span>
    </div>
  );
}

function KaTeXFormulaNode({
  prim,
  progress,
  targetPrefix,
  markIdsByOpIndex,
}: {
  prim: Extract<BoardPrimitive, { k: "formula" }>;
  progress: number;
  targetPrefix?: string;
  markIdsByOpIndex?: Record<number, string[]>;
}) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(prim.tex, {
        throwOnError: false,
        displayMode: false,
      });
    } catch {
      return prim.tex;
    }
  }, [prim.tex]);

  if (progress <= 0.02) return null;

  const opId =
    targetPrefix && typeof prim.opIndex === "number"
      ? `${targetPrefix}-op-${prim.opIndex}`
      : undefined;
  const markId =
    typeof prim.opIndex === "number"
      ? markIdsByOpIndex?.[prim.opIndex]?.[0] || opId
      : undefined;

  return (
    <div
      data-professor-op-id={opId}
      data-professor-mark-id={markId}
      style={{
        position: "absolute",
        left: `${(prim.x / BOARD.w) * 100}%`,
        top: `${(prim.y / BOARD.h) * 100}%`,
        width: `${(prim.w / BOARD.w) * 100}%`,
        height: `${(prim.h / BOARD.h) * 100}%`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        opacity: Math.min(1, progress * 1.25),
        color: prim.color,
        fontSize: `clamp(11px, ${(20 / BOARD.w) * 100}cqw, 24px)`,
        pointerEvents: "none",
        overflow: "hidden",
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export const HandwrittenBoardSurface = forwardRef<
  HandwrittenBoardSurfaceHandle,
  HandwrittenBoardSurfaceProps
>(function HandwrittenBoardSurface(
  {
    layout,
    fraction,
    isPlaying,
    isPosterFull = false,
    activeNodeId = null,
    revealedOpIndices = null,
    activeOpIndex = null,
    targetPrefix,
    markIdsByOpIndex,
    hideEmbeddedZoomControls = false,
    autoFollow = true,
    inkTool = "none",
    inkColor = "#1D4ED8",
    inkWidth = 3.6,
    initialInkStrokes,
    onInkStrokesChange,
    onNavigateToPage,
    onSelectNode,
    onInkHistoryChange,
  },
  ref
) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [surfaceSize, setSurfaceSize] = useState({ width: 800, height: 500 });
  const [fontsReadySeq, setFontsReadySeq] = useState(0);

  // Camera Pan & Zoom + Focus Follow State
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 }); // Normalized fraction [-0.4..0.4] of container
  const [userCameraOverride, setUserCameraOverride] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ clientX: 0, clientY: 0, panX: 0, panY: 0, moved: false });

  // Freehand Student Ink state with bounded Undo/Redo
  const [inkPast, setInkPast] = useState<InkStroke[][]>([]);
  const [inkPresent, setInkPresent] = useState<InkStroke[]>(() => initialInkStrokes || []);
  const [inkFuture, setInkFuture] = useState<InkStroke[][]>([]);
  const activeInkRef = useRef<InkStroke | null>(null);
  const isDrawingRef = useRef(false);
  const onInkStrokesChangeRef = useRef(onInkStrokesChange);

  useEffect(() => {
    onInkStrokesChangeRef.current = onInkStrokesChange;
  }, [onInkStrokesChange]);

  const clampCamera = useCallback(
    (nextZoom: number, nextPan: { x: number; y: number }) => {
      const z = Math.max(1, Math.min(2.3, Number(nextZoom.toFixed(2))));
      const maxPan = Math.max(0, (z - 1) / (2 * z));
      return {
        zoom: z,
        pan: {
          x: Math.max(-maxPan, Math.min(maxPan, nextPan.x)),
          y: Math.max(-maxPan, Math.min(maxPan, nextPan.y)),
        },
      };
    },
    []
  );

  // Auto-Focus Follow camera on active teaching node during Guided playback,
  // and cleanly frame the full poster when paused/exploring unless manually zoomed.
  useEffect(() => {
    if (userCameraOverride) return;
    if (!autoFollow || !isPlaying || isPosterFull || !activeNodeId) {
      const resetT = setTimeout(() => {
        setZoom((cur) => (cur !== 1 ? 1 : cur));
        setPan((cur) => (cur.x !== 0 || cur.y !== 0 ? { x: 0, y: 0 } : cur));
      }, 0);
      return () => clearTimeout(resetT);
    }
    const bounds = getNodeBounds(layout, activeNodeId);
    if (!bounds) return;

    const cx = (bounds.x + bounds.w * 0.5) / BOARD.w;
    const cy = (bounds.y + bounds.h * 0.5) / BOARD.h;
    const targetZoom = bounds.w < BOARD.w * 0.5 ? 1.24 : 1.14;
    const next = clampCamera(targetZoom, {
      x: 0.5 - cx,
      y: 0.5 - cy,
    });
    const t = setTimeout(() => {
      setZoom(next.zoom);
      setPan(next.pan);
    }, 0);
    return () => clearTimeout(t);
  }, [layout, activeNodeId, isPlaying, isPosterFull, autoFollow, userCameraOverride, clampCamera]);

  const handleRecenter = useCallback(() => {
    setUserCameraOverride(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const notifyInk = useCallback(
    (past: InkStroke[][], present: InkStroke[], future: InkStroke[][]) => {
      onInkHistoryChange?.({
        canUndo: past.length > 0,
        canRedo: future.length > 0,
        count: present.length,
      });
      onInkStrokesChangeRef.current?.(present);
    },
    [onInkHistoryChange]
  );

  const commitInkState = useCallback(
    (nextPresent: InkStroke[]) => {
      setInkPast((prevPast) => {
        const nextPast = [...prevPast.slice(-24), inkPresent];
        setInkPresent(nextPresent);
        setInkFuture([]);
        notifyInk(nextPast, nextPresent, []);
        return nextPast;
      });
    },
    [inkPresent, notifyInk]
  );

  const undoInk = useCallback(() => {
    if (inkPast.length === 0) return;
    const previous = inkPast[inkPast.length - 1];
    const nextPast = inkPast.slice(0, -1);
    const nextFuture = [inkPresent, ...inkFuture.slice(0, 24)];
    setInkPast(nextPast);
    setInkPresent(previous);
    setInkFuture(nextFuture);
    notifyInk(nextPast, previous, nextFuture);
  }, [inkPast, inkPresent, inkFuture, notifyInk]);

  const redoInk = useCallback(() => {
    if (inkFuture.length === 0) return;
    const next = inkFuture[0];
    const nextFuture = inkFuture.slice(1);
    const nextPast = [...inkPast.slice(-24), inkPresent];
    setInkPast(nextPast);
    setInkPresent(next);
    setInkFuture(nextFuture);
    notifyInk(nextPast, next, nextFuture);
  }, [inkPast, inkPresent, inkFuture, notifyInk]);

  const clearInk = useCallback(() => {
    if (inkPresent.length === 0) return;
    commitInkState([]);
  }, [inkPresent.length, commitInkState]);

  useEffect(() => {
    if (typeof document === "undefined" || !("fonts" in document)) return;
    let cancelled = false;
    const bump = () => {
      if (!cancelled) setFontsReadySeq((n) => n + 1);
    };
    Promise.allSettled([
      document.fonts.load("400 22px Kalam"),
      document.fonts.load("700 22px Kalam"),
      document.fonts.load("400 22px 'Playpen Sans Arabic'"),
      document.fonts.load("700 22px 'Playpen Sans Arabic'"),
      document.fonts.ready,
    ]).then(bump);
    document.fonts.addEventListener?.("loadingdone", bump);
    return () => {
      cancelled = true;
      document.fonts.removeEventListener?.("loadingdone", bump);
    };
  }, []);

  useEffect(() => {
    const el = surfaceRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setSurfaceSize({ width: rect.width, height: rect.height });
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const reveal = useMemo(
    () =>
      revealAt(layout, fraction, {
        isPosterFull,
        activeNodeId,
        revealedOpIndices,
        activeOpIndex,
      }),
    [layout, fraction, isPosterFull, activeNodeId, revealedOpIndices, activeOpIndex]
  );

  const paintCanvasNow = useCallback(
    (
      canvas: HTMLCanvasElement,
      targetW: number,
      targetH: number,
      includeTextForExport = false
    ) => {
      const allInk = activeInkRef.current
        ? [...inkPresent, activeInkRef.current]
        : inkPresent;
      paintBoardOpsToCanvas(canvas, layout, {
        targetW,
        targetH,
        fraction,
        isPosterFull,
        activeNodeId,
        revealedOpIndices,
        activeOpIndex,
        includeTextForExport,
        studentInk: allInk,
      });
    },
    [layout, fraction, isPosterFull, activeNodeId, revealedOpIndices, activeOpIndex, inkPresent]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr =
      typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2.5) : 1;
    const targetW = Math.max(400, Math.round(surfaceSize.width * dpr));
    const targetH = Math.max(250, Math.round(surfaceSize.height * dpr));
    paintCanvasNow(canvas, targetW, targetH, false);
  }, [surfaceSize, paintCanvasNow]);

  useImperativeHandle(
    ref,
    () => ({
      exportToCanvas: (targetWidth = 2000) => {
        if (typeof document === "undefined") return null;
        const off = document.createElement("canvas");
        const targetH = Math.round((targetWidth * BOARD.h) / BOARD.w);
        paintCanvasNow(off, targetWidth, targetH, true);
        return off;
      },
      undoInk,
      redoInk,
      clearInk,
      canUndo: inkPast.length > 0,
      canRedo: inkFuture.length > 0,
    }),
    [paintCanvasNow, undoInk, redoInk, clearInk, inkPast.length, inkFuture.length]
  );

  // Screen -> 1000x625 board coordinate inverse mapping accounting for Pan & Zoom
  const toBoardPoint = (e: React.PointerEvent<HTMLDivElement>): SketchPoint => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0, p: 0.85 };
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const bx = ((nx - 0.5) / zoom + 0.5 - pan.x) * BOARD.w;
    const by = ((ny - 0.5) / zoom + 0.5 - pan.y) * BOARD.h;
    return {
      x: Math.max(0, Math.min(BOARD.w, bx)),
      y: Math.max(0, Math.min(BOARD.h, by)),
      p: e.pressure && e.pressure > 0 ? Math.max(0.4, Math.min(1.25, e.pressure * 1.1)) : 0.85,
    };
  };

  const repaintLiveInk = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr =
      typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2.5) : 1;
    paintCanvasNow(
      canvas,
      Math.max(400, Math.round(surfaceSize.width * dpr)),
      Math.max(250, Math.round(surfaceSize.height * dpr)),
      false
    );
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey && zoom <= 1.01) return;
    e.preventDefault();
    setUserCameraOverride(true);
    const delta = e.deltaY < 0 ? 0.14 : -0.14;
    const next = clampCamera(zoom + delta, pan);
    setZoom(next.zoom);
    setPan(next.pan);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (inkTool === "none") {
      isPanningRef.current = true;
      panStartRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        panX: pan.x,
        panY: pan.y,
        moved: false,
      };
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toBoardPoint(e);

    if (inkTool === "eraser") {
      isDrawingRef.current = true;
      const next = inkPresent.flatMap((s) => eraseFromInkStroke(s, pt.x, pt.y, 15));
      if (next.length !== inkPresent.length) {
        commitInkState(next);
      }
      return;
    }

    isDrawingRef.current = true;
    activeInkRef.current = {
      id: `ink_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      k: inkTool === "highlighter" ? "h" : "p",
      c: inkColor,
      w: inkTool === "highlighter" ? 22 : inkWidth,
      points: [pt],
    };
    repaintLiveInk();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (inkTool === "none") {
      if (!isPanningRef.current || zoom <= 1.01) return;
      const dx = e.clientX - panStartRef.current.clientX;
      const dy = e.clientY - panStartRef.current.clientY;
      if (Math.hypot(dx, dy) > 4) {
        if (!panStartRef.current.moved) {
          panStartRef.current.moved = true;
          setIsPanning(true);
        }
        setUserCameraOverride(true);
      }
      const next = clampCamera(zoom, {
        x: panStartRef.current.panX + dx / (Math.max(1, surfaceSize.width) * zoom),
        y: panStartRef.current.panY + dy / (Math.max(1, surfaceSize.height) * zoom),
      });
      setPan(next.pan);
      return;
    }

    if (!isDrawingRef.current) return;
    const pt = toBoardPoint(e);

    if (inkTool === "eraser") {
      const next = inkPresent.flatMap((s) => eraseFromInkStroke(s, pt.x, pt.y, 15));
      if (next.length !== inkPresent.length || next.some((s, i) => s !== inkPresent[i])) {
        commitInkState(next);
      }
      return;
    }

    if (activeInkRef.current) {
      activeInkRef.current.points.push(pt);
      repaintLiveInk();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (inkTool === "none") {
      const wasPanDrag = panStartRef.current.moved;
      isPanningRef.current = false;
      setIsPanning(false);
      if (!wasPanDrag && onSelectNode) {
        const pt = toBoardPoint(e);
        const hit = [...layout.primitives].reverse().find(
          (p) =>
            p.k !== "stroke" &&
            p.nodeId &&
            pt.x >= p.x &&
            pt.x <= p.x + p.w &&
            pt.y >= p.y &&
            pt.y <= p.y + p.h
        );
        if (hit && hit.k !== "stroke" && hit.nodeId) {
          const target3dId = layout.target3dByNodeId?.[hit.nodeId];
          onSelectNode(hit.nodeId, target3dId);
        }
      }
      return;
    }

    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (activeInkRef.current) {
      const finished: InkStroke = {
        ...activeInkRef.current,
        points: decimateStrokePoints(activeInkRef.current.points),
      };
      activeInkRef.current = null;
      commitInkState([...inkPresent, finished]);
    }
  };

  return (
    <div
      ref={surfaceRef}
      data-board-surface="true"
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{
        aspectRatio: "1000 / 625",
        containerType: "inline-size",
        touchAction: inkTool !== "none" || zoom > 1.02 ? "none" : "auto",
      }}
      className="relative w-full max-h-full overflow-hidden rounded-[14px] border-2 border-[#18181B] bg-[#FCFBF8] shadow-[0_6px_24px_rgba(15,14,16,0.12)] select-none"
    >
      {/* Transformed Camera Viewport */}
      <div
        className="relative size-full"
        style={{
          transformOrigin: "50% 50%",
          transform: `scale(${zoom}) translate(${(pan.x * 100).toFixed(2)}%, ${(pan.y * 100).toFixed(2)}%)`,
          transition: isPanning ? "none" : "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            backgroundImage: "radial-gradient(#cbd5e1 1.1px, transparent 1.1px)",
            backgroundSize: "22px 22px",
          }}
        />

        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full"
        />

        {layout.primitives.map((prim) => {
          const p = reveal.progressById[prim.id] ?? 0;
          if (prim.k === "text") {
            return (
              <MeasuredTextNode
                key={prim.id}
                prim={prim}
                progress={p}
                isActiveNode={Boolean(activeNodeId && prim.nodeId === activeNodeId)}
                fontsReadySeq={fontsReadySeq}
                targetPrefix={targetPrefix}
                markIdsByOpIndex={markIdsByOpIndex}
              />
            );
          }
          if (prim.k === "formula") {
            return (
              <KaTeXFormulaNode
                key={prim.id}
                prim={prim}
                progress={p}
                targetPrefix={targetPrefix}
                markIdsByOpIndex={markIdsByOpIndex}
              />
            );
          }
          if (prim.k === "badge" && p > 0.45 && prim.page) {
            return (
              <button
                key={prim.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigateToPage?.(prim.page!);
                }}
                title={
                  prim.inferred
                    ? `Synthesized context from Page ${prim.page}`
                    : `Jump to Page ${prim.page}: "${prim.quote || ""}"`
                }
                style={{
                  position: "absolute",
                  left: `${(prim.x / BOARD.w) * 100}%`,
                  top: `${(prim.y / BOARD.h) * 100}%`,
                  width: `${(prim.w / BOARD.w) * 100}%`,
                  height: `${(prim.h / BOARD.h) * 100}%`,
                }}
                className="z-10 cursor-pointer flex items-center justify-center rounded-full border border-slate-300 bg-white/95 font-mono text-[10px] font-black text-slate-700 hover:border-[#ff4c00] hover:text-[#ff4c00] transition-colors shadow-2xs"
              >
                {prim.label}
              </button>
            );
          }
          return null;
        })}

        {isPlaying && reveal.penTip && !isPosterFull && (
          <svg
            viewBox={`0 0 ${BOARD.w} ${BOARD.h}`}
            className="pointer-events-none absolute inset-0 z-20 size-full"
          >
            <PencilCursor
              x={reveal.penTip.x}
              y={reveal.penTip.y}
              visible={reveal.penTip.active}
              isWriting={isPlaying}
              color={reveal.penTip.color}
            />
          </svg>
        )}
      </div>

      {/* Subtle Floating 2D Camera Zoom / Follow Controls (hidden in embedded professor mode) */}
      {!hideEmbeddedZoomControls && (
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute bottom-2 right-2 z-20 flex items-center gap-1 rounded-full border border-slate-300/90 bg-white/92 px-1.5 py-0.5 text-[9.5px] font-mono font-bold text-slate-700 shadow-xs backdrop-blur-xs"
      >
        {(zoom > 1.02 || userCameraOverride) && (
          <button
            type="button"
            onClick={handleRecenter}
            title="Reset zoom & resume focus follow"
            className="cursor-pointer flex items-center gap-0.5 rounded-full bg-[#FF4C00] px-1.5 py-0.5 text-[8.5px] font-black uppercase text-[#0f0e10]"
          >
            <Compass className="size-2.5" />
            <span>{userCameraOverride ? "Follow" : "1x"}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setUserCameraOverride(true);
            const next = clampCamera(zoom - 0.25, pan);
            setZoom(next.zoom);
            setPan(next.pan);
          }}
          disabled={zoom <= 1}
          title="Zoom out 2D board"
          className="cursor-pointer rounded-full p-0.5 hover:bg-slate-100 disabled:opacity-35"
        >
          <Minus className="size-2.5" />
        </button>
        <span className="min-w-[26px] text-center text-[9px]">{zoom.toFixed(1)}x</span>
        <button
          type="button"
          onClick={() => {
            setUserCameraOverride(true);
            const next = clampCamera(zoom + 0.25, pan);
            setZoom(next.zoom);
            setPan(next.pan);
          }}
          disabled={zoom >= 2.25}
          title="Zoom in 2D board"
          className="cursor-pointer rounded-full p-0.5 hover:bg-slate-100 disabled:opacity-35"
        >
          <Plus className="size-2.5" />
        </button>
        {zoom > 1.02 && (
          <button
            type="button"
            onClick={handleRecenter}
            title="Reset view"
            className="cursor-pointer rounded-full p-0.5 hover:bg-slate-100"
          >
            <RotateCcw className="size-2.5" />
          </button>
        )}
      </div>
      )}
    </div>
  );
});
