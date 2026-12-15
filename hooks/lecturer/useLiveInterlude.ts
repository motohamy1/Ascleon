"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveVoice } from "@/hooks/useLiveVoice";
import type { StudyLanguage } from "@/lib/language";
import {
  LECTURER_INTERLUDE_COUNTDOWN_MS,
  LECTURER_INTERLUDE_SILENCE_MS,
  LECTURER_MAX_INTERLUDES_PER_SESSION,
  type DetourNodeRecord,
  type InterludeExhibitCard,
  type LectureScope,
} from "@/types/lecturer";

/**
 * Single allowed live tool during a `Live Interlude` so `gemini-4-live`
 * renders a compact exhibit card below the active beat without mutating the main timeline.
 */
export const RENDER_INTERLUDE_EXHIBIT_TOOL = {
  name: "render_interlude_exhibit",
  description:
    "Render a compact explanatory card or comparison table below the current Lecture Beat during a Live Interlude.",
  parameters: {
    type: "OBJECT",
    properties: {
      title: { type: "STRING", description: "Short clinical title for the interlude exhibit." },
      summary: { type: "STRING", description: "Focused explanation answering the student's question." },
      bullets: {
        type: "ARRAY",
        items: { type: "STRING" },
        description: "Up to 4 high-yield takeaway points.",
      },
      comparisonRows: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            left: { type: "STRING" },
            right: { type: "STRING" },
          },
          required: ["left", "right"],
        },
        description: "Optional concise side-by-side comparison pairs.",
      },
    },
    required: ["title", "summary"],
  },
} as const;

export interface StartInterludeParams {
  beatIndex: number;
  beatTitle: string;
  pageAnchor: number;
  initialQuestion?: string;
}

export interface UseLiveInterludeOptions {
  sessionId: string | null;
  bookId: string;
  bookTitle: string;
  lockedScope: LectureScope | null;
  language: StudyLanguage;
  voiceName?: string;
  noisyPlace?: boolean;
  onAutoResume?: () => void;
}

/**
 * Manages a temporary `Live Interlude` session over `useLiveVoice` (`gemini-4-live`)
 * with single-tool containment, automatic Text Fallback (`/detour`), soft cap = 10,
 * and a 15s silence timeout + 5s countdown before auto-resuming the planned lecture.
 */
export function useLiveInterlude(options: UseLiveInterludeOptions) {
  const {
    sessionId,
    bookId,
    bookTitle,
    lockedScope,
    language,
    voiceName,
    noisyPlace = false,
    onAutoResume,
  } = options;

  const [isActive, setIsActive] = useState(false);
  const [isTextFallback, setIsTextFallback] = useState(false);
  const [isSubmittingText, setIsSubmittingText] = useState(false);
  const [interludeExhibits, setInterludeExhibits] = useState<InterludeExhibitCard[]>([]);
  const [silenceCountdownSec, setSilenceCountdownSec] = useState<number | null>(null);
  const [fallbackMessages, setFallbackMessages] = useState<
    Array<{ id: string; role: "user" | "mentor"; text: string }>
  >([]);

  const activeBeatRef = useRef<{ beatIndex: number; beatTitle: string; pageAnchor: number }>({
    beatIndex: 0,
    beatTitle: lockedScope?.topicTitle || bookTitle,
    pageAnchor: lockedScope?.startPage || 1,
  });
  const lastActivityAtRef = useRef<number>(Date.now());
  const onAutoResumeRef = useRef(onAutoResume);
  onAutoResumeRef.current = onAutoResume;

  const touchActivity = useCallback(() => {
    lastActivityAtRef.current = Date.now();
    setSilenceCountdownSec(null);
  }, []);

  const appendExhibit = useCallback((card: InterludeExhibitCard) => {
    setInterludeExhibits((prev) => {
      if (prev.length >= LECTURER_MAX_INTERLUDES_PER_SESSION) return prev;
      return [...prev, card];
    });
  }, []);

  const remainingInterludes = Math.max(
    0,
    LECTURER_MAX_INTERLUDES_PER_SESSION - interludeExhibits.length
  );

  const customTokenEndpoint = useMemo(
    () => (sessionId ? `/api/lecturer/sessions/${sessionId}/live-token` : undefined),
    [sessionId]
  );

  const handleCustomToolCall = useCallback(
    async (call: { id: string; name: string; args: Record<string, unknown> }) => {
      if (call.name !== "render_interlude_exhibit") {
        // Single-tool containment: ignore any non-interlude tool call cleanly.
        return { ignored: true, reason: "Only render_interlude_exhibit is permitted during Live Interludes." };
      }

      if (interludeExhibits.length >= LECTURER_MAX_INTERLUDES_PER_SESSION) {
        return {
          created: false,
          reason: `Maximum ${LECTURER_MAX_INTERLUDES_PER_SESSION} interlude exhibits reached.`,
        };
      }

      const rawTitle = String(call.args?.title || activeBeatRef.current.beatTitle).trim();
      const rawSummary = String(call.args?.summary || "").trim();
      if (!rawSummary) return { created: false };

      const bullets = Array.isArray(call.args?.bullets)
        ? call.args.bullets.map((b) => String(b).trim()).filter(Boolean).slice(0, 4)
        : undefined;

      const comparisonRows = Array.isArray(call.args?.comparisonRows)
        ? call.args.comparisonRows
            .map((row) => {
              const r = row as Record<string, unknown>;
              return {
                left: String(r?.left || "").trim(),
                right: String(r?.right || "").trim(),
              };
            })
            .filter((r) => r.left && r.right)
            .slice(0, 6)
        : undefined;

      appendExhibit({
        id: `interlude-${activeBeatRef.current.beatIndex}-${Date.now()}`,
        parentBeatIndex: activeBeatRef.current.beatIndex,
        title: rawTitle,
        summary: rawSummary,
        bullets,
        comparisonRows,
        createdAt: new Date().toISOString(),
      });
      touchActivity();
      return { created: true };
    },
    [appendExhibit, interludeExhibits.length, touchActivity]
  );

  const liveVoice = useLiveVoice({
    bookId,
    bookTitle,
    bookTopic: lockedScope?.topicTitle,
    pageNumber: activeBeatRef.current.pageAnchor,
    pageText: "",
    studyScope: lockedScope
      ? {
          type: lockedScope.type,
          topicTitle: lockedScope.topicTitle,
          startPage: lockedScope.startPage,
          endPage: lockedScope.endPage,
        }
      : undefined,
    language,
    voiceName,
    noisyPlace,
    allowMicFallback: true,
    customTokenEndpoint,
    customTokenBody: useMemo(
      () => ({
        voiceName,
        language,
        noisyPlace,
      }),
      [voiceName, language, noisyPlace]
    ),
    extraToolDeclarations: [RENDER_INTERLUDE_EXHIBIT_TOOL],
    onCustomToolCall: handleCustomToolCall,
    onUserSpeechTurn: () => touchActivity(),
    onTurnDrain: () => touchActivity(),
  });

  // Automatically enable Text Fallback whenever live voice hits mic/connection error.
  useEffect(() => {
    if (isActive && liveVoice.status === "error") {
      setIsTextFallback(true);
    }
  }, [isActive, liveVoice.status]);

  const sendTextQuestion = useCallback(
    async (rawQuestion: string) => {
      const question = rawQuestion.trim();
      if (!question) return;
      touchActivity();

      if (interludeExhibits.length >= LECTURER_MAX_INTERLUDES_PER_SESSION) {
        setFallbackMessages((prev) => [
          ...prev,
          {
            id: `limit-${Date.now()}`,
            role: "mentor",
            text: `Reached the ${LECTURER_MAX_INTERLUDES_PER_SESSION}-question interlude cap for this session. Resume the lecture when ready.`,
          },
        ]);
        return;
      }

      // If Live socket is healthy and not in text fallback, steer Gemini Live directly.
      if (!isTextFallback && liveVoice.isConnected) {
        liveVoice.sendTextMessage(question);
        return;
      }

      if (!sessionId) return;
      setIsSubmittingText(true);
      setFallbackMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: "user", text: question },
      ]);

      try {
        const res = await fetch(`/api/lecturer/sessions/${sessionId}/detour`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            parentSectionIndex: activeBeatRef.current.beatIndex,
            question,
          }),
        });
        if (!res.ok) {
          throw new Error(`Text interlude fallback failed (${res.status})`);
        }
        const data = (await res.json()) as { detour?: DetourNodeRecord };
        if (data.detour) {
          appendExhibit({
            id: data.detour.id,
            parentBeatIndex: data.detour.parentSectionIndex,
            title: data.detour.title,
            summary: data.detour.summary,
            createdAt: data.detour.createdAt,
          });
          setFallbackMessages((prev) => [
            ...prev,
            { id: `m-${Date.now()}`, role: "mentor", text: data.detour!.summary },
          ]);
        }
      } catch (err) {
        setFallbackMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: "mentor",
            text: err instanceof Error ? err.message : "Could not send question.",
          },
        ]);
      } finally {
        setIsSubmittingText(false);
        touchActivity();
      }
    },
    [appendExhibit, interludeExhibits.length, isTextFallback, liveVoice, sessionId, touchActivity]
  );

  const startInterlude = useCallback(
    async (params: StartInterludeParams) => {
      activeBeatRef.current = {
        beatIndex: params.beatIndex,
        beatTitle: params.beatTitle,
        pageAnchor: params.pageAnchor,
      };
      setIsActive(true);
      setIsTextFallback(false);
      touchActivity();

      if (!sessionId) {
        setIsTextFallback(true);
        return;
      }

      try {
        const ok = await liveVoice.connect();
        if (!ok) {
          setIsTextFallback(true);
          if (params.initialQuestion) {
            await sendTextQuestion(params.initialQuestion);
          }
          return;
        }
        liveVoice.sendSilentContextUpdate(
          `[LIVE INTERLUDE CONTEXT] Beat #${params.beatIndex}: "${params.beatTitle}" (p. ${params.pageAnchor}). Answer briefly and stay strictly inside Lecture Scope.`
        );
        if (params.initialQuestion) {
          liveVoice.sendTextMessage(params.initialQuestion);
        }
      } catch {
        setIsTextFallback(true);
        if (params.initialQuestion) {
          await sendTextQuestion(params.initialQuestion);
        }
      }
    },
    [liveVoice, sendTextQuestion, sessionId, touchActivity]
  );

  const endInterlude = useCallback(() => {
    setIsActive(false);
    setSilenceCountdownSec(null);
    liveVoice.disconnect();
  }, [liveVoice]);

  // 15s silence timeout with visible 5s countdown before auto-resuming planned lecture.
  useEffect(() => {
    if (!isActive) return;

    const timer = window.setInterval(() => {
      // Never count down while Dr. Ascleon is actively speaking or submitting text fallback.
      if (liveVoice.status === "speaking" || isSubmittingText) {
        touchActivity();
        return;
      }

      const idleMs = Date.now() - lastActivityAtRef.current;
      const countdownStartMs = LECTURER_INTERLUDE_SILENCE_MS - LECTURER_INTERLUDE_COUNTDOWN_MS;
      if (idleMs >= LECTURER_INTERLUDE_SILENCE_MS) {
        setIsActive(false);
        setSilenceCountdownSec(null);
        liveVoice.disconnect();
        onAutoResumeRef.current?.();
        return;
      }

      if (idleMs >= countdownStartMs) {
        const secsLeft = Math.max(1, Math.ceil((LECTURER_INTERLUDE_SILENCE_MS - idleMs) / 1000));
        setSilenceCountdownSec(secsLeft);
      } else {
        setSilenceCountdownSec(null);
      }
    }, 500);

    return () => window.clearInterval(timer);
  }, [isActive, isSubmittingText, liveVoice, touchActivity]);

  return {
    isActive,
    isTextFallback,
    isSubmittingText,
    status: liveVoice.status,
    errorMessage: liveVoice.errorMessage,
    isMuted: liveVoice.isMuted,
    toggleMute: liveVoice.toggleMute,
    messages: isTextFallback ? fallbackMessages : liveVoice.messages,
    currentCaption: liveVoice.currentCaption,
    interludeExhibits,
    remainingInterludes,
    silenceCountdownSec,
    getLiveAudioLevels: liveVoice.getAudioLevels,
    startInterlude,
    sendTextQuestion,
    endInterlude,
    touchActivity,
  };
}
