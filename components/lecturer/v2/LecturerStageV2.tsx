"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  useReactFlow,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { useStudyWorkspace } from "@/components/reader/StudyWorkspaceContext";
import { useLectureLifecycle } from "@/hooks/lecturer/useLectureLifecycle";
import { useLiveInterlude } from "@/hooks/lecturer/useLiveInterlude";
import { usePlaybackClock } from "@/hooks/lecturer/usePlaybackClock";
import type { StudyLanguage } from "@/lib/language";
import type { BoardOp } from "@/types/lesson-board";
import {
  LECTURER_LOOKAHEAD_BEATS,
  LECTURER_MIN_PRELOAD_BEATS,
  type CueTimelineV2,
  type HighYieldSuggestion,
  type LectureOutlineItem,
  type LectureScope,
  type LectureSectionSpec,
  type LecturerPermissions,
  type OculusViseme,
  type ProfessorGestureClip,
  type QuizCheckpointSpec,
  type ScopedPageDigest,
  type VisualExhibitSpecV2,
} from "@/types/lecturer";
import { TopicScopeGate } from "../TopicScopeGate";
import {
  CheckpointQuizCard,
  HighYieldNoteToast,
  LiveInterludePanel,
} from "./InteractivePedagogyBar";
import { LectureStageHud } from "./LectureStageHud";
import { LivingDoctor3D } from "./LivingDoctor3D";
import { PreparationLobby } from "./PreparationLobby";
import { VisualExhibitOverlay } from "./VisualExhibitOverlay";

export interface LecturerCanvasV2Props {
  language: StudyLanguage;
  voiceId?: string;
  blueprint?: { topicMap?: { topics?: unknown }; chapterMap?: unknown } | null;
  initialStudyScope?: {
    type: "page" | "range" | "topic";
    startPage: number;
    endPage: number;
    topicTitle?: string;
  };
  scopedSegments?: ScopedPageDigest[];
  requestedExternalScope?: LectureScope | null;
  onActiveScopeChange?: (scope: LectureScope | null) => void;
  onLanguageChange?: (lang: StudyLanguage) => void;
  onVoiceChange?: (voiceId: string) => void;
}

interface ExhibitNodeData {
  exhibit: VisualExhibitSpecV2;
  boardOps: BoardOp[];
  groundingSources?: LectureSectionSpec["groundingSources"];
  revealedCount: number;
  theme: "slate" | "editorial";
  isActive: boolean;
  [key: string]: unknown;
}

function ExhibitCanvasNode({ data }: NodeProps<Node<ExhibitNodeData>>) {
  return (
    <div className="w-[500px] select-text">
      <VisualExhibitOverlay
        exhibit={data.exhibit}
        boardOps={data.boardOps}
        groundingSources={data.groundingSources}
        revealedCount={data.revealedCount}
        theme={data.theme}
        isActive={data.isActive}
      />
    </div>
  );
}

const V2_NODE_TYPES = {
  exhibitV2: ExhibitCanvasNode,
} as unknown as NodeTypes;

function buildFallbackTimeline(section: LectureSectionSpec): CueTimelineV2 {
  const dur = section.audioDurationMs || 10_000;
  return {
    visemeTrack: [],
    gestureTrack: [{ atMs: 0, clip: "explain_gesture" }],
    exhibitTrack: section.boardOps.map((_, idx) => ({
      atMs: Math.round((idx / Math.max(1, section.boardOps.length)) * dur),
      exhibitId: `exhibit-${section.sectionIndex}`,
      op: "highlight_pin",
      progressMs: 500,
      payloadIndex: idx,
    })),
    cameraTrack: [{ atMs: 0, mode: "podium", focusExhibitId: `exhibit-${section.sectionIndex}`, zoom: 1.1, easeMs: 700 }],
    interactiveTrack: [],
    sentenceBoundariesMs: [0],
  };
}

function getBeatPosition(index: number) {
  const col = index % 3;
  const row = Math.floor(index / 3);
  return { x: col * 580 + 80, y: row * 520 + 80 };
}

export function LecturerStageV2({
  language,
  voiceId,
  blueprint,
  initialStudyScope,
  scopedSegments = [],
  requestedExternalScope,
  onActiveScopeChange,
  onLanguageChange,
  onVoiceChange,
}: LecturerCanvasV2Props) {
  const { bookId, bookTitle, totalPages, currentPage, addAnnotation, recordQuizAttempt } =
    useStudyWorkspace();
  const reactFlow = useReactFlow();

  const lifecycle = useLectureLifecycle(
    initialStudyScope
      ? {
          type: initialStudyScope.type === "topic" ? "topic" : "range",
          topicTitle: initialStudyScope.topicTitle,
          startPage: initialStudyScope.startPage,
          endPage: initialStudyScope.endPage,
        }
      : requestedExternalScope ?? undefined
  );

  const [outline, setOutline] = useState<LectureOutlineItem[]>([]);
  const [sectionsMap, setSectionsMap] = useState<Record<number, LectureSectionSpec>>({});
  const [revealedCounts, setRevealedCounts] = useState<Record<number, number>>({});
  const [boardTheme, setBoardTheme] = useState<"slate" | "editorial">("slate");
  const [showMiniMap, setShowMiniMap] = useState(false);

  const [doctorMode, setDoctorMode] = useState<"spotlight" | "podium">("spotlight");
  const [activeClip, setActiveClip] = useState<ProfessorGestureClip>("idle_breath");
  const [activeViseme, setActiveViseme] = useState<OculusViseme>("viseme_sil");
  const [visemeWeight, setVisemeWeight] = useState(0);

  const [activeNoteToast, setActiveNoteToast] = useState<{
    beatIndex: number;
    suggestion: HighYieldSuggestion;
    isPinned: boolean;
  } | null>(null);
  const [activeQuiz, setActiveQuiz] = useState<{
    beatIndex: number;
    quiz: QuizCheckpointSpec;
    selectedIndex: number | null;
    skipped: boolean;
  } | null>(null);

  const sessionIdRef = useRef<string | null>(null);
  sessionIdRef.current = lifecycle.sessionId;
  const outlineRef = useRef<LectureOutlineItem[]>([]);
  outlineRef.current = outline;
  const sectionsRef = useRef<Record<number, LectureSectionSpec>>({});
  sectionsRef.current = sectionsMap;
  const audioBuffersRef = useRef<Map<number, AudioBuffer>>(new Map());
  const compilingIndicesRef = useRef<Set<number>>(new Set());
  const decodeCtxRef = useRef<AudioContext | null>(null);

  const decodeBeatAudioBuffer = useCallback(
    async (audioUrl: string | undefined, fallbackDurationMs: number): Promise<AudioBuffer> => {
      if (!decodeCtxRef.current && typeof window !== "undefined") {
        const AudioCtx =
          window.AudioContext ||
          (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) decodeCtxRef.current = new AudioCtx();
      }
      const ctx = decodeCtxRef.current;
      if (ctx && audioUrl) {
        try {
          const resp = await fetch(audioUrl);
          if (resp.ok) {
            const arr = await resp.arrayBuffer();
            return await ctx.decodeAudioData(arr);
          }
        } catch {
          // Fall through to silent rhythmic cadence buffer
        }
      }
      const sr = ctx?.sampleRate ?? 24_000;
      const len = Math.max(sr, Math.round((Math.max(3000, fallbackDurationMs) / 1000) * sr));
      if (ctx) {
        return ctx.createBuffer(1, len, sr);
      }
      // Minimal SSR-safe fallback
      return new AudioBuffer({ length: len, numberOfChannels: 1, sampleRate: sr });
    },
    []
  );

  const ensureBeatCompiled = useCallback(
    async (idx: number): Promise<LectureSectionSpec | null> => {
      const sid = sessionIdRef.current;
      if (!sid || idx < 0 || idx >= outlineRef.current.length) return null;
      if (sectionsRef.current[idx] && audioBuffersRef.current.has(idx)) {
        return sectionsRef.current[idx];
      }
      if (compilingIndicesRef.current.has(idx)) return null;

      compilingIndicesRef.current.add(idx);
      try {
        const res = await fetch(`/api/lecturer/sessions/${sid}/compile-section`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sectionIndex: idx }),
        });
        if (!res.ok) return null;
        const json = (await res.json()) as { section?: LectureSectionSpec };
        const section = json.section;
        if (!section) return null;

        const buf = await decodeBeatAudioBuffer(section.audioUrl, section.audioDurationMs || 9000);
        audioBuffersRef.current.set(idx, buf);
        setSectionsMap((prev) => ({ ...prev, [idx]: section }));
        return section;
      } catch {
        return null;
      } finally {
        compilingIndicesRef.current.delete(idx);
      }
    },
    [decodeBeatAudioBuffer]
  );

  const scheduleLookahead = useCallback(
    (currentIdx: number) => {
      for (let offset = 1; offset <= LECTURER_LOOKAHEAD_BEATS; offset++) {
        const targetIdx = currentIdx + offset;
        if (targetIdx < outlineRef.current.length && !sectionsRef.current[targetIdx]) {
          void ensureBeatCompiled(targetIdx);
        }
      }
    },
    [ensureBeatCompiled]
  );

  const playBeatAtIndex = useCallback(
    async (idx: number) => {
      let section: LectureSectionSpec | undefined | null = sectionsRef.current[idx];
      if (!section || !audioBuffersRef.current.has(idx)) {
        section = await ensureBeatCompiled(idx);
      }
      const buffer = audioBuffersRef.current.get(idx);
      if (!section || !buffer) {
        lifecycle.completeLecture();
        return;
      }

      const timeline = section.cueTimeline ?? buildFallbackTimeline(section);
      setRevealedCounts((prev) => ({ ...prev, [idx]: Math.max(prev[idx] ?? 1, 1) }));
      setDoctorMode(idx === 0 ? "spotlight" : "podium");
      clockRef.current?.loadBeatAudio(buffer, timeline, idx);
      await clockRef.current?.play(0);
      scheduleLookahead(idx);
    },
    [ensureBeatCompiled, lifecycle, scheduleLookahead]
  );

  const clock = usePlaybackClock({
    onVisemeChange: (v, w) => {
      setActiveViseme(v);
      setVisemeWeight(w);
    },
    onGestureCue: (cue) => setActiveClip(cue.clip),
    onExhibitCue: (cue) => {
      const idx = clockRef.current?.beatIndex ?? 0;
      setRevealedCounts((prev) => ({
        ...prev,
        [idx]: Math.max(prev[idx] ?? 1, (cue.payloadIndex ?? 0) + 1),
      }));
    },
    onCameraCue: (cue) => {
      setDoctorMode(cue.mode);
      if (cue.mode === "podium") {
        const idx = clockRef.current?.beatIndex ?? 0;
        const pos = getBeatPosition(idx);
        reactFlow.setCenter(pos.x + 250, pos.y + 190, {
          zoom: cue.zoom,
          duration: cue.easeMs,
        });
      }
    },
    onInteractiveCue: (cue) => {
      const idx = clockRef.current?.beatIndex ?? 0;
      const section = sectionsRef.current[idx];
      if (!section) return;

      if (cue.type === "note_toast" && section.highYieldSuggestions?.[0]) {
        setActiveNoteToast({
          beatIndex: idx,
          suggestion: section.highYieldSuggestions[0],
          isPinned: false,
        });
      } else if (cue.type === "checkpoint_quiz" && section.quizSpec) {
        clockRef.current?.pause();
        lifecycle.pauseLecture();
        setActiveQuiz({
          beatIndex: idx,
          quiz: section.quizSpec,
          selectedIndex: null,
          skipped: false,
        });
      }
    },
    onBeatEnded: (finishedIdx) => {
      if (finishedIdx + 1 < outlineRef.current.length) {
        void playBeatAtIndex(finishedIdx + 1);
      } else {
        setDoctorMode("spotlight");
        setActiveClip("idle_breath");
        lifecycle.completeLecture();
      }
    },
  });

  const clockRef = useRef<typeof clock | null>(null);
  clockRef.current = clock;

  const handleResumeFromInterlude = useCallback(async () => {
    const snapshot = lifecycle.interludeSnapshot;
    interlude.endInterlude();
    lifecycle.exitInterlude();
    setActiveClip("explain_gesture");
    if (snapshot) {
      await clock.resumeFromSnapshot(snapshot);
    } else {
      await clock.play();
    }
  }, [clock, lifecycle]);

  const interlude = useLiveInterlude({
    sessionId: lifecycle.sessionId,
    bookId,
    bookTitle,
    lockedScope: lifecycle.lockedScope,
    language,
    voiceName: voiceId,
    onAutoResume: () => {
      void handleResumeFromInterlude();
    },
  });

  // Notify Scope Lock non-blocking prompt if user scrolls PDF outside locked scope
  useEffect(() => {
    lifecycle.notifyPdfPageChanged(currentPage);
  }, [currentPage, lifecycle.notifyPdfPageChanged]);

  useEffect(() => {
    onActiveScopeChange?.(lifecycle.lockedScope);
  }, [lifecycle.lockedScope, onActiveScopeChange]);

  useEffect(() => {
    if (requestedExternalScope && lifecycle.state === "PICKING_SCOPE") {
      lifecycle.setDraftScope(requestedExternalScope);
    }
  }, [requestedExternalScope, lifecycle.state, lifecycle.setDraftScope]);

  const handleScopeGateStart = useCallback(
    async (scope: LectureScope, permissions: LecturerPermissions) => {
      lifecycle.lockScope(scope);
      setOutline([]);
      setSectionsMap({});
      setRevealedCounts({});
      audioBuffersRef.current.clear();
      compilingIndicesRef.current.clear();

      try {
        const res = await fetch("/api/lecturer/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookId,
            scope,
            currentPage,
            language,
            voiceId,
            mode: "legacy",
            permissions: { ...permissions, syncPdfPages: false },
          }),
        });

        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          lifecycle.failLecture(errJson.error || `Could not start lecture (${res.status})`);
          return;
        }

        const reader = res.body?.getReader();
        if (!reader) {
          lifecycle.failLecture("Streaming session response unavailable.");
          return;
        }

        const decoder = new TextDecoder();
        let bufferText = "";
        let resolvedSessionId: string | null = null;
        let resolvedOutline: LectureOutlineItem[] = [];
        let readyCount = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          bufferText += decoder.decode(value, { stream: true });
          const lines = bufferText.split("\n");
          bufferText = lines.pop() ?? "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            const evt = JSON.parse(trimmed) as Record<string, unknown>;
            if (evt.type === "outline_ready") {
              resolvedSessionId = String(evt.sessionId || "");
              resolvedOutline = Array.isArray(evt.outline)
                ? (evt.outline as LectureOutlineItem[])
                : [];
              setOutline(resolvedOutline);
              sessionIdRef.current = resolvedSessionId;
              lifecycle.updateLobby({
                phase: "grounding_references",
                sessionId: resolvedSessionId,
                totalBeats: resolvedOutline.length,
                targetBufferBeats: Math.min(LECTURER_MIN_PRELOAD_BEATS, Math.max(1, resolvedOutline.length)),
                readyBeats: 0,
              });
            } else if (evt.type === "section_ready") {
              const sec = evt.section as LectureSectionSpec;
              const audioBuf = await decodeBeatAudioBuffer(
                sec.audioUrl,
                sec.audioDurationMs || 10_000
              );
              audioBuffersRef.current.set(0, audioBuf);
              setSectionsMap((prev) => ({ ...prev, [0]: sec }));
              readyCount = 1;
              lifecycle.updateLobby({
                phase: "generating_media",
                readyBeats: readyCount,
              });
            } else if (evt.type === "error") {
              lifecycle.failLecture(String(evt.error || "Compilation failed"));
              return;
            }
          }
        }

        if (!resolvedSessionId || resolvedOutline.length === 0) {
          lifecycle.failLecture("No lecture beats were produced for this scope.");
          return;
        }

        // Hydrate sessionId into lifecycle and compile beats 1..2 in parallel
        const targetPreload = Math.min(LECTURER_MIN_PRELOAD_BEATS, resolvedOutline.length);
        const parallelIndices = [];
        for (let i = 1; i < targetPreload; i++) {
          parallelIndices.push(i);
        }

        if (parallelIndices.length > 0) {
          await Promise.all(
            parallelIndices.map(async (idx) => {
              const compiled = await ensureBeatCompiled(idx);
              if (compiled) {
                readyCount++;
                lifecycle.updateLobby({ readyBeats: readyCount });
              }
            })
          );
        }

        lifecycle.updateLobby({
          phase: "ready",
          readyBeats: Math.max(readyCount, targetPreload),
          canStart: true,
        });
      } catch (err) {
        lifecycle.failLecture(
          err instanceof Error ? err.message : "Failed to initialize lecture session"
        );
      }
    },
    [bookId, currentPage, decodeBeatAudioBuffer, ensureBeatCompiled, language, lifecycle, voiceId]
  );

  const handleStartLectureClick = useCallback(async () => {
    lifecycle.startLecture();
    await playBeatAtIndex(0);
  }, [lifecycle, playBeatAtIndex]);

  const handleTogglePlay = useCallback(async () => {
    if (clock.isPlaying) {
      clock.pause();
      lifecycle.pauseLecture();
      setActiveClip("idle_breath");
    } else {
      lifecycle.resumeLecture();
      await clock.play();
    }
  }, [clock, lifecycle]);

  const handleAskProfessor = useCallback(async () => {
    const vp = reactFlow.getViewport();
    const snapshot = clock.snapshotForInterlude({ x: vp.x, y: vp.y, zoom: vp.zoom });
    lifecycle.enterInterlude(snapshot);
    setActiveClip("think_chin");
    const activeBeat = outline[snapshot.beatIndex];
    await interlude.startInterlude({
      beatIndex: snapshot.beatIndex,
      beatTitle: activeBeat?.title || bookTitle,
      pageAnchor: activeBeat?.pageAnchor || lifecycle.lockedScope?.startPage || 1,
    });
  }, [bookTitle, clock, interlude, lifecycle, outline, reactFlow]);

  const handleZoomOutRecap = useCallback(() => {
    clock.notifyUserViewportGesture();
    void reactFlow.fitView({ padding: 0.22, duration: 750 });
  }, [clock, reactFlow]);

  const flowNodes = useMemo<Array<Node<ExhibitNodeData>>>(() => {
    return outline.map((item, idx) => {
      const sec = sectionsMap[idx];
      const pos = getBeatPosition(idx);
      const exhibit: VisualExhibitSpecV2 = sec?.visualExhibit ?? {
        id: `exhibit-${idx}`,
        kind: "chalk_diagram",
        title: item.title,
        fallbackMode: "chalk_svg",
      };
      return {
        id: `beat-${idx}`,
        type: "exhibitV2",
        position: pos,
        draggable: false,
        data: {
          exhibit,
          boardOps: sec?.boardOps ?? [{ t: "title", text: item.title }],
          groundingSources: sec?.groundingSources,
          revealedCount: revealedCounts[idx] ?? 1,
          theme: boardTheme,
          isActive: idx === clock.beatIndex && lifecycle.state === "PLAYING",
        },
      };
    });
  }, [boardTheme, clock.beatIndex, lifecycle.state, outline, revealedCounts, sectionsMap]);

  if (lifecycle.state === "PICKING_SCOPE") {
    return (
      <TopicScopeGate
        bookTitle={bookTitle}
        totalPages={totalPages}
        currentPage={currentPage}
        language={language}
        voiceId={voiceId}
        blueprint={blueprint}
        segments={scopedSegments}
        initialStudyScope={initialStudyScope}
        initialPermissions={{ syncPdfPages: false, allowAiAnnotations: true }}
        isBootstrapping={false}
        onLanguageChange={onLanguageChange}
        onVoiceChange={onVoiceChange}
        onStart={handleScopeGateStart}
      />
    );
  }

  if (lifecycle.state === "PREPARING" && lifecycle.lockedScope) {
    return (
      <PreparationLobby
        scope={lifecycle.lockedScope}
        lobby={lifecycle.lobby}
        bookTitle={bookTitle}
        language={language}
        onStartLecture={() => void handleStartLectureClick()}
        onChangeScope={() => lifecycle.changeScope()}
      />
    );
  }

  if (lifecycle.state === "ERROR") {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#090d14] p-6 text-slate-100">
        <div className="max-w-md rounded-2xl border border-rose-500/40 bg-[#131823] p-6 text-center shadow-2xl">
          <AlertTriangle className="mx-auto h-8 w-8 text-rose-400" />
          <h3 className="mt-3 text-base font-semibold">Lecture Preparation Failed</h3>
          <p className="mt-1.5 text-xs text-slate-400">
            {lifecycle.errorMessage || "An unexpected error occurred preparing this lecture."}
          </p>
          <button
            type="button"
            onClick={() => lifecycle.changeScope()}
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Back to Scope Picker</span>
          </button>
        </div>
      </div>
    );
  }

  const activeSection = sectionsMap[clock.beatIndex];

  return (
    <div
      className={`relative h-full w-full overflow-hidden ${
        boardTheme === "slate" ? "bg-[#0a1017]" : "bg-[#f3efe6]"
      }`}
    >
      <ReactFlow
        nodes={flowNodes}
        edges={[]}
        nodeTypes={V2_NODE_TYPES}
        minZoom={0.45}
        maxZoom={2.2}
        fitView
        onMoveStart={() => clock.notifyUserViewportGesture()}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={24}
          size={1}
          color={boardTheme === "slate" ? "#1e293b" : "#d6d3cb"}
        />
        {showMiniMap && (
          <MiniMap
            pannable
            zoomable
            className="!bottom-24 !right-4 !rounded-xl !border !border-slate-700/70 !bg-[#0d141f]/90"
          />
        )}
      </ReactFlow>

      <LivingDoctor3D
        mode={doctorMode}
        activeClip={activeClip}
        activeViseme={activeViseme}
        visemeWeight={visemeWeight}
        isSpeaking={clock.isPlaying || interlude.status === "speaking"}
        isInterlude={lifecycle.state === "INTERLUDE"}
        getLiveAudioLevels={interlude.getLiveAudioLevels}
        caption={
          lifecycle.state === "INTERLUDE"
            ? interlude.currentCaption
            : activeSection?.explanationCard?.summary
        }
      />

      {/* Interactive Pedagogy Floating Widgets */}
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-30 flex flex-col items-center gap-3 px-4">
        {activeNoteToast && (
          <HighYieldNoteToast
            suggestion={activeNoteToast.suggestion}
            isPinned={activeNoteToast.isPinned}
            onPin={() => {
              void addAnnotation({
                anchorType: "pdf_page",
                pageNumber: activeNoteToast.suggestion.pageNumber,
                quote: activeNoteToast.suggestion.quote,
                content: activeNoteToast.suggestion.noteText,
                lectureSessionId: lifecycle.sessionId ?? undefined,
              });
              setActiveNoteToast((prev) => (prev ? { ...prev, isPinned: true } : null));
            }}
            onDismiss={() => setActiveNoteToast(null)}
          />
        )}

        {activeQuiz && (
          <CheckpointQuizCard
            quiz={activeQuiz.quiz}
            selectedIndex={activeQuiz.selectedIndex}
            skipped={activeQuiz.skipped}
            onSelectOption={(idx) => {
              const isCorrect = idx === activeQuiz.quiz.correctIndex;
              setActiveQuiz((prev) => (prev ? { ...prev, selectedIndex: idx } : null));
              void recordQuizAttempt({
                topicTitle: lifecycle.lockedScope?.topicTitle || bookTitle,
                question: activeQuiz.quiz.question,
                selectedIndex: idx,
                isCorrect,
                source: "lecturer",
                lectureSessionId: lifecycle.sessionId ?? undefined,
              });
            }}
            onSkipAndExplain={() =>
              setActiveQuiz((prev) => (prev ? { ...prev, skipped: true } : null))
            }
            onContinue={() => {
              setActiveQuiz(null);
              lifecycle.resumeLecture();
              void clock.play();
            }}
          />
        )}

        {lifecycle.state === "INTERLUDE" && (
          <LiveInterludePanel
            isTextFallback={interlude.isTextFallback}
            isSubmittingText={interlude.isSubmittingText}
            isMuted={interlude.isMuted}
            silenceCountdownSec={interlude.silenceCountdownSec}
            remainingInterludes={interlude.remainingInterludes}
            exhibits={interlude.interludeExhibits}
            caption={interlude.currentCaption}
            onToggleMute={interlude.toggleMute}
            onSendQuestion={(q) => void interlude.sendTextQuestion(q)}
            onResumeLecture={() => void handleResumeFromInterlude()}
          />
        )}
      </div>

      <LectureStageHud
        lifecycleState={lifecycle.state}
        lockedScope={lifecycle.lockedScope}
        beatIndex={clock.beatIndex}
        totalBeats={outline.length}
        offsetMs={clock.offsetMs}
        durationMs={clock.durationMs}
        isPlaying={clock.isPlaying}
        isFollowingProfessor={clock.isFollowingProfessor}
        boardTheme={boardTheme}
        showMiniMap={showMiniMap}
        pendingSwitchPrompt={lifecycle.pendingSwitchPrompt}
        onTogglePlay={() => void handleTogglePlay()}
        onAskProfessor={() => void handleAskProfessor()}
        onFollowProfessor={clock.followProfessor}
        onToggleTheme={() => setBoardTheme((t) => (t === "slate" ? "editorial" : "slate"))}
        onToggleMiniMap={() => setShowMiniMap((m) => !m)}
        onChangeScope={() => {
          clock.pause();
          lifecycle.changeScope();
        }}
        onZoomOutRecap={handleZoomOutRecap}
        onAcceptSwitchScope={(page) => {
          clock.pause();
          lifecycle.changeScope({
            type: "range",
            startPage: page,
            endPage: Math.min(totalPages, page + 4),
          });
        }}
        onDismissSwitchPrompt={lifecycle.dismissSwitchPrompt}
      />
    </div>
  );
}
