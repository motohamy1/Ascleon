"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Sparkles,
  Volume2,
  Loader2,
  AlertCircle,
  BookOpen,
  Layers,
  Highlighter,
  Hash,
  RefreshCw,
} from "lucide-react";
import { IBook } from "@/types";
import { StudyScope } from "@/components/reader/StudyScopeBar";
import { StudyLanguage } from "@/lib/language";
import {
  WhiteboardPacing,
  WhiteboardScopeType,
  WhiteboardVideoData,
} from "@/types/whiteboard-video";
import { getBoardLimits, LessonBoardData } from "@/types/lesson-board";
import {
  DEFAULT_WHITEBOARD_VOICE,
  WHITEBOARD_NARRATOR_VOICES,
} from "@/lib/whiteboard/voices";
import Link from "next/link";
import { toast } from "sonner";
import { LessonBoardPlayer } from "@/components/board/LessonBoardPlayer";
import { WhiteboardPlayer } from "./WhiteboardPlayer";
import { cn } from "@/lib/utils";
import { warmLessonAudioContext } from "@/hooks/useLessonAudioEngine";
import {
  AudioPrepProgress,
  computeAudioPrepProgress,
  computeLaunchThreshold,
  isSectionAudioSettled,
} from "@/lib/board/audio-readiness";
import {
  extractPrimaryPageHeading,
  sanitizeTopicCandidates,
} from "@/lib/ai/rag/topic-resolution";
import {
  calculateDynamicCreditCost,
  getScopePageSpan,
} from "@/lib/subscription-constants";
import { parseApiError, type ParsedServiceError } from "@/lib/api-error-client";
import { ServiceStatusBanner } from "@/components/ui/ServiceStatusBanner";

interface WhiteboardVideoStudioProps {
  book: IBook;
  currentPageNumber: number;
  totalPages?: number;
  activePageLiveText: string;
  selectedText?: string;
  studyLanguage: StudyLanguage;
  onStudyLanguageChange: (lang: StudyLanguage) => void;
  studyScope: StudyScope;
  onStudyScopeChange: (scope: StudyScope) => void;
  onNavigateToPage?: (page: number) => void;
  onWhiteboardExpandChange?: (expanded: boolean) => void;
  selectionTriggerSeq?: number;
  className?: string;
}

const VOICE_PREF_KEY = "ascleon_whiteboard_voice_id";
const USE_LESSON_BOARD_V2 =
  process.env.NEXT_PUBLIC_WHITEBOARD_V2 !== "false";

class ParsedApiError extends Error {
  parsed: ParsedServiceError;
  constructor(parsed: ParsedServiceError) {
    super(parsed.message);
    this.name = "ParsedApiError";
    this.parsed = parsed;
  }
}

function estimateDurationPreview(
  scopeType: WhiteboardScopeType,
  wordCount: number,
  pageSpan: number,
  pacing: WhiteboardPacing
): string {
  if (USE_LESSON_BOARD_V2) {
    const limits = getBoardLimits(scopeType, wordCount, pacing);
    const minSec = limits.minSections * 35;
    const maxSec = limits.maxSections * 55;
    const fmt = (s: number) =>
      s < 60 ? `${s}s` : `${(s / 60).toFixed(1).replace(/\.0$/, "")}m`;
    return `${limits.minSections}–${limits.maxSections} sections · ~${fmt(minSec)}–${fmt(maxSec)}`;
  }

  let minB = 4;
  let maxB = 7;
  if (scopeType === "selection") {
    if (wordCount < 180) {
      minB = 2;
      maxB = 3;
    } else if (wordCount < 550) {
      minB = 3;
      maxB = 5;
    }
  } else if (scopeType === "page" || pageSpan <= 1) {
    minB = wordCount < 220 ? 3 : 4;
    maxB = wordCount < 220 ? 4 : 7;
  } else if (pageSpan <= 4) {
    minB = 6;
    maxB = 10;
  } else {
    minB = 8;
    maxB = 14;
  }

  if (pacing === "concise") {
    minB = Math.max(2, minB - 1);
    maxB = Math.max(minB + 1, Math.ceil((minB + maxB) * 0.65));
  } else if (pacing === "deep") {
    minB = Math.min(12, minB + 1);
    maxB = Math.min(14, maxB + 2);
  }

  const minSec = minB * 12;
  const maxSec = maxB * 16;
  const fmt = (s: number) =>
    s < 60 ? `${s}s` : `${(s / 60).toFixed(1).replace(/\.0$/, "")}m`;
  return `${minB}–${maxB} scenes · ~${fmt(minSec)}–${fmt(maxSec)}`;
}

interface BlueprintTopicItem {
  id: string;
  title: string;
  startPage: number;
  endPage: number;
  summary?: string;
}

export function WhiteboardVideoStudio({
  book,
  currentPageNumber,
  totalPages,
  activePageLiveText,
  selectedText,
  studyLanguage,
  onStudyLanguageChange,
  studyScope,
  onStudyScopeChange,
  onNavigateToPage,
  onWhiteboardExpandChange,
  selectionTriggerSeq = 0,
  className,
}: WhiteboardVideoStudioProps) {
  const blueprintTopics = useMemo<BlueprintTopicItem[]>(() => {
    const bp = book.blueprint as
      | { topicMap?: { topics?: BlueprintTopicItem[] } }
      | undefined;
    const raw = bp?.topicMap?.topics || [];
    const sanitized = sanitizeTopicCandidates(raw);
    return sanitized.map((t, idx) => ({
      id: t.id || `topic-${idx + 1}`,
      title: t.title,
      startPage: t.startPage,
      endPage: t.endPage,
    }));
  }, [book.blueprint]);

  const matchedTopic = useMemo(() => {
    return (
      blueprintTopics.find(
        (t) =>
          currentPageNumber >= t.startPage && currentPageNumber <= t.endPage
      ) || null
    );
  }, [blueprintTopics, currentPageNumber]);

  const totalBookPages = Math.max(
    Number(totalPages) || 0,
    Number(book.totalPages) || 0,
    Number(book.totalSegments) || 0,
    Number(currentPageNumber) || 1
  );

  const [scopeType, setScopeType] = useState<WhiteboardScopeType>(() =>
    selectedText ? "selection" : studyScope?.type || "page"
  );
  const [selectedTopicId, setSelectedTopicId] = useState<string>("");
  const [rangeStart, setRangeStart] = useState<number>(() =>
    studyScope?.type === "range" && studyScope.startPage
      ? Math.max(1, Math.min(totalBookPages, studyScope.startPage))
      : currentPageNumber
  );
  const [rangeEnd, setRangeEnd] = useState<number>(() =>
    studyScope?.type === "range" && studyScope.endPage
      ? Math.max(1, Math.min(totalBookPages, studyScope.endPage))
      : Math.min(totalBookPages, currentPageNumber + 2)
  );
  const [rangeStartInput, setRangeStartInput] = useState<string>(() =>
    String(
      studyScope?.type === "range" && studyScope.startPage
        ? Math.max(1, Math.min(totalBookPages, studyScope.startPage))
        : currentPageNumber
    )
  );
  const [rangeEndInput, setRangeEndInput] = useState<string>(() =>
    String(
      studyScope?.type === "range" && studyScope.endPage
        ? Math.max(1, Math.min(totalBookPages, studyScope.endPage))
        : Math.min(totalBookPages, currentPageNumber + 2)
    )
  );

  useEffect(() => {
    if (scopeType === "range") return;
    const nextStart = currentPageNumber;
    const nextEnd = Math.min(totalBookPages, currentPageNumber + 2);
    setRangeStart(nextStart);
    setRangeEnd(nextEnd);
    setRangeStartInput(String(nextStart));
    setRangeEndInput(String(nextEnd));
  }, [currentPageNumber, totalBookPages, scopeType]);

  const commitRangeDraft = useCallback(
    (startText = rangeStartInput, endText = rangeEndInput) => {
      const parsedA = parseInt(startText.trim(), 10);
      const parsedB = parseInt(endText.trim(), 10);
      const safeA = Number.isFinite(parsedA)
        ? Math.max(1, Math.min(totalBookPages, parsedA))
        : currentPageNumber;
      const safeB = Number.isFinite(parsedB)
        ? Math.max(1, Math.min(totalBookPages, parsedB))
        : safeA;
      const validStart = Math.min(safeA, safeB);
      const validEnd = Math.max(safeA, safeB);
      setRangeStart(validStart);
      setRangeEnd(validEnd);
      setRangeStartInput(String(validStart));
      setRangeEndInput(String(validEnd));
      return { validStart, validEnd };
    },
    [rangeStartInput, rangeEndInput, totalBookPages, currentPageNumber]
  );
  const [pacing, setPacing] = useState<WhiteboardPacing>("auto");
  const [selectedVoice, setSelectedVoice] = useState<string>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem(VOICE_PREF_KEY);
        if (saved && WHITEBOARD_NARRATOR_VOICES.some((v) => v.id === saved)) {
          return saved;
        }
      } catch {}
    }
    return DEFAULT_WHITEBOARD_VOICE;
  });

  const [lesson, setLesson] = useState<LessonBoardData | null>(null);
  const [video, setVideo] = useState<WhiteboardVideoData | null>(null);
  const [isConfiguring, setIsConfiguring] = useState(true);
  const [isPlanning, setIsPlanning] = useState(false);
  const [isGeneratingMore, setIsGeneratingMore] = useState(false);
  const [audioPrepProgress, setAudioPrepProgress] =
    useState<AudioPrepProgress | null>(null);
  const [isSwitchingVoice, setIsSwitchingVoice] = useState(false);
  const [isCinema, setIsCinema] = useState(false);
  const [serviceError, setServiceError] = useState<ParsedServiceError | null>(null);
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(
    null
  );
  const [prevTriggerSeq, setPrevTriggerSeq] = useState(selectionTriggerSeq);

  if (selectionTriggerSeq !== prevTriggerSeq) {
    setPrevTriggerSeq(selectionTriggerSeq);
    if (selectionTriggerSeq > 0 && selectedText) {
      setScopeType("selection");
      setIsConfiguring(true);
    }
  }

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const generationAbortRef = useRef<AbortController | null>(null);

  // Sync cinema/expand state up to LivingReader
  useEffect(() => {
    onWhiteboardExpandChange?.(isCinema || !isConfiguring);
  }, [isCinema, isConfiguring, onWhiteboardExpandChange]);

  // Cleanup active generation on unmount
  useEffect(() => {
    return () => {
      generationAbortRef.current?.abort();
      previewAudioRef.current?.pause();
    };
  }, []);

  const activeTopic = useMemo(() => {
    if (selectedTopicId) {
      const found = blueprintTopics.find((t) => t.id === selectedTopicId);
      if (found) return found;
    }
    if (matchedTopic) return matchedTopic;
    const primaryHeading = extractPrimaryPageHeading(activePageLiveText || "");
    const cleanBookTopic =
      book.topic && book.topic.trim().toLowerCase() !== "general" ? book.topic : "";
    return {
      id: `page-topic-${currentPageNumber}`,
      title:
        primaryHeading || cleanBookTopic || book.title || `Page ${currentPageNumber}`,
      startPage: currentPageNumber,
      endPage: Math.min(totalBookPages, currentPageNumber + 2),
      summary: `Covers Pages ${currentPageNumber}–${Math.min(
        totalBookPages,
        currentPageNumber + 2
      )}.`,
    };
  }, [
    selectedTopicId,
    blueprintTopics,
    matchedTopic,
    activePageLiveText,
    currentPageNumber,
    totalBookPages,
    book.topic,
    book.title,
  ]);

  const effectiveScope = useMemo(() => {
    if (scopeType === "selection" && selectedText) {
      return {
        type: "selection" as const,
        startPage: currentPageNumber,
        endPage: currentPageNumber,
        topicTitle: `Selection: ${selectedText.slice(0, 40)}…`,
        selectedText,
      };
    }
    if (scopeType === "topic") {
      return {
        type: "topic" as const,
        startPage: activeTopic.startPage,
        endPage: activeTopic.endPage,
        topicTitle: activeTopic.title,
        topicId: activeTopic.id,
      };
    }
    if (scopeType === "range") {
      const s = Math.max(1, Math.min(rangeStart, totalBookPages));
      const e = Math.max(s, Math.min(rangeEnd, totalBookPages));
      return {
        type: "range" as const,
        startPage: s,
        endPage: e,
        topicTitle: `Pages ${s}–${e}`,
      };
    }
    return {
      type: "page" as const,
      startPage: currentPageNumber,
      endPage: currentPageNumber,
      topicTitle: `Page ${currentPageNumber}`,
    };
  }, [
    scopeType,
    selectedText,
    currentPageNumber,
    activeTopic,
    rangeStart,
    rangeEnd,
    totalBookPages,
  ]);

  const dynamicEstimateText = useMemo(() => {
    const words =
      scopeType === "selection" && selectedText
        ? selectedText.split(/\s+/).filter(Boolean).length
        : Math.max(
            150,
            (activePageLiveText || "").split(/\s+/).filter(Boolean).length
          ) * Math.max(1, effectiveScope.endPage - effectiveScope.startPage + 1);
    const span = effectiveScope.endPage - effectiveScope.startPage + 1;
    return estimateDurationPreview(scopeType, words, span, pacing);
  }, [scopeType, selectedText, activePageLiveText, effectiveScope, pacing]);

  const estimatedPlanCredits = useMemo(() => {
    const breakdown = calculateDynamicCreditCost({
      feature: USE_LESSON_BOARD_V2 ? "whiteboard_lesson" : "whiteboard_video",
      scopeType,
      pageSpan: getScopePageSpan(effectiveScope),
      pacing,
    });
    return breakdown.total;
  }, [scopeType, effectiveScope, pacing]);

  const handlePreviewVoice = useCallback(
    async (voiceId: string) => {
      setServiceError(null);
      setPreviewingVoiceId(voiceId);
      try {
        previewAudioRef.current?.pause();
        const res = await fetch("/api/whiteboard/voices/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ voiceId, language: studyLanguage }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.audioUrl) {
          setServiceError(parseApiError(res, data));
          setPreviewingVoiceId(null);
          return;
        }
        const audio = new Audio(data.audioUrl);
        previewAudioRef.current = audio;
        audio.onended = () => setPreviewingVoiceId(null);
        await audio.play();
      } catch {
        setServiceError({
          kind: "generic",
          title: "Voice Preview Unavailable",
          message: "Could not play the voice preview right now. Please try again.",
        });
        setPreviewingVoiceId(null);
      }
    },
    [studyLanguage]
  );

  // =========================================================================
  // LESSON BOARD V2 PIPELINE (sections + deterministic route + pinned TTS)
  // =========================================================================
  const synthesizeLessonSection = useCallback(
    async (
      lessonId: string,
      sectionIndex: number,
      voiceId: string,
      signal: AbortSignal,
      forceAudio = false
    ) => {
      const res = await fetch(
        `/api/whiteboard/lessons/${lessonId}/sections/${sectionIndex}/audio`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal,
          body: JSON.stringify({ voiceId, forceAudio }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.lesson) {
        throw new ParsedApiError(parseApiError(res, data));
      }
      const nextLesson = data.lesson as LessonBoardData;
      setLesson(nextLesson);
      return {
        lesson: nextLesson,
        rePinned: Boolean(data.rePinned),
      };
    },
    []
  );

  const runLessonAudioQueue = useCallback(
    async (
      initialLesson: LessonBoardData,
      voiceId: string,
      signal: AbortSignal
    ) => {
      const markSectionFailedLocally = (
        l: LessonBoardData,
        sectionIndex: number
      ): LessonBoardData => {
        const track = l.voiceTracks?.[voiceId];
        if (!track) return l;
        const nextSections = [...track.sections];
        const existing = nextSections[sectionIndex] || {
          status: "planned" as const,
          cues: [],
        };
        nextSections[sectionIndex] = {
          ...existing,
          status: "failed",
          error: existing.error || "Audio synthesis temporarily unavailable",
        };
        return {
          ...l,
          voiceTracks: {
            ...l.voiceTracks,
            [voiceId]: {
              ...track,
              sections: nextSections,
            },
          },
        };
      };

      const getPending = (l: LessonBoardData) => {
        const track = l.voiceTracks?.[voiceId];
        return l.sections
          .map((_, i) => i)
          .filter(
            (i) =>
              track?.sections?.[i]?.status !== "ready" ||
              !track?.sections?.[i]?.audioUrl
          );
      };

      const updateProgressAndMaybeUnlock = (l: LessonBoardData): boolean => {
        const sectionsTrack = l.voiceTracks?.[voiceId]?.sections;
        const prog = computeAudioPrepProgress(sectionsTrack, l.sections.length);
        setAudioPrepProgress(prog);
        const threshold = computeLaunchThreshold(prog.total);
        const sec0Settled = isSectionAudioSettled(sectionsTrack?.[0]);
        const settledCount = prog.ready + prog.failed;
        if (prog.total === 0 || (sec0Settled && settledCount >= threshold)) {
          setIsConfiguring(false);
          return true;
        }
        return false;
      };

      let currentLesson = initialLesson;
      let pending = getPending(currentLesson);
      updateProgressAndMaybeUnlock(currentLesson);

      if (pending.length === 0) {
        setIsConfiguring(false);
        setIsGeneratingMore(false);
        return;
      }

      setIsGeneratingMore(true);
      let hitBillingLimit = false;

      // Section 0 runs sequentially first to lock the single pinned TTS model for the whole lesson.
      // Keep the preparation screen visible until Section 0 + nearly all sections settle.
      if (pending.includes(0)) {
        try {
          const res0 = await synthesizeLessonSection(
            currentLesson.id,
            0,
            voiceId,
            signal
          );
          if (signal.aborted) return;
          currentLesson = res0.lesson;
          updateProgressAndMaybeUnlock(currentLesson);
        } catch (err) {
          if (signal.aborted) return;
          if (err instanceof ParsedApiError && err.parsed.kind === "credits") {
            hitBillingLimit = true;
            setServiceError(err.parsed);
            toast.error(err.parsed.message, {
              action: {
                label: "Upgrade Plan",
                onClick: () => window.location.assign("/subscriptions?reason=limit"),
              },
            });
          } else {
            console.warn(
              "[LessonBoard] Section 0 audio failed; continuing remaining sections:",
              err
            );
            currentLesson = markSectionFailedLocally(currentLesson, 0);
            setLesson(currentLesson);
            updateProgressAndMaybeUnlock(currentLesson);
          }
        }
      }

      if (signal.aborted) return;

      // Synthesize remaining pending sections with bounded concurrency=2 until launchThreshold
      // (and continue any last section in the background once unlocked).
      let guard = 0;
      while (!signal.aborted && !hitBillingLimit && guard < 3) {
        guard++;
        pending = getPending(currentLesson).filter((idx) => idx !== 0 || guard > 1);
        if (pending.length === 0) break;

        let cursor = 0;
        let sawRepin = false;
        const concurrency = Math.min(2, pending.length);

        const worker = async () => {
          while (
            cursor < pending.length &&
            !signal.aborted &&
            !hitBillingLimit &&
            !sawRepin
          ) {
            const idx = pending[cursor++];
            try {
              const res = await synthesizeLessonSection(
                currentLesson.id,
                idx,
                voiceId,
                signal
              );
              if (signal.aborted) return;
              if (res.rePinned) {
                sawRepin = true;
                currentLesson = res.lesson;
                setLesson(currentLesson);
                updateProgressAndMaybeUnlock(currentLesson);
                break;
              }
              if (!sawRepin) {
                currentLesson = res.lesson;
                updateProgressAndMaybeUnlock(currentLesson);
              }
            } catch (err) {
              if (signal.aborted) return;
              if (err instanceof ParsedApiError && err.parsed.kind === "credits") {
                hitBillingLimit = true;
                setServiceError(err.parsed);
                toast.error(err.parsed.message, {
                  action: {
                    label: "Upgrade Plan",
                    onClick: () =>
                      window.location.assign("/subscriptions?reason=limit"),
                  },
                });
                break;
              }
              console.warn(`[LessonBoard] Section ${idx} audio error:`, err);
              if (!sawRepin) {
                currentLesson = markSectionFailedLocally(currentLesson, idx);
                setLesson(currentLesson);
                updateProgressAndMaybeUnlock(currentLesson);
              }
            }
          }
        };

        await Promise.all(Array.from({ length: concurrency }, () => worker()));

        if (!sawRepin) break;
      }

      if (!signal.aborted) {
        const finalProg = computeAudioPrepProgress(
          currentLesson.voiceTracks?.[voiceId]?.sections,
          currentLesson.sections.length
        );
        setAudioPrepProgress(finalProg);
        if (!hitBillingLimit || finalProg.ready > 0) {
          setIsConfiguring(false);
        }
        setIsGeneratingMore(false);
      }
    },
    [synthesizeLessonSection]
  );

  const startLessonGeneration = useCallback(
    async (forceRefresh = false) => {
      generationAbortRef.current?.abort();
      const controller = new AbortController();
      generationAbortRef.current = controller;

      setServiceError(null);
      setIsConfiguring(true);
      setAudioPrepProgress(null);
      setIsPlanning(true);
      try {
        localStorage.setItem(VOICE_PREF_KEY, selectedVoice);
      } catch {}

      if (effectiveScope.type !== "selection") {
        onStudyScopeChange({
          type: effectiveScope.type,
          startPage: effectiveScope.startPage,
          endPage: effectiveScope.endPage,
          topicTitle: effectiveScope.topicTitle,
          topicId:
            "topicId" in effectiveScope ? effectiveScope.topicId : undefined,
        });
      }

      let timedOut = false;
      const planTimeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 45_000);

      try {
        const res = await fetch("/api/whiteboard/lessons", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            bookId: String(book._id || book.slug || "default-book"),
            bookTitle: book.title,
            language: studyLanguage,
            pacing,
            voiceId: selectedVoice,
            forceRefresh,
            fallbackPageText: activePageLiveText,
            scope: effectiveScope,
          }),
        });
        clearTimeout(planTimeoutId);

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.lesson) {
          throw new ParsedApiError(parseApiError(res, data));
        }

        const plannedLesson = data.lesson as LessonBoardData;
        setLesson(plannedLesson);
        setIsPlanning(false);

        await runLessonAudioQueue(
          plannedLesson,
          selectedVoice,
          controller.signal
        );
      } catch (err) {
        clearTimeout(planTimeoutId);
        if (controller.signal.aborted && !timedOut) return;
        setIsPlanning(false);
        setIsGeneratingMore(false);
        if (err instanceof ParsedApiError) {
          setServiceError(err.parsed);
        } else if (timedOut) {
          setServiceError({
            kind: "overloaded",
            title: "AI Model Temporarily Busy",
            message: "Whiteboard generation timed out on a busy network. Please tap Try Again.",
            retryAfterSeconds: 20,
          });
        } else {
          setServiceError({
            kind: "generic",
            title: "Generation Interrupted",
            message: "Could not generate whiteboard lesson right now. Please try again.",
          });
        }
      }
    },
    [
      selectedVoice,
      effectiveScope,
      onStudyScopeChange,
      book._id,
      book.slug,
      book.title,
      studyLanguage,
      pacing,
      activePageLiveText,
      runLessonAudioQueue,
    ]
  );

  const handleRetryLessonSection = useCallback(
    async (sectionIndex: number) => {
      if (!lesson) return;
      const controller = new AbortController();
      try {
        await synthesizeLessonSection(
          lesson.id,
          sectionIndex,
          lesson.activeVoiceId,
          controller.signal,
          true
        );
      } catch (err) {
        setServiceError(
          err instanceof ParsedApiError
            ? err.parsed
            : {
                kind: "generic",
                title: "Audio Retry Failed",
                message: "Could not retry section audio right now. Please try again.",
              }
        );
      }
    },
    [lesson, synthesizeLessonSection]
  );

  const handleSwitchLessonVoice = useCallback(
    async (nextVoiceId: string) => {
      if (!lesson || nextVoiceId === lesson.activeVoiceId) return;
      setSelectedVoice(nextVoiceId);
      try {
        localStorage.setItem(VOICE_PREF_KEY, nextVoiceId);
      } catch {}

      generationAbortRef.current?.abort();
      const controller = new AbortController();
      generationAbortRef.current = controller;

      setIsSwitchingVoice(true);
      try {
        const res = await fetch(`/api/whiteboard/lessons/${lesson.id}/voice`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ voiceId: nextVoiceId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.lesson) {
          throw new ParsedApiError(parseApiError(res, data));
        }
        const switched = data.lesson as LessonBoardData;
        setLesson(switched);
        await runLessonAudioQueue(switched, nextVoiceId, controller.signal);
      } catch (err) {
        if (!controller.signal.aborted) {
          setServiceError(
            err instanceof ParsedApiError
              ? err.parsed
              : {
                  kind: "generic",
                  title: "Voice Switch Failed",
                  message: "Could not switch narrator voice right now. Please try again.",
                }
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSwitchingVoice(false);
        }
      }
    },
    [lesson, runLessonAudioQueue]
  );

  // =========================================================================
  // LEGACY V1 BEAT PLAYER PIPELINE (retained behind NEXT_PUBLIC_WHITEBOARD_V2=false)
  // =========================================================================
  const renderBeat = useCallback(
    async (
      videoId: string,
      beatIndex: number,
      voiceId: string,
      signal: AbortSignal,
      options?: { forceVector?: boolean; forceAudio?: boolean }
    ) => {
      const res = await fetch(
        `/api/whiteboard/videos/${videoId}/beats/${beatIndex}/generate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal,
          body: JSON.stringify({
            voiceId,
            forceVector: Boolean(options?.forceVector),
            forceAudio: Boolean(options?.forceAudio),
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.video) {
        throw new ParsedApiError(parseApiError(res, data));
      }
      setVideo(data.video as WhiteboardVideoData);
      return data.video as WhiteboardVideoData;
    },
    []
  );

  const runBeatQueue = useCallback(
    async (
      initialVideo: WhiteboardVideoData,
      voiceId: string,
      signal: AbortSignal
    ) => {
      const track = initialVideo.voiceTracks?.[voiceId];
      const pendingIndices = initialVideo.beats
        .map((b, i) => ({
          i,
          needsVector: b.vectorStatus !== "ready" || !b.vectorData,
          needsAudio:
            track?.beats?.[i]?.status !== "ready" ||
            !track?.beats?.[i]?.audioUrl,
        }))
        .filter((x) => x.needsVector || x.needsAudio)
        .map((x) => x.i);

      if (pendingIndices.length === 0) {
        setIsConfiguring(false);
        setIsGeneratingMore(false);
        return;
      }

      setIsGeneratingMore(true);

      if (pendingIndices.includes(0)) {
        await renderBeat(initialVideo.id, 0, voiceId, signal);
        setIsConfiguring(false);
      } else {
        setIsConfiguring(false);
      }

      const remaining = pendingIndices.filter((i) => i !== 0);
      let cursor = 0;
      let hitBillingLimit = false;
      const concurrency = 2;

      const worker = async () => {
        while (cursor < remaining.length && !signal.aborted && !hitBillingLimit) {
          const nextIdx = remaining[cursor++];
          try {
            await renderBeat(initialVideo.id, nextIdx, voiceId, signal);
          } catch (err) {
            if (err instanceof ParsedApiError && err.parsed.kind === "credits") {
              hitBillingLimit = true;
              setServiceError(err.parsed);
              break;
            }
            if (!signal.aborted) {
              console.warn(
                `[WhiteboardVideoStudio] Beat ${nextIdx} error:`,
                err
              );
            }
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(concurrency, remaining.length) }, () =>
          worker()
        )
      );

      if (!signal.aborted) {
        setIsGeneratingMore(false);
      }
    },
    [renderBeat]
  );

  const startLegacyGeneration = useCallback(
    async (forceRefresh = false) => {
      generationAbortRef.current?.abort();
      const controller = new AbortController();
      generationAbortRef.current = controller;

      setServiceError(null);
      setIsPlanning(true);
      try {
        localStorage.setItem(VOICE_PREF_KEY, selectedVoice);
      } catch {}

      if (effectiveScope.type !== "selection") {
        onStudyScopeChange({
          type: effectiveScope.type,
          startPage: effectiveScope.startPage,
          endPage: effectiveScope.endPage,
          topicTitle: effectiveScope.topicTitle,
          topicId:
            "topicId" in effectiveScope ? effectiveScope.topicId : undefined,
        });
      }

      try {
        const res = await fetch("/api/whiteboard/videos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            bookId: String(book._id || book.slug || "default-book"),
            bookTitle: book.title,
            language: studyLanguage,
            pacing,
            voiceId: selectedVoice,
            forceRefresh,
            fallbackPageText: activePageLiveText,
            scope: effectiveScope,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.video) {
          throw new ParsedApiError(parseApiError(res, data));
        }

        const plannedVideo = data.video as WhiteboardVideoData;
        setVideo(plannedVideo);
        setIsPlanning(false);

        await runBeatQueue(plannedVideo, selectedVoice, controller.signal);
      } catch (err) {
        if (controller.signal.aborted) return;
        setIsPlanning(false);
        setIsGeneratingMore(false);
        setServiceError(
          err instanceof ParsedApiError
            ? err.parsed
            : {
                kind: "generic",
                title: "Generation Interrupted",
                message: "Could not generate whiteboard video right now. Please try again.",
              }
        );
      }
    },
    [
      selectedVoice,
      effectiveScope,
      onStudyScopeChange,
      book._id,
      book.slug,
      book.title,
      studyLanguage,
      pacing,
      activePageLiveText,
      runBeatQueue,
    ]
  );

  const handleRetryBeat = useCallback(
    async (beatIndex: number) => {
      if (!video) return;
      const controller = new AbortController();
      try {
        const targetBeat = video.beats[beatIndex];
        const targetAudio =
          video.voiceTracks?.[video.activeVoiceId]?.beats?.[beatIndex];
        await renderBeat(
          video.id,
          beatIndex,
          video.activeVoiceId,
          controller.signal,
          {
            forceVector: targetBeat?.vectorStatus === "failed",
            forceAudio: targetAudio?.status === "failed",
          }
        );
      } catch (err) {
        setServiceError(
          err instanceof ParsedApiError
            ? err.parsed
            : {
                kind: "generic",
                title: "Scene Retry Failed",
                message: "Could not retry this scene right now. Please try again.",
              }
        );
      }
    },
    [video, renderBeat]
  );

  const handleSwitchVoiceOnPlayer = useCallback(
    async (nextVoiceId: string) => {
      if (!video || nextVoiceId === video.activeVoiceId) return;
      setSelectedVoice(nextVoiceId);
      try {
        localStorage.setItem(VOICE_PREF_KEY, nextVoiceId);
      } catch {}

      generationAbortRef.current?.abort();
      const controller = new AbortController();
      generationAbortRef.current = controller;

      setIsSwitchingVoice(true);
      try {
        const res = await fetch(`/api/whiteboard/videos/${video.id}/voice`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ voiceId: nextVoiceId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.video) {
          throw new ParsedApiError(parseApiError(res, data));
        }
        const switchedVideo = data.video as WhiteboardVideoData;
        setVideo(switchedVideo);
        await runBeatQueue(switchedVideo, nextVoiceId, controller.signal);
      } catch (err) {
        if (!controller.signal.aborted) {
          setServiceError(
            err instanceof ParsedApiError
              ? err.parsed
              : {
                  kind: "generic",
                  title: "Voice Switch Failed",
                  message: "Could not switch narrator voice right now. Please try again.",
                }
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSwitchingVoice(false);
        }
      }
    },
    [video, runBeatQueue]
  );

  const startGeneration = USE_LESSON_BOARD_V2
    ? startLessonGeneration
    : startLegacyGeneration;

  if (!isConfiguring && USE_LESSON_BOARD_V2 && lesson) {
    return (
      <LessonBoardPlayer
        key={lesson.id}
        lesson={lesson}
        isCinema={isCinema}
        isSwitchingVoice={isSwitchingVoice}
        isGeneratingAudio={isGeneratingMore}
        onToggleCinema={() => setIsCinema((prev) => !prev)}
        onRetrySectionAudio={handleRetryLessonSection}
        onChangeVoice={handleSwitchLessonVoice}
        onChangeScope={() => setIsConfiguring(true)}
        onRegenerateLesson={() => startLessonGeneration(true)}
        onNavigateToPage={onNavigateToPage}
        className={cn("h-full rounded-[18px]", className)}
      />
    );
  }

  if (!isConfiguring && !USE_LESSON_BOARD_V2 && video) {
    return (
      <WhiteboardPlayer
        key={video.id}
        video={video}
        isCinema={isCinema}
        isSwitchingVoice={isSwitchingVoice}
        isGeneratingMore={isGeneratingMore}
        onToggleCinema={() => setIsCinema((prev) => !prev)}
        onRetryBeat={handleRetryBeat}
        onChangeVoice={handleSwitchVoiceOnPlayer}
        onChangeScope={() => setIsConfiguring(true)}
        onRegenerateVideo={() => startLegacyGeneration(true)}
        className={cn("h-full rounded-[18px]", className)}
      />
    );
  }

  const canResumeLesson =
    USE_LESSON_BOARD_V2 &&
    Boolean(lesson && lesson.sections.length > 0);
  const canResumeLegacy =
    !USE_LESSON_BOARD_V2 &&
    video &&
    video.beats?.[0]?.vectorStatus === "ready";

  return (
    <div
      className={cn(
        "flex flex-col h-full bg-transparent text-[var(--study-text)] overflow-y-auto overflow-x-hidden p-3 sm:p-5",
        className
      )}
    >
      <div className="mx-auto w-full min-w-0 max-w-xl my-auto rounded-[22px] border-2 border-[var(--study-panel-border)] bg-[var(--study-surface)] backdrop-blur-xl p-4 sm:p-6 shadow-[var(--study-shadow-lg)] flex flex-col gap-4 overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--study-border)]">
          <div>
            <div className="font-mono text-[9.5px] font-black uppercase tracking-wider text-[var(--study-text-muted)]">
              ASCLEON LIVING BOARD STUDIO
            </div>
            <h2 className="font-sans text-sm sm:text-base font-black text-[var(--study-text)]">
              2D Handwritten Whiteboard + 3D Lab
            </h2>
          </div>

          <div className="flex items-center gap-1 rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] p-0.5">
            {(["en", "ar", "mixed"] as StudyLanguage[]).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => onStudyLanguageChange(lang)}
                className={cn(
                  "cursor-pointer px-2.5 py-0.5 rounded-full font-mono text-[9.5px] font-black uppercase transition-all",
                  studyLanguage === lang
                    ? "bg-[color:var(--orange)] text-[#0f0e10]"
                    : "text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                )}
              >
                {lang === "en" ? "EN" : lang === "ar" ? "عربي" : "MIX"}
              </button>
            ))}
          </div>
        </div>

        {/* 1. Source Scope */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-black uppercase tracking-wider text-[var(--study-text-soft)]">
              1. Source Scope
            </span>
            <div className="flex items-center gap-1.5">
              <span className="rounded-full border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-2 py-0.5 font-mono text-[9.5px] font-bold text-[var(--study-text)]">
                {dynamicEstimateText}
              </span>
              <span
                title="0 credits if already cached; +1 credit per newly synthesized audio section"
                className="rounded-full border border-[color:var(--orange)]/45 bg-[color:var(--orange)]/18 px-2 py-0.5 font-mono text-[9.5px] font-black text-[var(--study-text)]"
              >
                {estimatedPlanCredits} cr plan + 1 cr/audio (0 if cached)
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {selectedText && (
              <button
                type="button"
                onClick={() => setScopeType("selection")}
                className={cn(
                  "cursor-pointer text-left rounded-[14px] border-[1.5px] p-2.5 transition-all",
                  scopeType === "selection"
                    ? "border-[var(--study-panel-border)] bg-[color:var(--orange)]/20 shadow-[var(--study-glass-shadow)]"
                    : "border-[var(--study-border)] bg-[var(--study-surface-muted)] hover:border-[var(--study-pill-border)]"
                )}
              >
                <div className="flex items-center gap-1.5 font-sans text-xs font-black text-[var(--study-text)]">
                  <Highlighter className="size-3.5 text-[color:var(--orange)]" />
                  <span>Highlighted Passage</span>
                </div>
                <p className="mt-1 text-[11px] text-[var(--study-text-muted)] line-clamp-1 italic">
                  &ldquo;{selectedText}&rdquo;
                </p>
              </button>
            )}

            <button
              type="button"
              onClick={() => setScopeType("topic")}
              className={cn(
                "cursor-pointer text-left rounded-[14px] border-[1.5px] p-2.5 transition-all",
                scopeType === "topic"
                  ? "border-[var(--study-panel-border)] bg-[color:var(--orange)]/20 shadow-[var(--study-glass-shadow)]"
                  : "border-[var(--study-border)] bg-[var(--study-surface-muted)] hover:border-[var(--study-pill-border)]"
              )}
            >
              <div className="flex items-center justify-between gap-1 font-sans text-xs font-black text-[var(--study-text)]">
                <span className="flex items-center gap-1.5 truncate">
                  <Layers className="size-3.5 text-[color:var(--orange)] shrink-0" />
                  <span className="truncate">Topic: {activeTopic.title}</span>
                </span>
                <span className="font-mono text-[9px] shrink-0 text-[var(--study-text-muted)]">
                  p.{activeTopic.startPage}–{activeTopic.endPage}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-[var(--study-text-muted)] line-clamp-1">
                Pages {activeTopic.startPage}–{activeTopic.endPage}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setScopeType("page")}
              className={cn(
                "cursor-pointer text-left rounded-[14px] border-[1.5px] p-2.5 transition-all",
                scopeType === "page"
                  ? "border-[var(--study-panel-border)] bg-[color:var(--orange)]/20 shadow-[var(--study-glass-shadow)]"
                  : "border-[var(--study-border)] bg-[var(--study-surface-muted)] hover:border-[var(--study-pill-border)]"
              )}
            >
              <div className="flex items-center gap-1.5 font-sans text-xs font-black text-[var(--study-text)]">
                <BookOpen className="size-3.5 text-[color:var(--orange)]" />
                <span>Active Page (p.{currentPageNumber})</span>
              </div>
              <p className="mt-1 text-[11px] text-[var(--study-text-muted)]">
                Focus strictly on Page {currentPageNumber}
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                if (scopeType !== "range") {
                  const nextStart = currentPageNumber;
                  const nextEnd = Math.min(totalBookPages, currentPageNumber + 2);
                  setRangeStart(nextStart);
                  setRangeEnd(nextEnd);
                  setRangeStartInput(String(nextStart));
                  setRangeEndInput(String(nextEnd));
                }
                setScopeType("range");
              }}
              className={cn(
                "cursor-pointer text-left rounded-[14px] border-[1.5px] p-2.5 transition-all",
                scopeType === "range"
                  ? "border-[var(--study-panel-border)] bg-[color:var(--orange)]/20 shadow-[var(--study-glass-shadow)]"
                  : "border-[var(--study-border)] bg-[var(--study-surface-muted)] hover:border-[var(--study-pill-border)]"
              )}
            >
              <div className="flex items-center gap-1.5 font-sans text-xs font-black text-[var(--study-text)]">
                <Hash className="size-3.5 text-[color:var(--orange)]" />
                <span>Custom Page Range</span>
              </div>
              <p className="mt-1 text-[11px] text-[var(--study-text-muted)]">
                Pages {rangeStart} to {rangeEnd}
              </p>
            </button>
          </div>

          {scopeType === "range" && (
            <div className="flex items-center gap-2 rounded-[12px] border border-[var(--study-border)] bg-[var(--study-surface-muted)] px-3 py-2 text-xs text-[var(--study-text)]">
              <span className="font-mono text-[10px] font-bold">From Page</span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={rangeStartInput}
                onChange={(e) => {
                  const val = e.target.value;
                  if (/^\d*$/.test(val)) {
                    setRangeStartInput(val);
                    const parsed = parseInt(val, 10);
                    if (Number.isFinite(parsed) && parsed >= 1) {
                      setRangeStart(Math.min(totalBookPages, parsed));
                    }
                  }
                }}
                onBlur={() => commitRangeDraft()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitRangeDraft();
                  }
                }}
                placeholder="1"
                className="w-16 rounded border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] text-[var(--study-text)] px-2 py-0.5 text-center font-mono text-xs font-bold"
              />
              <span className="font-mono text-[10px] font-bold">to</span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={rangeEndInput}
                onChange={(e) => {
                  const val = e.target.value;
                  if (/^\d*$/.test(val)) {
                    setRangeEndInput(val);
                    const parsed = parseInt(val, 10);
                    if (Number.isFinite(parsed) && parsed >= 1) {
                      setRangeEnd(Math.min(totalBookPages, parsed));
                    }
                  }
                }}
                onBlur={() => commitRangeDraft()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitRangeDraft();
                  }
                }}
                placeholder={String(totalBookPages)}
                className="w-16 rounded border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] text-[var(--study-text)] px-2 py-0.5 text-center font-mono text-xs font-bold"
              />
            </div>
          )}

          {scopeType === "topic" && blueprintTopics.length > 1 && (
            <select
              value={activeTopic.id}
              onChange={(e) => {
                const chosen = blueprintTopics.find(
                  (t) => t.id === e.target.value
                );
                if (chosen) {
                  setSelectedTopicId(chosen.id);
                  if (
                    currentPageNumber < chosen.startPage ||
                    currentPageNumber > chosen.endPage
                  ) {
                    onNavigateToPage?.(chosen.startPage);
                  }
                }
              }}
              className="w-full cursor-pointer rounded-[12px] border border-[var(--study-border)] bg-[var(--study-surface-solid)] text-[var(--study-text)] px-3 py-1.5 font-sans text-xs font-bold"
            >
              {blueprintTopics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} (pp. {t.startPage}–{t.endPage})
                </option>
              ))}
            </select>
          )}
        </div>

        {/* 2. Voice & Depth */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
          <div className="space-y-1.5 min-w-0">
            <span className="block font-mono text-[10px] font-black uppercase tracking-wider text-[var(--study-text-soft)]">
              2. Lesson Depth
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-[12px] border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-1">
              {(
                [
                  { id: "auto", label: "Auto" },
                  { id: "concise", label: "Concise" },
                  { id: "deep", label: "Deep" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPacing(opt.id)}
                  className={cn(
                    "cursor-pointer rounded-lg py-1 font-mono text-[10px] font-black uppercase transition-colors",
                    pacing === opt.id
                      ? "bg-[color:var(--orange)] text-[#0f0e10]"
                      : "text-[var(--study-text-muted)] hover:text-[var(--study-text)]"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 min-w-0">
            <span className="block font-mono text-[10px] font-black uppercase tracking-wider text-[var(--study-text-soft)]">
              3. Tutor Voice
            </span>
            <div className="flex min-w-0 items-center gap-1.5">
              <select
                value={selectedVoice}
                onChange={(e) => setSelectedVoice(e.target.value)}
                className="min-w-0 w-full flex-1 truncate cursor-pointer rounded-[12px] border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)] text-[var(--study-text)] px-2.5 py-1.5 font-sans text-xs font-bold"
              >
                {WHITEBOARD_NARRATOR_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {v.tone}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handlePreviewVoice(selectedVoice)}
                disabled={previewingVoiceId === selectedVoice}
                title="Listen to tutor voice sample"
                className="shrink-0 cursor-pointer flex items-center justify-center rounded-[12px] border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] px-2.5 py-1.5 hover:bg-[color:var(--orange)] hover:text-[#0f0e10] disabled:opacity-50"
              >
                {previewingVoiceId === selectedVoice ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Volume2 className="size-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Status / Error Banner */}
        {serviceError && (
          <ServiceStatusBanner
            error={serviceError}
            onRetry={() => startGeneration(false)}
            onDismiss={() => setServiceError(null)}
          />
        )}

        {/* Planning / Recording Progress */}
        {(isPlanning || isGeneratingMore) && (() => {
          const totalSecs = audioPrepProgress?.total || lesson?.sections.length || 0;
          const readySecs = audioPrepProgress?.ready || 0;
          const settledSecs = readySecs + (audioPrepProgress?.failed || 0);
          const threshold = computeLaunchThreshold(totalSecs);
          const pct = totalSecs > 0 ? Math.min(100, Math.round((settledSecs / totalSecs) * 100)) : 0;
          const sec0Ready = isSectionAudioSettled(
            lesson?.voiceTracks?.[selectedVoice]?.sections?.[0]
          );

          return (
            <div className="flex flex-col gap-2 rounded-[14px] border-[1.5px] border-[var(--study-panel-border)] bg-[var(--study-surface-muted)] px-3 py-2.5 text-xs font-bold text-[var(--study-text)]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Loader2 className="size-4 animate-spin text-[color:var(--orange)] shrink-0" />
                  <span className="truncate">
                    {isPlanning
                      ? "Writing grounded lesson outline & connecting clinical pathway…"
                      : USE_LESSON_BOARD_V2
                      ? `Recording narrator voice: ${readySecs} of ${totalSecs} sections ready (auto-opens at ${threshold})…`
                      : `Drawing & narrating Scene 1 of ${video?.beats.length || "…"}…`}
                  </span>
                </div>
                {!isPlanning && USE_LESSON_BOARD_V2 && sec0Ready && lesson && (
                  <button
                    type="button"
                    onClick={() => {
                      warmLessonAudioContext();
                      setIsConfiguring(false);
                    }}
                    className="shrink-0 cursor-pointer rounded-full border border-[var(--study-panel-border)] bg-[var(--study-surface-solid)] px-2.5 py-0.5 font-mono text-[10px] font-black uppercase text-[var(--study-text)] hover:bg-[color:var(--orange)] hover:text-[#0f0e10] transition-colors"
                  >
                    Open Early
                  </button>
                )}
              </div>
              {!isPlanning && USE_LESSON_BOARD_V2 && totalSecs > 0 && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--study-border)]">
                  <div
                    className="h-full rounded-full bg-[color:var(--orange)] transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
            </div>
          );
        })()}

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-2 border-t border-[var(--study-border)]">
          {(canResumeLesson || canResumeLegacy) && !isPlanning && !isGeneratingMore && (
            <button
              type="button"
              onClick={() => setIsConfiguring(false)}
              className="cursor-pointer rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] px-3.5 py-2 font-mono text-[10px] font-black uppercase hover:bg-[var(--study-glass-hover)]"
            >
              Resume Lesson
            </button>
          )}
          <button
            type="button"
            disabled={isPlanning || isGeneratingMore}
            onClick={() => {
              warmLessonAudioContext();
              if (scopeType === "range") commitRangeDraft();
              startGeneration(false);
            }}
            className="flex-1 cursor-pointer rounded-full border-2 border-[var(--study-panel-border)] bg-[color:var(--orange)] px-5 py-2.5 font-sans text-xs font-black uppercase text-[#0f0e10] shadow-[var(--study-active-shadow)] hover:scale-[1.01] transition-transform flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {isPlanning ? (
              <>
                <Sparkles className="size-4 animate-pulse" />
                <span>Planning Lesson Map…</span>
              </>
            ) : isGeneratingMore ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>
                  {USE_LESSON_BOARD_V2 && audioPrepProgress
                    ? `Generating Voice (${audioPrepProgress.ready}/${audioPrepProgress.total})…`
                    : "Generating Voice…"}
                </span>
              </>
            ) : (
              <>
                <Play className="size-4 stroke-[2.5] fill-current" />
                <span>Launch Living Board</span>
              </>
            )}
          </button>
          {(lesson || video) && (
            <button
              type="button"
              disabled={isPlanning || isGeneratingMore}
              onClick={() => startGeneration(true)}
              title="Force regenerate fresh lesson"
              className="cursor-pointer rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] text-[var(--study-text)] p-2.5 hover:bg-[color:var(--orange)] hover:text-[#0f0e10] disabled:opacity-50"
            >
              <RefreshCw className="size-4 stroke-[2.5]" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
