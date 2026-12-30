"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Atom,
  BookOpen,
  Box,
  Captions,
  CircleDot,
  Columns2,
  Dna,
  Download,
  Eraser,
  Film,
  Highlighter,
  LayoutGrid,
  Loader2,
  Maximize2,
  MessageCircleQuestion,
  Minimize2,
  MoreHorizontal,
  Pause,
  PenTool,
  Play,
  Printer,
  Redo2,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { ANATOMY_PACK_CATALOG, matchReal3DAsset } from "@/lib/board/anatomy-registry";
import { layoutLessonBoard } from "@/lib/board/layout";
import { layoutBoardOps } from "@/lib/board/ops-layout";
import { CANONICAL_SIM_PRESETS, resolveGuaranteedLabScene } from "@/lib/board/math-presets";
import { computeBoardTimeline } from "@/lib/board/timeline";
import { synthesizeChallengeFromSection } from "@/lib/board/validate";
import { exportLessonVideo } from "@/lib/board/video-exporter";
import { useLessonAudioEngine, warmLessonAudioContext } from "@/hooks/useLessonAudioEngine";
import { WHITEBOARD_NARRATOR_VOICES } from "@/lib/whiteboard/voices";
import {
  LabSceneDescriptor,
  LessonBoardData,
  LessonSection,
} from "@/types/lesson-board";
import { LessonBoardCanvas } from "./LessonBoardCanvas";
import {
  HandwrittenBoardSurface,
  HandwrittenBoardSurfaceHandle,
  InkTool,
} from "./HandwrittenBoardSurface";
import { LabScene3D, LabScene3DHandle } from "./lab/LabScene3D";
import {
  StageInkOverlay,
  StageInkOverlayHandle,
  StageInkTool,
} from "./StageInkOverlay";
import { BoardChallengePanel } from "./BoardChallengePanel";

interface LessonBoardPlayerProps {
  lesson: LessonBoardData;
  isCinema: boolean;
  isSwitchingVoice: boolean;
  isGeneratingAudio: boolean;
  onToggleCinema: () => void;
  onRetrySectionAudio: (sectionIndex: number) => void;
  onChangeVoice: (voiceId: string) => void;
  onChangeScope?: () => void;
  onRegenerateLesson?: () => void;
  onNavigateToPage?: (page: number) => void;
  className?: string;
}

type StudioMode = "guided" | "explore" | "challenge";
type StageSplit = "split" | "2d" | "3d";

const SPEEDS = [0.75, 1, 1.25, 1.5];
const INK_COLORS = [
  { hex: "#18181B", label: "Black Ink" },
  { hex: "#1D4ED8", label: "Blue Ink" },
  { hex: "#DC2626", label: "Red Ink" },
  { hex: "#F59E0B", label: "Amber" },
];

function formatMs(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function estimateSectionDurationMs(sec?: LessonSection): number {
  if (!sec) return 15_000;
  const words = (sec.script || [])
    .map((s) => s.text || "")
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return words > 0 ? Math.max(12_000, Math.round((words / 2.2) * 1000)) : 15_000;
}

export function LessonBoardPlayer({
  lesson,
  isCinema,
  isSwitchingVoice,
  isGeneratingAudio,
  onToggleCinema,
  onRetrySectionAudio,
  onChangeVoice,
  onChangeScope,
  onRegenerateLesson,
  onNavigateToPage,
  className,
}: LessonBoardPlayerProps) {
  const [isOverview, setIsOverview] = useState(false);
  const [mode, setMode] = useState<StudioMode>("guided");
  const [stageSplit, setStageSplit] = useState<StageSplit>("split");
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [showCaptions, setShowCaptions] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  // Student Freehand Ink State (Unified 2D + 3D Explore Mode)
  const [inkTool, setInkTool] = useState<StageInkTool>("none");
  const [inkColor, setInkColor] = useState<string>("#FF4C00");
  const [inkHistory, setInkHistory] = useState({ canUndo: false, canRedo: false, count: 0 });
  const [stageInkHistory, setStageInkHistory] = useState({ canUndo: false, canRedo: false, count: 0 });

  // Bidirectional 2D <-> 3D Spatial Tethering
  const [tetheredNodeId, setTetheredNodeId] = useState<string | null>(null);
  const [focused3dId, setFocused3dId] = useState<string | null>(null);

  // Client-side Video Export progress
  const [videoExportPct, setVideoExportPct] = useState<number | null>(null);

  // Manual Real 3D Model Picker overrides per section
  const [manualLabScenes, setManualLabScenes] = useState<Record<number, LabSceneDescriptor>>({});
  const [show3DPicker, setShow3DPicker] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");

  // Ask-at-this-step Sticky Note Q&A
  const [showAskBox, setShowAskBox] = useState(false);
  const [askInput, setAskInput] = useState("");
  const [askLoading, setAskLoading] = useState(false);
  const [stickyAnswer, setStickyAnswer] = useState<{
    question: string;
    answer: string;
    structTag?: string;
  } | null>(null);

  const boardSurfaceRef = useRef<HandwrittenBoardSurfaceHandle | null>(null);
  const stageInkRef = useRef<StageInkOverlayHandle | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const lab3DRef = useRef<LabScene3DHandle | null>(null);

  const voiceTrack = lesson.voiceTracks?.[lesson.activeVoiceId];
  const sectionTracks = useMemo(
    () => voiceTrack?.sections || [],
    [voiceTrack?.sections]
  );

  const handleReachEnd = useCallback(() => {
    setIsOverview(true);
  }, []);

  const engine = useLessonAudioEngine({
    sections: sectionTracks,
    playbackSpeed,
    isOverview,
    onReachEnd: handleReachEnd,
  });

  // Macro S-route layout (used when Full Map overview is active)
  const macroLayout = useMemo(
    () => layoutLessonBoard(lesson.sections, lesson.links),
    [lesson.sections, lesson.links]
  );

  const timeline = useMemo(
    () =>
      computeBoardTimeline({
        lesson,
        layout: macroLayout,
        voiceTrack,
        activeSectionIndex: engine.activeSectionIndex,
        sectionElapsedMs: engine.sectionElapsedMs,
        isPlaying: engine.isPlaying,
        isOverview,
      }),
    [
      lesson,
      macroLayout,
      voiceTrack,
      engine.activeSectionIndex,
      engine.sectionElapsedMs,
      engine.isPlaying,
      isOverview,
    ]
  );

  const activeSection =
    lesson.sections[engine.activeSectionIndex] || lesson.sections[0];
  const activeSecTrack = sectionTracks[engine.activeSectionIndex];
  const activeSecDurationMs = Math.max(
    1000,
    activeSecTrack?.audioDurationMs ||
      (activeSecTrack?.cues?.length
        ? Math.max(
            activeSecTrack.cues[activeSecTrack.cues.length - 1].endMs,
            estimateSectionDurationMs(activeSection)
          )
        : estimateSectionDurationMs(activeSection))
  );
  const sectionFraction = isOverview
    ? 1
    : Math.max(0, Math.min(1, engine.sectionElapsedMs / activeSecDurationMs));

  const isPosterFull =
    mode !== "guided" || (!engine.isPlaying && engine.sectionElapsedMs <= 60);

  // Pure 1000x625 handwritten ops layout for the active section
  const activeOpsLayout = useMemo(() => {
    if (!activeSection) {
      return layoutBoardOps({
        lessonId: lesson.id,
        section: {
          id: "empty",
          title: lesson.title,
          kind: "concept",
          nodes: [],
          script: [],
        },
        sectionIndex: 0,
        links: [],
        rtl: lesson.language === "ar",
      });
    }
    return layoutBoardOps({
      lessonId: lesson.id,
      section: activeSection,
      sectionIndex: engine.activeSectionIndex,
      links: lesson.links,
      rtl: lesson.language === "ar",
    });
  }, [lesson.id, lesson.title, lesson.language, lesson.links, activeSection, engine.activeSectionIndex]);

  // Real Scientific 3D / Interactive Lab descriptor + per-section user override
  const resolvedLabScene = useMemo(() => {
    if (!activeSection) return null;
    const corpus = `${activeSection.title || ""} ${lesson.title || ""}`.trim();
    if (
      /\b(ecg|ekg|stemi|nstemi|qrs|st.?elevation|afib|hyperkalemia|arrhythmia)\b|رسم القلب|تخطيط القلب/i.test(
        corpus
      )
    ) {
      return CANONICAL_SIM_PRESETS.ecg_lead_ii;
    }
    const realAsset = matchReal3DAsset(corpus, activeSection.title || lesson.title);
    if (realAsset) return realAsset;
    return resolveGuaranteedLabScene(activeSection, lesson.title);
  }, [activeSection, lesson.title]);
  const activeLabScene =
    manualLabScenes[engine.activeSectionIndex] || resolvedLabScene;
  const has3DScene = Boolean(activeLabScene && activeLabScene.tier !== "none");

  const filteredHubmapPacks = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    const hubmapPacks = ANATOMY_PACK_CATALOG.filter((p) => p.hasBuiltinHubmap);
    if (!q) return hubmapPacks;
    return hubmapPacks.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.keywords.test(pickerSearch)
    );
  }, [pickerSearch]);

  const selectManualLabScene = (nextScene: LabSceneDescriptor | null) => {
    setManualLabScenes((prev) => {
      const next = { ...prev };
      if (!nextScene) {
        delete next[engine.activeSectionIndex];
      } else {
        next[engine.activeSectionIndex] = nextScene;
      }
      return next;
    });
    if (nextScene?.tier === "none") {
      setStageSplit("2d");
    } else if (nextScene && stageSplit === "2d") {
      setStageSplit("split");
    } else if (!nextScene) {
      setStageSplit("split");
    }
    setShow3DPicker(false);
  };

  const activeChallenge = useMemo(() => {
    if (!activeSection) return null;
    return synthesizeChallengeFromSection(
      activeSection,
      activeLabScene || undefined
    );
  }, [activeSection, activeLabScene]);

  const { totalDurationMs, elapsedMs } = useMemo(() => {
    let total = 0;
    let elapsed = 0;
    for (let i = 0; i < lesson.sections.length; i++) {
      const sec = lesson.sections[i];
      const dur =
        sectionTracks[i]?.audioDurationMs || estimateSectionDurationMs(sec);
      total += dur;
      if (isOverview) {
        elapsed += dur;
      } else if (i < engine.activeSectionIndex) {
        elapsed += dur;
      } else if (i === engine.activeSectionIndex) {
        elapsed += Math.min(dur, engine.sectionElapsedMs);
      }
    }
    return { totalDurationMs: total, elapsedMs: elapsed };
  }, [
    lesson.sections.length,
    sectionTracks,
    isOverview,
    engine.activeSectionIndex,
    engine.sectionElapsedMs,
  ]);

  const readyCount = sectionTracks.filter((s) => s.status === "ready").length;
  const activeSecFailed = activeSecTrack?.status === "failed";

  const sourceList = useMemo(() => {
    const list: Array<{ page: number; quote: string; nodeText: string; inferred?: boolean }> = [];
    for (const sec of lesson.sections) {
      for (const n of sec.nodes) {
        list.push({
          page: n.source.page,
          quote: n.source.quote,
          nodeText: n.text,
          inferred: n.source.inferred,
        });
      }
    }
    return list;
  }, [lesson.sections]);

  const handleModeSwitch = (nextMode: StudioMode) => {
    setIsOverview(false);
    setMode(nextMode);
    if (nextMode !== "guided") {
      engine.pause();
    }
    if (nextMode !== "explore") {
      setInkTool("none");
    }
  };

  const handleAskStepSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = askInput.trim();
    if (!q || !activeSection) return;
    engine.pause();
    setAskLoading(true);
    try {
      const contextText = activeSection.nodes
        .map((n) => `${n.text}${n.detail ? ` (${n.detail})` : ""}: "${n.source.quote}"`)
        .join("\n");

      const boardCanvas = boardSurfaceRef.current?.exportToCanvas(1200) || null;
      const threeCanvas = lab3DRef.current?.captureFrameCanvas() || null;
      const overlayInkCanvas = stageInkRef.current?.exportInkCanvas(1200, 750) || null;

      let inkDataUrl: string | undefined;
      if (boardCanvas || threeCanvas || overlayInkCanvas) {
        const comp = document.createElement("canvas");
        comp.width = 1200;
        comp.height = 750;
        const cctx = comp.getContext("2d");
        if (cctx) {
          cctx.fillStyle = "#FCFBF8";
          cctx.fillRect(0, 0, comp.width, comp.height);
          if (boardCanvas && threeCanvas && stageSplit === "split") {
            cctx.drawImage(boardCanvas, 0, 0, 660, 750);
            cctx.drawImage(threeCanvas, 668, 0, 532, 750);
          } else if (threeCanvas && stageSplit === "3d") {
            cctx.drawImage(threeCanvas, 0, 0, comp.width, comp.height);
          } else if (boardCanvas) {
            cctx.drawImage(boardCanvas, 0, 0, comp.width, comp.height);
          }
          if (overlayInkCanvas) {
            cctx.drawImage(overlayInkCanvas, 0, 0, comp.width, comp.height);
          }
          inkDataUrl = comp.toDataURL("image/png");
        }
      }

      const hasAnyInk = inkHistory.count > 0 || stageInkHistory.count > 0;
      const res = await fetch("/api/reader-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookId: lesson.bookId,
          bookTitle: lesson.bookTitle,
          query: q,
          currentPageNumber: activeSection.nodes[0]?.source.page || 1,
          currentSegmentContent: `Section "${activeSection.title}":\n${contextText}${
            hasAnyInk
              ? "\n[Student drew an annotation or circled an area on the attached 2D/3D whiteboard image.]"
              : ""
          }`,
          selectedImage: inkDataUrl,
          language: lesson.language,
        }),
      });
      const data = await res.json();
      const reply =
        data?.answer ||
        `In "${activeSection.title}": ${activeSection.nodes.map((n) => n.text).join(" → ")}.`;
      setStickyAnswer({ question: q, answer: reply });
      setAskInput("");
      setShowAskBox(false);
    } catch {
      setStickyAnswer({
        question: q,
        answer: `Core takeaway for "${activeSection.title}": ${activeSection.nodes
          .map((n) => n.text)
          .join(" → ")}.`,
      });
      setShowAskBox(false);
    } finally {
      setAskLoading(false);
    }
  };

  const handleShareVideo = async (aspect: "16:9" | "9:16") => {
    if (videoExportPct !== null || !activeSection) return;
    engine.pause();
    setShowMoreMenu(false);
    setVideoExportPct(1);
    try {
      const res = await exportLessonVideo({
        aspect,
        title: lesson.title,
        sectionTitle: activeSection.title,
        durationMs: activeSecDurationMs,
        layout: activeOpsLayout,
        audioUrl: activeSecTrack?.audioUrl,
        captions: activeSecTrack?.cues || activeSection.script.map((s, i) => ({
          text: s.text,
          startMs: i * 3500,
          endMs: (i + 1) * 3500,
        })),
        capture3DFrame: () => lab3DRef.current?.captureFrameCanvas() || null,
        onProgress: (p) => setVideoExportPct(Math.max(1, Math.round(p * 100))),
      });
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${aspect} video clip!`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not export video clip."
      );
    } finally {
      setVideoExportPct(null);
    }
  };

  const handleExportStudySheet = async () => {
    const boardCanvas = boardSurfaceRef.current?.exportToCanvas(1600);
    const snap3dUrl = lab3DRef.current?.captureSnapshotDataUrl();

    if (!boardCanvas) {
      toast.info("Switch to 2D or Split view to export the study sheet.");
      return;
    }

    try {
      const out = document.createElement("canvas");
      const pad = 32;
      const bw = boardCanvas.width;
      const bh = boardCanvas.height;

      if (snap3dUrl) {
        const img3d = new Image();
        await new Promise<void>((resolve) => {
          img3d.onload = () => resolve();
          img3d.onerror = () => resolve();
          img3d.src = snap3dUrl;
        });

        const hasImg = img3d.width > 0 && img3d.height > 0;
        if (hasImg) {
          const rightW = Math.round(bw * 0.65);
          out.width = bw + rightW + pad * 3;
          out.height = bh + pad * 2 + 52;
          const ctx = out.getContext("2d");
          if (!ctx) return;
          ctx.fillStyle = "#F8F4E9";
          ctx.fillRect(0, 0, out.width, out.height);
          ctx.fillStyle = "#18181B";
          ctx.font = "bold 24px sans-serif";
          ctx.fillText(
            `${lesson.title} — ${activeSection?.title || ""}`,
            pad,
            38
          );
          ctx.drawImage(boardCanvas, pad, pad + 36, bw, bh);
          ctx.drawImage(img3d, bw + pad * 2, pad + 36, rightW, bh);
        } else {
          out.width = bw + pad * 2;
          out.height = bh + pad * 2;
          out.getContext("2d")?.drawImage(boardCanvas, pad, pad);
        }
      } else {
        out.width = bw + pad * 2;
        out.height = bh + pad * 2;
        const ctx = out.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#F8F4E9";
          ctx.fillRect(0, 0, out.width, out.height);
          ctx.drawImage(boardCanvas, pad, pad);
        }
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        out.toBlob((b) => resolve(b), "image/png")
      );
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ascleon-board-step-${engine.activeSectionIndex + 1}.png`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Study sheet PNG exported!");
    } catch {
      toast.error("Could not export PNG study sheet.");
    }
  };

  const handlePrintStudySheet = () => {
    const boardCanvas = boardSurfaceRef.current?.exportToCanvas(1600);
    if (!boardCanvas) {
      toast.error("Nothing on the board to print yet.");
      return;
    }
    const esc = (s: string) =>
      s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    const boardUrl = boardCanvas.toDataURL("image/png");
    const win = window.open("", "_blank", "width=1024,height=768");
    if (!win) {
      window.print();
      return;
    }
    const notesHtml = (activeSection?.nodes || [])
      .map(
        (n) =>
          `<li><strong>${esc(n.text)}</strong>${
            n.detail ? ` — ${esc(n.detail)}` : ""
          } <span style="color:#64748b;font-size:12px;">(p.${n.source.page})</span></li>`
      )
      .join("");
    const scriptHtml = (activeSection?.script || [])
      .map((s) => `<p>${esc(s.text)}</p>`)
      .join("");
    win.document.write(`<!doctype html><html><head><meta charset="utf-8" /><title>${esc(
      lesson.title
    )} — ${esc(activeSection?.title || "")}</title><style>
      body { font-family: system-ui, -apple-system, sans-serif; color: #18181b; margin: 28px; line-height: 1.5; }
      h1 { font-size: 20px; margin: 0 0 4px; }
      .meta { font-size: 12px; color: #52525b; margin-bottom: 16px; }
      img { width: 100%; max-width: 960px; border: 2px solid #18181b; border-radius: 10px; display: block; margin-bottom: 18px; }
      h2 { font-size: 15px; margin: 14px 0 6px; border-bottom: 1px solid #e4e4e7; padding-bottom: 4px; }
      ul { margin: 6px 0 14px; padding-left: 20px; }
      li { margin-bottom: 4px; font-size: 13px; }
      p { margin: 6px 0; font-size: 13px; color: #27272a; }
      @media print { body { margin: 12px; } }
    </style></head><body>
      <h1>${esc(lesson.title)} — ${esc(activeSection?.title || "")}</h1>
      <div class="meta">${esc(lesson.bookTitle)} · Step ${engine.activeSectionIndex + 1} of ${lesson.sections.length}</div>
      <img src="${boardUrl}" alt="Whiteboard study sheet" />
      ${notesHtml ? `<h2>Key Concepts</h2><ul>${notesHtml}</ul>` : ""}
      ${scriptHtml ? `<h2>Narration Summary</h2>${scriptHtml}` : ""}
      <script>window.onload = function () { window.focus(); window.print(); };</script>
    </body></html>`);
    win.document.close();
  };

  return (
    <div
      className={cn(
        "flex flex-col h-full bg-transparent text-[var(--study-text)] overflow-hidden rounded-[18px] border-[1.5px] border-[var(--study-panel-border)]",
        isCinema && "study-dotted-canvas fixed inset-0 z-50 rounded-none border-0 p-3 sm:p-5",
        className
      )}
    >
      {/* Top Living Board Header */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-[var(--study-pill-border)]/35 bg-[var(--study-surface)] backdrop-blur-xl px-3 py-2 text-[var(--study-text)]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="rounded-full border border-[var(--study-panel-border)] bg-[color:var(--orange)] px-2 py-0.5 font-mono text-[9px] font-black uppercase text-[#0f0e10] shrink-0">
            LIVING BOARD 2D+3D
          </span>
          <span
            dir="auto"
            className="truncate font-sans text-xs font-black text-[var(--study-text)] max-w-[180px] sm:max-w-[260px]"
          >
            {lesson.title}
          </span>
        </div>

        {/* Mode Switcher: Guided | Explore | Challenge */}
        <div className="flex items-center gap-0.5 rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] p-0.5">
          {(
            [
              { id: "guided", label: "Guided" },
              { id: "explore", label: "Explore" },
              { id: "challenge", label: "Challenge" },
            ] as Array<{ id: StudioMode; label: string }>
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleModeSwitch(m.id)}
              className={cn(
                "cursor-pointer rounded-full px-2.5 py-0.5 font-mono text-[9.5px] font-black uppercase transition-all",
                mode === m.id && !isOverview
                  ? "bg-[color:var(--orange)] text-[#0f0e10]"
                  : "text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
              )}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isGeneratingAudio && (
            <span className="hidden md:inline rounded-full border border-[var(--study-teal-border)] bg-[var(--study-teal-bg)] px-2 py-0.5 font-mono text-[9px] font-bold text-[var(--study-teal-text)]">
              Audio {readyCount}/{lesson.sections.length}
            </span>
          )}

          {/* Live 3D Lab Model Picker (always accessible, zero fake shapes) */}
          {mode !== "challenge" && !isOverview && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShow3DPicker((prev) => !prev)}
                title="Choose or search a real 3D organ, protein (RCSB PDB), or drug molecule (PubChem)"
                className={cn(
                  "cursor-pointer flex items-center gap-1 rounded-full border-[1.5px] px-2 py-0.5 font-mono text-[9.5px] font-black transition-colors",
                  show3DPicker || has3DScene
                    ? "border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10]"
                    : "border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
                )}
              >
                <Box className="size-3" />
                <span>{has3DScene ? "3D Lab" : "+ 3D Lab"}</span>
              </button>

              {show3DPicker && (
                <div className="absolute right-0 top-8 z-50 w-72 rounded-2xl border-2 border-[var(--study-panel-border)] bg-[var(--study-surface-solid)] p-2.5 text-[var(--study-text)] shadow-[var(--study-shadow-lg)]">
                  <div className="flex items-center justify-between gap-2 pb-1.5">
                    <span className="font-mono text-[9.5px] font-black uppercase text-[var(--study-text-muted)]">
                      Real 3D Library (35 Organs · PDB · PubChem)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShow3DPicker(false)}
                      className="cursor-pointer rounded-full p-0.5 text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                      aria-label="Close 3D model picker"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] px-2 py-1 focus-within:border-[#ff4c00]">
                    <Search className="size-3 text-[var(--study-text-muted)] shrink-0" />
                    <input
                      type="text"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="Heart, 1GZX, Aspirin..."
                      className="w-full bg-transparent text-xs font-medium text-[var(--study-text)] focus:outline-none"
                    />
                  </div>

                  {pickerSearch.trim().length >= 2 && (
                    <div className="mt-1.5 flex flex-col gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const q = pickerSearch.trim();
                          selectManualLabScene({
                            tier: "protein-3d",
                            pdbId: /^[a-z0-9]{4}$/i.test(q) ? q.toUpperCase() : "",
                            query: q,
                            title: `${q} — 3D Protein (RCSB PDB)`,
                            colorMode: "structure",
                            cam: "iso",
                          });
                        }}
                        className="cursor-pointer flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-left text-[11px] font-bold text-sky-300 hover:bg-sky-500/20"
                      >
                        <Dna className="size-3.5 shrink-0" />
                        <span className="truncate">
                          Search Protein (PDB): &ldquo;{pickerSearch.trim()}&rdquo;
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const q = pickerSearch.trim();
                          selectManualLabScene({
                            tier: "molecule-3d",
                            compoundName: q,
                            title: `${q} — 3D Molecule (PubChem)`,
                            style: "ball-and-stick",
                            cam: "iso",
                          });
                        }}
                        className="cursor-pointer flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-left text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/20"
                      >
                        <Atom className="size-3.5 shrink-0" />
                        <span className="truncate">
                          Search Drug / Molecule: &ldquo;{pickerSearch.trim()}&rdquo;
                        </span>
                      </button>
                    </div>
                  )}

                  <div className="mt-2 max-h-44 overflow-y-auto space-y-1 pr-0.5">
                    {filteredHubmapPacks.map((pack) => (
                      <button
                        key={pack.id}
                        type="button"
                        onClick={() =>
                          selectManualLabScene({
                            tier: "glb-anatomy",
                            packId: pack.id,
                            glbUrl: `/api/whiteboard/model-3d?pack=${encodeURIComponent(pack.id)}`,
                            title: pack.label,
                            cam: "iso",
                            highlightMeshes: pack.defaultMeshes,
                            attribution: pack.attribution,
                          })
                        }
                        className={cn(
                          "w-full cursor-pointer rounded-lg px-2 py-1 text-left text-[11px] font-semibold transition-colors",
                          activeLabScene?.tier === "glb-anatomy" &&
                            activeLabScene.packId === pack.id
                            ? "bg-[color:var(--orange)] text-[#0f0e10] font-black"
                            : "hover:bg-[var(--study-surface-muted)] text-[var(--study-text)]"
                        )}
                      >
                        {pack.label}
                      </button>
                    ))}
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-[var(--study-border)] pt-2">
                    <button
                      type="button"
                      onClick={() => selectManualLabScene(null)}
                      className="cursor-pointer rounded-lg border border-[var(--study-border-strong)] px-2 py-1 text-[10px] font-bold text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                    >
                      Auto Detect
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        selectManualLabScene({
                          tier: "none",
                          title: activeSection?.title || "2D Whiteboard",
                          reason: "Switched to focused 2D whiteboard view.",
                        })
                      }
                      className="cursor-pointer rounded-lg border border-[var(--study-border-strong)] px-2 py-1 text-[10px] font-bold text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                    >
                      2D Only
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Stage Split Toggle */}
          {mode !== "challenge" && !isOverview && has3DScene && (
            <div className="flex items-center rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] p-0.5">
              <button
                type="button"
                onClick={() => setStageSplit("split")}
                title="Split 2D Whiteboard + 3D Lab"
                className={cn(
                  "cursor-pointer rounded-full p-1 transition-colors",
                  stageSplit === "split"
                    ? "bg-[color:var(--orange)] text-[#0f0e10]"
                    : "text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                )}
              >
                <Columns2 className="size-3" />
              </button>
              <button
                type="button"
                onClick={() => setStageSplit("2d")}
                title="2D Handwritten Board Only"
                className={cn(
                  "cursor-pointer rounded-full px-1.5 py-0.5 font-mono text-[9px] font-black",
                  stageSplit === "2d"
                    ? "bg-[color:var(--orange)] text-[#0f0e10]"
                    : "text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                )}
              >
                2D
              </button>
              <button
                type="button"
                onClick={() => setStageSplit("3d")}
                title="3D Interactive Lab Only"
                className={cn(
                  "cursor-pointer rounded-full px-1.5 py-0.5 font-mono text-[9px] font-black",
                  stageSplit === "3d"
                    ? "bg-[color:var(--orange)] text-[#0f0e10]"
                    : "text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                )}
              >
                3D
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              engine.pause();
              setShowAskBox((prev) => !prev);
            }}
            title="Ask Mentor about this step"
            className={cn(
              "cursor-pointer flex items-center gap-1 rounded-full border-[1.5px] px-2 py-0.5 font-mono text-[9.5px] font-bold transition-colors",
              showAskBox
                ? "border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10]"
                : "border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
            )}
          >
            <MessageCircleQuestion className="size-3" />
            <span className="hidden sm:inline">Ask Step</span>
          </button>

          <button
            type="button"
            onClick={handleExportStudySheet}
            title="Export Study Sheet PNG (2D + 3D)"
            className="cursor-pointer rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] p-1 text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
          >
            <Download className="size-3.5" />
          </button>

          <button
            type="button"
            onClick={() => handleShareVideo("16:9")}
            disabled={videoExportPct !== null}
            title="Share as Narrated Video (16:9)"
            className="cursor-pointer flex items-center gap-1 rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] px-2 py-0.5 font-mono text-[9.5px] font-bold text-[var(--study-text)] hover:bg-[color:var(--orange)] hover:text-[#0f0e10] disabled:opacity-50"
          >
            {videoExportPct !== null ? (
              <>
                <Loader2 className="size-3 animate-spin" />
                <span>{videoExportPct}%</span>
              </>
            ) : (
              <>
                <Film className="size-3" />
                <span className="hidden md:inline">Video</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handlePrintStudySheet}
            title="Print / Save PDF Study Sheet"
            className="cursor-pointer rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] p-1 text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
          >
            <Printer className="size-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowSources((prev) => !prev)}
            title="Verified book sources"
            className={cn(
              "cursor-pointer flex items-center gap-1 rounded-full border-[1.5px] px-2 py-0.5 font-mono text-[9.5px] font-bold transition-colors",
              showSources
                ? "border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10]"
                : "border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
            )}
          >
            <BookOpen className="size-2.5" />
            <span className="hidden sm:inline">{sourceList.length}</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowMoreMenu((prev) => !prev)}
              title="Voice & lesson options"
              className="cursor-pointer rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] p-1 text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
            >
              <MoreHorizontal className="size-3.5" />
            </button>

            {showMoreMenu && (
              <div className="absolute right-0 top-8 z-40 w-60 rounded-2xl border-2 border-[var(--study-panel-border)] bg-[var(--study-surface-solid)] p-2.5 text-[var(--study-text)] shadow-[var(--study-shadow-lg)] flex flex-col gap-2">
                <div className="space-y-1">
                  <span className="block font-mono text-[9px] font-black uppercase text-[var(--study-text-muted)]">
                    Narrator Voice
                  </span>
                  <div className="flex items-center gap-1.5 rounded-xl border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] px-2 py-1 focus-within:border-[#ff4c00] focus-within:ring-2 focus-within:ring-[#ff4c00]/25">
                    {isSwitchingVoice ? (
                      <Loader2 className="size-3.5 animate-spin text-[color:var(--orange)] shrink-0" />
                    ) : (
                      <Volume2 className="size-3.5 text-[color:var(--orange)] shrink-0" />
                    )}
                    <select
                      value={lesson.activeVoiceId}
                      disabled={isSwitchingVoice}
                      onChange={(e) => {
                        setShowMoreMenu(false);
                        onChangeVoice(e.target.value);
                      }}
                      className="w-full cursor-pointer bg-transparent font-sans text-xs font-bold text-[var(--study-text)] focus:outline-none focus-visible:!outline-none focus-visible:!shadow-none"
                    >
                      {WHITEBOARD_NARRATOR_VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} · {v.tone}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[var(--study-border)]">
                  <button
                    type="button"
                    disabled={videoExportPct !== null}
                    onClick={() => handleShareVideo("16:9")}
                    className="cursor-pointer flex items-center justify-center gap-1 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-2 py-1.5 font-mono text-[9.5px] font-black uppercase hover:bg-[color:var(--orange)] hover:text-[#0f0e10] disabled:opacity-45"
                  >
                    <Film className="size-3" />
                    <span>16:9 MP4</span>
                  </button>
                  <button
                    type="button"
                    disabled={videoExportPct !== null}
                    onClick={() => handleShareVideo("9:16")}
                    className="cursor-pointer flex items-center justify-center gap-1 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-2 py-1.5 font-mono text-[9.5px] font-black uppercase hover:bg-[color:var(--orange)] hover:text-[#0f0e10] disabled:opacity-45"
                  >
                    <Film className="size-3" />
                    <span>9:16 Clip</span>
                  </button>
                </div>

                {onChangeScope && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      engine.pause();
                      onChangeScope();
                    }}
                    className="cursor-pointer flex items-center gap-2 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] px-2.5 py-1.5 font-mono text-[10px] font-black uppercase hover:bg-[var(--study-glass-hover)]"
                  >
                    <SlidersHorizontal className="size-3" />
                    <span>Change Scope</span>
                  </button>
                )}

                {onRegenerateLesson && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      engine.pause();
                      onRegenerateLesson();
                    }}
                    className="cursor-pointer flex items-center gap-2 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] px-2.5 py-1.5 font-mono text-[10px] font-black uppercase hover:bg-[color:var(--orange)] hover:text-[#0f0e10]"
                  >
                    <RefreshCw className="size-3" />
                    <span>Regenerate Lesson</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleCinema}
            title={isCinema ? "Exit fullscreen" : "Theater mode"}
            className="cursor-pointer rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] p-1 text-[var(--study-text)] hover:bg-[color:var(--orange)] hover:text-[#0f0e10]"
          >
            {isCinema ? (
              <Minimize2 className="size-3.5" />
            ) : (
              <Maximize2 className="size-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Explore Mode Unified Student Ink Toolbar (2D Board + 3D Lab Overlay!) */}
      {mode === "explore" && !isOverview && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--study-border)] bg-[var(--study-surface)] backdrop-blur-md px-3 py-1.5 text-xs text-[var(--study-text)]">
          <div className="flex items-center gap-1">
            <span className="font-mono text-[9.5px] font-black uppercase text-[var(--study-text-muted)] mr-1">
              {has3DScene && stageSplit !== "2d" ? "Annotate 2D+3D:" : "Annotate:"}
            </span>
            <button
              type="button"
              onClick={() => setInkTool((t) => (t === "pen" ? "none" : "pen"))}
              className={cn(
                "cursor-pointer flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold",
                inkTool === "pen"
                  ? "border-[var(--study-panel-border)] bg-[#ff4c00] text-[#0f0e10]"
                  : "border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] text-[var(--study-text)]"
              )}
            >
              <PenTool className="size-3" />
              <span>Pen</span>
            </button>
            <button
              type="button"
              onClick={() => setInkTool((t) => (t === "circle" ? "none" : "circle"))}
              className={cn(
                "cursor-pointer flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold",
                inkTool === "circle"
                  ? "border-[var(--study-panel-border)] bg-[#ff4c00] text-[#0f0e10]"
                  : "border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] text-[var(--study-text)]"
              )}
            >
              <CircleDot className="size-3" />
              <span>Circle</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setInkTool((t) => (t === "highlighter" ? "none" : "highlighter"))
              }
              className={cn(
                "cursor-pointer flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold",
                inkTool === "highlighter"
                  ? "border-[#18181B] bg-[#FEF08A] text-[#18181B]"
                  : "border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] text-[var(--study-text)]"
              )}
            >
              <Highlighter className="size-3" />
              <span>Highlight</span>
            </button>
            <button
              type="button"
              onClick={() => setInkTool((t) => (t === "eraser" ? "none" : "eraser"))}
              className={cn(
                "cursor-pointer flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold",
                inkTool === "eraser"
                  ? "border-[var(--study-panel-border)] bg-[var(--study-text)] text-[var(--study-surface-solid)]"
                  : "border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] text-[var(--study-text)]"
              )}
            >
              <Eraser className="size-3" />
              <span>Eraser</span>
            </button>

            <div className="flex items-center gap-1 ml-1.5">
              {INK_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={c.label}
                  onClick={() => {
                    setInkColor(c.hex);
                    if (inkTool === "none" || inkTool === "eraser") setInkTool("pen");
                  }}
                  className={cn(
                    "size-4 rounded-full border-2 cursor-pointer transition-transform",
                    inkColor === c.hex ? "border-[var(--study-panel-border)] scale-125" : "border-[var(--study-border)]"
                  )}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1">
            {(() => {
              const useStageOverlay = has3DScene && stageSplit !== "2d";
              const canUndo = useStageOverlay ? stageInkHistory.canUndo : inkHistory.canUndo;
              const canRedo = useStageOverlay ? stageInkHistory.canRedo : inkHistory.canRedo;
              const count = useStageOverlay ? stageInkHistory.count : inkHistory.count;
              return (
                <>
                  <button
                    type="button"
                    disabled={!canUndo}
                    onClick={() =>
                      useStageOverlay
                        ? stageInkRef.current?.undo()
                        : boardSurfaceRef.current?.undoInk()
                    }
                    title="Undo stroke"
                    className="cursor-pointer rounded-full border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] text-[var(--study-text)] p-1 disabled:opacity-35"
                  >
                    <Undo2 className="size-3" />
                  </button>
                  <button
                    type="button"
                    disabled={!canRedo}
                    onClick={() =>
                      useStageOverlay
                        ? stageInkRef.current?.redo()
                        : boardSurfaceRef.current?.redoInk()
                    }
                    title="Redo stroke"
                    className="cursor-pointer rounded-full border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] text-[var(--study-text)] p-1 disabled:opacity-35"
                  >
                    <Redo2 className="size-3" />
                  </button>
                  <button
                    type="button"
                    disabled={count === 0}
                    onClick={() => {
                      if (useStageOverlay) stageInkRef.current?.clear();
                      else boardSurfaceRef.current?.clearInk();
                    }}
                    title="Clear all ink"
                    className="cursor-pointer rounded-full border border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] p-1 text-red-500 disabled:opacity-35"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </>
              );
            })()}
            <button
              type="button"
              onClick={() => {
                engine.pause();
                setShowAskBox(true);
              }}
              title="Ask AI about your circled area or step"
              className="cursor-pointer flex items-center gap-1 rounded-full border border-[var(--study-panel-border)] bg-[color:var(--orange)] px-2 py-0.5 font-mono text-[10px] font-black text-[#0f0e10] transition-transform hover:brightness-105"
            >
              <MessageCircleQuestion className="size-3" />
              <span>
                {stageInkHistory.count > 0 || inkHistory.count > 0
                  ? "Ask Circled"
                  : "Ask Sketch"}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Main Living Stage */}
      <div
        ref={stageBoxRef}
        className="study-dotted-canvas relative flex-1 min-h-[260px] p-2 sm:p-3 overflow-hidden"
      >
        {isOverview ? (
          <div className="size-full rounded-[14px] overflow-hidden border-2 border-[var(--study-panel-border)]">
            <LessonBoardCanvas
              lesson={lesson}
              layout={macroLayout}
              timeline={timeline}
              isOverview={true}
              isPlaying={false}
              onNavigateToPage={onNavigateToPage}
              onSelectSection={(idx) => {
                setIsOverview(false);
                setMode("guided");
                engine.selectSection(idx);
              }}
            />
          </div>
        ) : mode === "challenge" && activeChallenge && activeSection ? (
          <div
            className={cn(
              "grid size-full gap-2.5",
              isCinema ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"
            )}
          >
            <BoardChallengePanel
              challenge={activeChallenge}
              sectionTitle={activeSection.title}
            />
            {isCinema && has3DScene && activeLabScene && (
              <LabScene3D
                ref={lab3DRef}
                scene={activeLabScene}
                section={activeSection}
                links={lesson.links}
                activeNodeId={timeline.activeNodeId || tetheredNodeId}
                focused3dId={focused3dId}
                timelineFraction={sectionFraction}
                language={lesson.language}
                onSelectStructure={(id) => {
                  const matched = activeSection.nodes.find((n) => n.id === id);
                  if (matched) setTetheredNodeId(matched.id);
                }}
                onNavigateToPage={onNavigateToPage}
              />
            )}
          </div>
        ) : (
          <div
            className={cn(
              "grid size-full gap-2.5 relative",
              stageSplit === "split" && has3DScene
                ? isCinema
                  ? "grid-cols-1 lg:grid-cols-[1.25fr_1fr]"
                  : "grid-cols-1 grid-rows-[1fr_1fr] xl:grid-cols-[1.2fr_1fr] xl:grid-rows-1"
                : "grid-cols-1"
            )}
          >
            {(!has3DScene || stageSplit !== "3d") && (
              <div className="flex items-center justify-center min-h-0 min-w-0">
                <HandwrittenBoardSurface
                  ref={boardSurfaceRef}
                  layout={activeOpsLayout}
                  fraction={sectionFraction}
                  isPlaying={engine.isPlaying}
                  isPosterFull={isPosterFull}
                  activeNodeId={timeline.activeNodeId || tetheredNodeId}
                  inkTool={
                    mode === "explore" && (!has3DScene || stageSplit === "2d")
                      ? ((inkTool === "circle" ? "pen" : inkTool) as InkTool)
                      : "none"
                  }
                  inkColor={inkColor}
                  onSelectNode={(nodeId, target3dId) => {
                    setTetheredNodeId(nodeId);
                    setFocused3dId(target3dId || nodeId);
                  }}
                  onNavigateToPage={onNavigateToPage}
                  onInkHistoryChange={setInkHistory}
                />
              </div>
            )}

            {has3DScene && stageSplit !== "2d" && activeLabScene && activeSection && (
              <div className="min-h-0 min-w-0">
                <LabScene3D
                  ref={lab3DRef}
                  scene={activeLabScene}
                  section={activeSection}
                  links={lesson.links}
                  activeNodeId={timeline.activeNodeId || tetheredNodeId}
                  focused3dId={focused3dId}
                  timelineFraction={sectionFraction}
                  language={lesson.language}
                  onSelectStructure={(id) => {
                    const matched = activeSection.nodes.find((n) => n.id === id);
                    if (matched) setTetheredNodeId(matched.id);
                    else setFocused3dId(id);
                  }}
                  onNavigateToPage={onNavigateToPage}
                />
              </div>
            )}

            {has3DScene && stageSplit !== "2d" && (
              <StageInkOverlay
                ref={stageInkRef}
                tool={mode === "explore" ? inkTool : "none"}
                color={inkColor}
                onHistoryChange={setStageInkHistory}
              />
            )}
          </div>
        )}

        {/* 1-Tap AudioContext Unlock Overlay when browser suspended autoplay after async prep */}
        {engine.needsAudioUnlock && !isOverview && (
          <div className="absolute inset-0 z-[25] flex items-center justify-center bg-black/15 backdrop-blur-[2px] p-4">
            <button
              type="button"
              onClick={() => {
                warmLessonAudioContext();
                setMode("guided");
                engine.togglePlay();
              }}
              className="cursor-pointer flex items-center gap-2.5 rounded-full border-2 border-[var(--study-panel-border)] bg-[color:var(--orange)] px-5 py-2.5 font-sans text-xs sm:text-sm font-black text-[#0f0e10] shadow-[var(--study-shadow-lg)] hover:scale-[1.03] transition-transform"
            >
              <Play className="size-4 stroke-[2.5] fill-current" />
              <span>Tap to Start Lesson with Voice</span>
              <Volume2 className="size-4 stroke-[2.5]" />
            </button>
          </div>
        )}

        {/* Voice Buffering Badge while current section audio generates or decodes */}
        {engine.isBuffering && !engine.needsAudioUnlock && !isOverview && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-full border border-[var(--study-panel-border)] bg-[var(--study-surface)] backdrop-blur-md px-3.5 py-1 text-[11px] font-bold text-[var(--study-text)] shadow-[var(--study-shadow)]">
            <Loader2 className="size-3.5 animate-spin text-[color:var(--orange)]" />
            <span>Loading narrator voice…</span>
          </div>
        )}

        {/* Active Section Failed Audio Notice (never blocks playback thanks to Virtual Clock!) */}
        {activeSecFailed && !isOverview && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-full border border-[var(--study-amber-border)] bg-[var(--study-amber-bg)] backdrop-blur-md px-3 py-1 text-[10.5px] font-bold text-[var(--study-amber-text)] shadow-sm">
            <AlertTriangle className="size-3" />
            <span>Silent clock active (audio retrying).</span>
            <button
              type="button"
              onClick={() => onRetrySectionAudio(engine.activeSectionIndex)}
              className="cursor-pointer rounded-full border border-[var(--study-amber-border)] bg-[var(--study-surface-solid)] text-[var(--study-text)] px-2 py-0.5 font-mono text-[9.5px] font-black uppercase"
            >
              Retry Audio
            </button>
          </div>
        )}

        {/* Floating 1-Line Caption Overlay */}
        {showCaptions && !isOverview && timeline.activeCue && (
          <div className="pointer-events-none absolute inset-x-4 bottom-3 z-20 flex justify-center">
            <div
              dir="auto"
              className="ascleon-bidi max-w-2xl truncate rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface)] px-4 py-1.5 text-xs font-semibold text-[var(--study-text)] shadow-[var(--study-shadow)] backdrop-blur-md"
            >
              {timeline.activeCue.text}
            </div>
          </div>
        )}

        {/* Sticky-Note Mentor Answer Overlay */}
        {stickyAnswer && (
          <div className="absolute bottom-3 right-3 z-30 w-80 max-w-[90%] rounded-2xl border-2 border-[var(--study-panel-border)] bg-[var(--study-surface-solid)] p-3 text-[var(--study-text)] shadow-[var(--study-shadow-lg)]">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="flex items-center gap-1 font-mono text-[9.5px] font-black uppercase text-[#ff4c00]">
                <Sparkles className="size-3" />
                <span>Mentor Sticky Note</span>
              </span>
              <button
                type="button"
                onClick={() => setStickyAnswer(null)}
                className="cursor-pointer rounded-full p-0.5 hover:bg-[var(--study-glass-hover)]"
              >
                <X className="size-3.5" />
              </button>
            </div>
            <div dir="auto" className="text-[11px] font-black text-[var(--study-text)] mb-1">
              Q: {stickyAnswer.question}
            </div>
            <div
              dir="auto"
              className="max-h-36 overflow-y-auto text-[11.5px] leading-relaxed text-[var(--study-text-soft)]"
            >
              {stickyAnswer.answer}
            </div>
          </div>
        )}

        {/* Ask Step Prompt Input */}
        {showAskBox && (
          <form
            onSubmit={handleAskStepSubmit}
            className="absolute top-3 right-3 z-30 flex items-center gap-1.5 rounded-full border-2 border-[var(--study-panel-border)] bg-[var(--study-surface-solid)] p-1 pl-3.5 shadow-[var(--study-shadow-lg)] w-72 max-w-[92%] focus-within:border-[#ff4c00] focus-within:ring-2 focus-within:ring-[#ff4c00]/30 transition-colors"
          >
            <input
              type="text"
              value={askInput}
              onChange={(e) => setAskInput(e.target.value)}
              placeholder={`Ask about "${activeSection?.title || "this step"}"…`}
              className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-[var(--study-text)] placeholder:text-[var(--study-text-muted)] focus:outline-none focus-visible:!outline-none focus-visible:!shadow-none"
            />
            <button
              type="submit"
              disabled={askLoading || !askInput.trim()}
              className="cursor-pointer rounded-full bg-[#ff4c00] p-1.5 text-[#0f0e10] disabled:opacity-45"
            >
              {askLoading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Send className="size-3.5" />
              )}
            </button>
          </form>
        )}

        {/* Collapsible Sources & Citations Drawer */}
        {showSources && (
          <div className="absolute inset-y-0 right-0 z-30 w-full max-w-sm border-l-2 border-[var(--study-panel-border)] bg-[var(--study-surface-solid)] text-[var(--study-text)] shadow-[var(--study-shadow-lg)] flex flex-col">
            <div className="flex items-center justify-between border-b border-[var(--study-border)] px-3.5 py-2.5">
              <span className="font-mono text-[10px] font-black uppercase tracking-wider">
                Book Grounding & 3D Lab Info
              </span>
              <button
                type="button"
                onClick={() => setShowSources(false)}
                className="cursor-pointer rounded-full p-1 hover:bg-[var(--study-glass-hover)]"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {activeLabScene && (
                <div className="rounded-xl border border-[var(--study-teal-border)] bg-[var(--study-teal-bg)] p-2.5 text-[11px] text-[var(--study-teal-text)]">
                  <div className="flex items-center gap-1 font-mono text-[9.5px] font-black uppercase">
                    <Box className="size-3" />
                    <span>Active Lab Tier: {activeLabScene.tier}</span>
                  </div>
                  <div className="font-semibold mt-0.5 text-[var(--study-text)]">{activeLabScene.title}</div>
                </div>
              )}

              {sourceList.map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span dir="auto" className="font-bold text-[var(--study-text)]">
                      {item.nodeText}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigateToPage?.(item.page)}
                      className="cursor-pointer shrink-0 rounded-full border border-[var(--study-pill-border)] bg-[var(--study-surface-solid)] px-2 py-0.5 font-mono text-[10px] font-black text-[var(--study-text)] hover:bg-[color:var(--orange)] hover:text-[#0f0e10]"
                    >
                      p.{item.page}
                    </button>
                  </div>
                  <p dir="auto" className="text-[11px] italic text-[var(--study-text-soft)]">
                    &ldquo;{item.quote}&rdquo;
                  </p>
                  {item.inferred && (
                    <span className="inline-block rounded bg-[var(--study-amber-bg)] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[var(--study-amber-text)]">
                      Synthesized from page context
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Slim Bottom Transport Bar */}
      <div className="flex flex-col gap-1.5 border-t-[1.5px] border-[var(--study-pill-border)]/35 bg-[var(--study-surface)] backdrop-blur-xl px-3 py-2 text-[var(--study-text)]">
        {/* Section Step Markers */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {lesson.sections.map((sec, idx) => {
            const secAudio = sectionTracks[idx];
            const isReady = secAudio?.status === "ready";
            const isFailed = secAudio?.status === "failed";
            const isActive = idx === engine.activeSectionIndex && !isOverview;

            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => {
                  setIsOverview(false);
                  engine.selectSection(idx);
                }}
                className={cn(
                  "cursor-pointer shrink-0 flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-black transition-all",
                  isActive
                    ? "border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10] shadow-xs"
                    : isFailed
                    ? "border-[var(--study-amber-border)] bg-[var(--study-amber-bg)] text-[var(--study-amber-text)]"
                    : isReady
                    ? "border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] hover:border-[var(--study-panel-border)]"
                    : "border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text-muted)]"
                )}
              >
                <span>{String(idx + 1).padStart(2, "0")}</span>
                {!isReady && !isFailed && (
                  <Loader2 className="size-2.5 animate-spin" />
                )}
                <span
                  dir="auto"
                  className="max-w-[130px] truncate hidden sm:inline font-sans font-bold"
                >
                  {sec.title}
                </span>
              </button>
            );
          })}
        </div>

        {/* Transport Controls */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                warmLessonAudioContext();
                if (isOverview) {
                  setIsOverview(false);
                  setMode("guided");
                  engine.restart();
                } else {
                  setMode("guided");
                  engine.togglePlay();
                }
              }}
              className="cursor-pointer flex items-center gap-1.5 rounded-full border-2 border-[var(--study-panel-border)] bg-[color:var(--orange)] px-3 py-1 font-mono text-[11px] font-black uppercase text-[#0f0e10] shadow-[var(--study-active-shadow)] hover:scale-[1.02] transition-transform"
            >
              {engine.isPlaying ? (
                <>
                  <Pause className="size-3.5 stroke-[2.5]" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="size-3.5 stroke-[2.5] fill-current" />
                  <span>{isOverview ? "Replay" : "Play"}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setIsOverview(false);
                setMode("guided");
                engine.restart();
              }}
              title="Restart lesson"
              className="cursor-pointer rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] p-1.5 text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
            >
              <RotateCcw className="size-3.5 stroke-[2.5]" />
            </button>

            <span className="font-mono text-[10.5px] font-bold text-[var(--study-text-muted)] ml-1">
              {formatMs(elapsedMs)} / {formatMs(totalDurationMs)}
              {engine.isVirtualClock && engine.isPlaying ? " (Visual)" : ""}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const idx = SPEEDS.indexOf(playbackSpeed);
                setPlaybackSpeed(SPEEDS[(idx + 1) % SPEEDS.length]);
              }}
              title="Playback speed"
              className="cursor-pointer rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] px-2 py-1 font-mono text-[10px] font-black text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
            >
              {playbackSpeed}x
            </button>

            <button
              type="button"
              onClick={() => setShowCaptions((prev) => !prev)}
              title="Toggle 1-line overlay captions"
              className={cn(
                "cursor-pointer rounded-full border-[1.5px] p-1.5 transition-colors",
                showCaptions
                  ? "border-[var(--study-panel-border)] bg-[color:var(--mint)] text-[#0f0e10]"
                  : "border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
              )}
            >
              <Captions className="size-3.5 stroke-[2.5]" />
            </button>

            <button
              type="button"
              onClick={() => {
                setIsOverview((prev) => {
                  const next = !prev;
                  if (next) engine.pause();
                  return next;
                });
              }}
              title="Full lesson macro map"
              className={cn(
                "cursor-pointer rounded-full border-[1.5px] px-2.5 py-1 font-mono text-[10px] font-black uppercase flex items-center gap-1 transition-colors",
                isOverview
                  ? "border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10]"
                  : "border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
              )}
            >
              <LayoutGrid className="size-3 stroke-[2.5]" />
              <span className="hidden sm:inline">Full Map</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
