"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Mic,
  MicOff,
  PhoneOff,
  Settings2,
  Captions,
  ShieldAlert,
  Sparkles,
  X,
  RefreshCw,
  AlertCircle,
  Send,
  MessageSquare,
  RotateCcw,
  Eye,
  GraduationCap,
  BookOpen,
  Volume2,
  VolumeX,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { StudyLanguage } from "@/lib/language";
import { AVAILABLE_LIVE_VOICES } from "@/lib/voice-config";
import {
  VOICE_ANSWER_DEPTHS,
  VOICE_TEACHING_MODES,
  type VoiceAnswerDepth,
  type VoiceTransportPreference,
} from "@/lib/voice/mentor-ui";
import { StudyLanguageSwitch } from "@/components/reader/StudyLanguageSwitch";
import { useVoiceSession } from "@/components/reader/VoiceSessionContext";
import {
  ClinicalChallengeCard,
  LiveSketchBoardCard,
} from "@/components/reader/VoiceLiveStageCard";
import { BiDiText, resolveTextDirection } from "@/components/ui/BiDiText";

interface AscleonVoiceStudioProps {
  currentPageNumber: number;
  onStudyLanguageChange?: (lang: StudyLanguage) => void;
  onClose?: () => void;
  onTriggerMorph?: () => void;
  onContinueInChat?: (summaryText: string) => void;
}

export function AscleonVoiceStudio({
  currentPageNumber,
  onStudyLanguageChange,
  onClose,
  onTriggerMorph,
  onContinueInChat,
}: AscleonVoiceStudioProps) {
  const {
    status,
    isConnected,
    isActiveOrConnecting,
    isMuted,
    toggleMute,
    noisyPlace,
    setNoisyPlace,
    teachingMode,
    setTeachingMode,
    answerDepth,
    setAnswerDepth,
    responseMode,
    setResponseMode,
    transportPreference,
    setTransportPreference,
    activeTransport,
    isHoldToTalkActive,
    startHoldToTalk,
    stopHoldToTalk,
    connect,
    disconnect,
    reconnectSession,
    resetSession,
    prefetchToken,
    bindVisualizerElement,
    bindWaveformCanvas,
    sendTextMessage,
    sendCoachingCue,
    shareCurrentPageVisual,
    canSendPageVisual,
    messages,
    currentCaption,
    liveUserCaption,
    isAudioPlaybackBlocked,
    resumeBlockedAudio,
    errorMessage,
    activeVisualTrigger,
    activeToolStatus,
    liveSketch,
    clearLiveSketch,
    clinicalChallenge,
    clearClinicalChallenge,
    highlightQuote,
    navigateToPage,
    clearVisualTrigger,
    voiceName,
    setVoiceName,
    language,
  } = useVoiceSession();

  const [showSettings, setShowSettings] = useState(false);
  const [showTranscriptSheet, setShowTranscriptSheet] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [visualSharedNotice, setVisualSharedNotice] = useState(false);
  const [typedInput, setTypedInput] = useState("");
  const orbContainerRef = useRef<HTMLDivElement>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement>(null);
  const transcriptScrollRef = useRef<HTMLDivElement>(null);

  const activeModeMeta =
    VOICE_TEACHING_MODES.find((m) => m.id === teachingMode) || VOICE_TEACHING_MODES[0];
  const activeDepthMeta =
    VOICE_ANSWER_DEPTHS.find((d) => d.id === answerDepth) || VOICE_ANSWER_DEPTHS[1];

  const cycleAnswerDepth = () => {
    const order: VoiceAnswerDepth[] = ["quick", "normal", "deep"];
    const next = order[(order.indexOf(answerDepth) + 1) % order.length];
    setAnswerDepth(next);
  };

  const handleSharePageVisual = () => {
    if (shareCurrentPageVisual()) {
      setVisualSharedNotice(true);
      window.setTimeout(() => setVisualSharedNotice(false), 2000);
    }
  };

  useEffect(() => {
    bindVisualizerElement(orbContainerRef.current);
    bindWaveformCanvas(waveformCanvasRef.current);
    return () => {
      bindVisualizerElement(null);
      bindWaveformCanvas(null);
    };
  }, [bindVisualizerElement, bindWaveformCanvas, isActiveOrConnecting]);

  // Prefetch ephemeral token while idle so tapping Start connects fast
  useEffect(() => {
    if (status === "idle") {
      prefetchToken();
    }
  }, [status, prefetchToken]);

  // Auto-scroll transcript when sheet or post-call log updates
  useEffect(() => {
    if (transcriptScrollRef.current) {
      transcriptScrollRef.current.scrollTop = transcriptScrollRef.current.scrollHeight;
    }
  }, [messages, currentCaption, showTranscriptSheet]);

  // Spacebar hold-to-talk when noisyPlace is active
  useEffect(() => {
    if (!isConnected || !noisyPlace) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === "Space" &&
        !e.repeat &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          (e.target as HTMLElement)?.isContentEditable
        )
      ) {
        e.preventDefault();
        startHoldToTalk();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        stopHoldToTalk();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [isConnected, noisyPlace, startHoldToTalk, stopHoldToTalk]);

  const handleStarterChip = async (prompt: string) => {
    if (!isConnected) {
      const ok = await connect();
      if (!ok) return;
    }
    sendTextMessage(prompt);
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedInput.trim()) return;
    const text = typedInput.trim();
    setTypedInput("");
    if (!isConnected) {
      const ok = await connect();
      if (!ok) return;
    }
    sendTextMessage(text);
  };

  const statusLabel =
    status === "connecting"
      ? language === "ar"
        ? "جاري الاتصال…"
        : "Connecting…"
      : status === "reconnecting"
      ? language === "ar"
        ? "إعادة الاتصال…"
        : "Reconnecting…"
      : activeToolStatus
      ? language === "ar"
        ? "بيراجع الكتاب…"
        : "Checking book…"
      : status === "thinking"
      ? language === "ar"
        ? "بيفكر…"
        : "Thinking…"
      : status === "speaking"
      ? language === "ar"
        ? "يتحدث"
        : "Speaking"
      : liveUserCaption
      ? language === "ar"
        ? "سامعك…"
        : "Hearing you…"
      : isMuted
      ? language === "ar"
        ? "الميكروفون مكتوم"
        : "Muted"
      : noisyPlace
      ? isHoldToTalkActive
        ? language === "ar"
          ? "يستمع إليك…"
          : "Listening…"
        : language === "ar"
        ? "اضغط مطولاً للتحدث"
        : "Hold to speak"
      : language === "ar"
      ? "يستمع"
      : "Listening";

  const coachingChips =
    language === "ar"
      ? [
          { label: "أبسط", cue: "اشرحلي النقطة دي بأبسط طريقة ممكنة في جملتين." },
          { label: "بطّئ شوية", cue: "ممكن تبطّئ شوية وتمشي معايا خطوة بخطوة؟" },
          { label: "مثال عملي", cue: "اديني مثال كلينيكال بسيط وواقعي يثبت الفكرة دي." },
          { label: "اسألني", cue: "اسألني سؤال سريع أتأكد إني فهمت النقطة دي صح." },
        ]
      : language === "mixed"
      ? [
          { label: "أبسط", cue: "ممكن تشرح الـ concept ده بشكل أبسط في جملتين؟" },
          { label: "بطّئ شوية", cue: "بطّئ شوية ونمشي step by step." },
          { label: "مثال عملي", cue: "اديني clinical case مثال سريع على الكلام ده." },
          { label: "اسألني", cue: "Quiz me بسؤال سريع على النقطة دي." },
        ]
      : [
          { label: "Simpler", cue: "Can you explain that much more simply in two sentences?" },
          { label: "Slower", cue: "Slow down a bit and walk me through step by step." },
          { label: "Example", cue: "Give me a quick clinical example to make that stick." },
          { label: "Quiz me", cue: "Ask me one quick question to check my understanding." },
        ];

  const latestMentorMessage = [...messages].reverse().find((m) => m.role === "mentor");
  const latestCaption = currentCaption || (latestMentorMessage ? latestMentorMessage.text : "");
  const hasLiveCoStage = Boolean(liveSketch || clinicalChallenge);

  // Settings Popover / Sheet (shared across Idle & Live)
  const renderSettingsPanel = () => {
    if (!showSettings) return null;
    return (
      <div className="absolute right-3 top-14 z-30 w-72 rounded-2xl border-2 border-[var(--study-panel-border)] bg-[var(--study-surface-solid)] p-4 text-[var(--study-text)] shadow-[var(--study-shadow-lg)]">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-black uppercase tracking-wider">Voice Settings</span>
          <button
            type="button"
            onClick={() => setShowSettings(false)}
            className="cursor-pointer rounded-full p-1 hover:bg-[var(--study-glass-hover)]"
            aria-label="Close settings"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-3.5 text-xs">
          {/* Teaching Mode */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-[var(--study-text-muted)]">
              {language === "ar" ? "أسلوب التدريس" : "Teaching Mode"}
            </label>
            <div className="grid grid-cols-3 gap-1">
              {VOICE_TEACHING_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setTeachingMode(m.id)}
                  className={cn(
                    "cursor-pointer rounded-xl border px-2 py-1.5 text-[10.5px] font-bold transition-colors",
                    teachingMode === m.id
                      ? "border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10]"
                      : "border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
                  )}
                  title={language === "ar" ? m.shortAr : m.shortEn}
                >
                  {language === "ar" ? m.labelAr : m.labelEn.split(" ")[0]}
                </button>
              ))}
            </div>
          </div>

          {/* Answer Depth */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-[var(--study-text-muted)]">
              {language === "ar" ? "عمق الرد" : "Answer Depth"}
            </label>
            <div className="grid grid-cols-3 gap-1">
              {VOICE_ANSWER_DEPTHS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setAnswerDepth(d.id)}
                  className={cn(
                    "cursor-pointer rounded-xl border px-2 py-1.5 text-[10.5px] font-bold transition-colors",
                    answerDepth === d.id
                      ? "border-[var(--study-panel-border)] bg-[color:var(--mint)] text-[#0f0e10]"
                      : "border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
                  )}
                  title={language === "ar" ? d.shortAr : d.shortEn}
                >
                  {language === "ar" ? d.labelAr : d.labelEn}
                </button>
              ))}
            </div>
          </div>

          {/* Voice Engine / Transport */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-[11px] font-bold text-[var(--study-text-muted)]">
                {language === "ar" ? "محرك الصوت" : "Voice Engine"}
              </label>
              <span className="rounded-full bg-[var(--study-surface-muted)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--study-text-muted)]">
                {activeTransport === "livekit" ? "LiveKit WebRTC" : "Direct Live"}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: "auto", label: "Auto" },
                  { id: "livekit", label: "LiveKit" },
                  { id: "direct", label: "Direct" },
                ] as Array<{ id: VoiceTransportPreference; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isConnected}
                  onClick={() => setTransportPreference(opt.id)}
                  className={cn(
                    "cursor-pointer rounded-xl border px-2 py-1.5 text-[10.5px] font-bold transition-colors disabled:opacity-50",
                    transportPreference === opt.id
                      ? "border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10]"
                      : "border-[var(--study-border)] bg-[var(--study-surface-muted)] text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Language */}
          {onStudyLanguageChange && (
            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-[var(--study-text-muted)]">
                Session Language
              </label>
              <StudyLanguageSwitch
                currentLanguage={language}
                onLanguageChange={onStudyLanguageChange}
              />
            </div>
          )}

          {/* Voice Persona */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-[var(--study-text-muted)]">
              Mentor Voice {isConnected ? "(next session)" : ""}
            </label>
            <select
              value={voiceName}
              disabled={isConnected}
              onChange={(e) => setVoiceName(e.target.value)}
              className="w-full cursor-pointer rounded-xl border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] px-3 py-1.5 text-xs font-bold text-[var(--study-text)] focus:outline-none disabled:opacity-50"
            >
              {AVAILABLE_LIVE_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.gender}) — {v.tone}
                </option>
              ))}
            </select>
          </div>

          {/* Noisy Place Toggle */}
          <div className="flex items-start justify-between gap-3 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-2.5">
            <div>
              <div className="font-bold text-[var(--study-text)]">
                {language === "ar" ? "مكان مزدحم (اضغط للتحدث)" : "Noisy place (Hold-to-talk)"}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug text-[var(--study-text-muted)]">
                {language === "ar"
                  ? "يمنع الضوضاء المحيطة من مقاطعة الشرح."
                  : "Manual hold-to-speak so background chatter never interrupts."}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={noisyPlace}
              onClick={() => setNoisyPlace(!noisyPlace)}
              className={cn(
                "relative mt-0.5 h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-[var(--study-panel-border)] transition-colors duration-150",
                noisyPlace ? "bg-[color:var(--orange)]" : "bg-[var(--study-surface-solid)]"
              )}
            >
              <span
                className={cn(
                  "block size-4 rounded-full bg-[var(--study-text)] transition-transform duration-150",
                  noisyPlace ? "translate-x-5" : "translate-x-0.5"
                )}
              />
            </button>
          </div>

          {/* Captions Toggle */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--study-border)] bg-[var(--study-surface-muted)] p-2.5">
            <span className="font-bold text-[var(--study-text)]">
              {language === "ar" ? "إظهار الترجمة الحية" : "Live mentor captions"}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={showCaptions}
              onClick={() => setShowCaptions((prev) => !prev)}
              className={cn(
                "relative h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-[var(--study-panel-border)] transition-colors duration-150",
                showCaptions ? "bg-[color:var(--mint)]" : "bg-[var(--study-surface-solid)]"
              )}
            >
              <span
                className={cn(
                  "block size-4 rounded-full bg-[var(--study-text)] transition-transform duration-150",
                  showCaptions ? "translate-x-5" : "translate-x-0.5"
                )}
              />
            </button>
          </div>
        </div>
      </div>
    );
  };

  // =========================================================================
  // 1. FOCUSED LIVE MODE (ChatGPT / Gemini / Claude style)
  // =========================================================================
  if (isActiveOrConnecting) {
    return (
      <div className="relative flex h-full flex-col justify-between overflow-hidden bg-transparent text-[var(--study-text)]">
        {/* Quiet Top Bar */}
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={cn(
                "size-2 shrink-0 rounded-full transition-colors duration-200",
                status === "speaking"
                  ? "bg-[color:var(--mint)]"
                  : status === "connecting" || status === "reconnecting" || status === "thinking"
                  ? "bg-amber-400 animate-pulse motion-reduce:animate-none"
                  : isMuted
                  ? "bg-red-400"
                  : "bg-[color:var(--orange)]"
              )}
            />
            <span className="text-xs font-semibold tracking-wide text-[var(--study-text-soft)]">
              {statusLabel}
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-[var(--study-pill-border)] bg-[var(--study-surface)] px-2 py-0.5 text-[10px] font-bold text-[var(--study-text-muted)]">
              <GraduationCap className="size-3" />
              <span>{language === "ar" ? activeModeMeta.labelAr : activeModeMeta.labelEn}</span>
            </span>
            <button
              type="button"
              onClick={cycleAnswerDepth}
              className="cursor-pointer rounded-full border border-[var(--study-pill-border)] bg-[var(--study-surface)] px-2 py-0.5 text-[10px] font-bold text-[var(--study-text-soft)] hover:border-[color:var(--orange)]"
              title={language === "ar" ? activeDepthMeta.shortAr : activeDepthMeta.shortEn}
            >
              {language === "ar" ? activeDepthMeta.labelAr : activeDepthMeta.labelEn}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setResponseMode(responseMode === "spoken" ? "silent" : "spoken")}
              className={cn(
                "flex h-8 cursor-pointer items-center gap-1 rounded-full border-[1.5px] px-2 text-[10.5px] font-bold transition-colors",
                responseMode === "silent"
                  ? "border-[var(--study-panel-border)] bg-[var(--study-surface-muted)] text-[var(--study-text-muted)]"
                  : "border-[var(--study-pill-border)] bg-[var(--study-surface)] text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
              )}
              title={
                responseMode === "spoken"
                  ? "Switch to silent text responses"
                  : "Switch to spoken voice responses"
              }
              aria-label={responseMode === "spoken" ? "Switch to silent mode" : "Switch to spoken mode"}
            >
              {responseMode === "spoken" ? (
                <Volume2 className="size-3.5" />
              ) : (
                <VolumeX className="size-3.5" />
              )}
              <span className="hidden md:inline">
                {responseMode === "spoken"
                  ? language === "ar"
                    ? "صوت"
                    : "Spoken"
                  : language === "ar"
                    ? "صامت"
                    : "Silent"}
              </span>
            </button>
            {canSendPageVisual && (
              <button
                type="button"
                onClick={handleSharePageVisual}
                disabled={!isConnected}
                className={cn(
                  "flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] px-2.5 text-[11px] font-bold transition-colors disabled:opacity-40",
                  visualSharedNotice
                    ? "border-[var(--study-panel-border)] bg-[color:var(--mint)] text-[#0f0e10]"
                    : "border-[var(--study-pill-border)] bg-[var(--study-surface)] text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
                )}
                title={
                  language === "ar"
                    ? "شارك صورة الصفحة الحالية مع المدرس"
                    : "Share current page/diagram visual with the tutor"
                }
              >
                <Eye className="size-3.5" />
                <span className="hidden sm:inline">
                  {visualSharedNotice
                    ? language === "ar"
                      ? "تمت المشاركة"
                      : "Shared"
                    : language === "ar"
                      ? "شارك الصفحة"
                      : "Share Visual"}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className={cn(
                "flex size-8 cursor-pointer items-center justify-center rounded-full border-[1.5px] transition-colors",
                showSettings
                  ? "border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10]"
                  : "border-[var(--study-pill-border)] bg-[var(--study-surface)] text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
              )}
              title="Voice settings"
              aria-label="Voice settings"
            >
              <Settings2 className="size-4" />
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="flex size-8 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface)] text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
                title="Minimize"
                aria-label="Minimize"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        </div>

        {renderSettingsPanel()}

        {/* Autoplay Blocked Banner */}
        {isAudioPlaybackBlocked && responseMode === "spoken" && (
          <button
            type="button"
            onClick={() => void resumeBlockedAudio()}
            className="mx-auto mt-1 flex cursor-pointer items-center gap-2 rounded-full border border-[var(--study-amber-border)] bg-[var(--study-amber-bg)] px-3 py-1 text-[11px] font-bold text-[var(--study-amber-text)] shadow-sm"
          >
            <Volume2 className="size-3.5" />
            <span>
              {language === "ar"
                ? "اضغط لتشغيل صوت المدرس"
                : "Tap to enable tutor sound"}
            </span>
          </button>
        )}

        {/* Live Agent Tool Activity Pill */}
        {activeToolStatus && (
          <div
            dir="auto"
            className="mx-auto mt-1 flex max-w-[90%] items-center gap-2 rounded-full border border-[var(--study-active-border)] bg-[var(--study-active-bg)] px-3 py-1 text-[11px] font-semibold text-[var(--study-active-text)] shadow-sm"
          >
            <BookOpen className="size-3.5 shrink-0 animate-pulse" />
            <span className="truncate">{activeToolStatus}</span>
          </div>
        )}

        {/* Optional Visual Grounding Pill */}
        {activeVisualTrigger && (
          <div className="mx-auto mt-1 flex max-w-[90%] items-center gap-2 rounded-full border border-[var(--study-teal-border)] bg-[var(--study-teal-bg)] px-3 py-1 text-[11px] text-[var(--study-teal-text)]">
            <Sparkles className="size-3.5 shrink-0" />
            <button
              type="button"
              onClick={() => {
                if (activeVisualTrigger.pageNumber && activeVisualTrigger.quote) {
                  highlightQuote(activeVisualTrigger.pageNumber, activeVisualTrigger.quote);
                }
              }}
              className="truncate cursor-pointer font-semibold hover:underline"
              title={activeVisualTrigger.quote || activeVisualTrigger.conceptName}
            >
              {activeVisualTrigger.conceptName}
            </button>
            {activeVisualTrigger.action === "open_morph" && onTriggerMorph && (
              <button
                type="button"
                onClick={onTriggerMorph}
                className="cursor-pointer rounded-full bg-[color:var(--mint)] px-2 py-0.5 text-[10px] font-black text-[#0f0e10]"
              >
                Open Morph
              </button>
            )}
            <button
              type="button"
              onClick={clearVisualTrigger}
              className="cursor-pointer opacity-70 hover:opacity-100"
              aria-label="Dismiss visual trigger"
            >
              <X className="size-3" />
            </button>
          </div>
        )}

        {/* Centre Reactive Orb OR Docked Co-Stage */}
        {hasLiveCoStage ? (
          <div className="study-scrollbar flex flex-1 flex-col gap-2.5 overflow-y-auto px-4 py-2">
            {liveSketch && (
              <LiveSketchBoardCard
                key={liveSketch.id}
                sketch={liveSketch}
                language={language}
                onJumpToPage={navigateToPage}
                onDismiss={clearLiveSketch}
              />
            )}
            {clinicalChallenge && (
              <ClinicalChallengeCard
                key={clinicalChallenge.id}
                challenge={clinicalChallenge}
                language={language}
                onAskCue={(cue) => void sendCoachingCue(cue)}
                onJumpToPage={navigateToPage}
                onDismiss={clearClinicalChallenge}
              />
            )}

            {/* Docked Live Orb Bar */}
            <div className="mt-auto flex items-center gap-3 rounded-2xl border-2 border-[var(--study-panel-border)] bg-[var(--study-surface)] px-3 py-2 shadow-[var(--study-shadow)]">
              <div
                ref={orbContainerRef}
                style={
                  {
                    "--voice-level": "0",
                    "--voice-scale": "1",
                  } as React.CSSProperties
                }
                className="relative flex shrink-0 items-center justify-center"
              >
                <button
                  type="button"
                  onPointerDown={(e) => {
                    if (!noisyPlace) return;
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {}
                    startHoldToTalk();
                  }}
                  onPointerUp={(e) => {
                    if (!noisyPlace) return;
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {}
                    stopHoldToTalk();
                  }}
                  onPointerCancel={(e) => {
                    if (!noisyPlace) return;
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {}
                    stopHoldToTalk();
                  }}
                  onClick={!noisyPlace ? toggleMute : undefined}
                  className={cn(
                    "relative z-10 flex size-12 cursor-pointer select-none touch-none items-center justify-center rounded-full border-2 border-[var(--study-panel-border)] transition-colors duration-200",
                    status === "speaking"
                      ? "bg-[color:var(--mint)] text-[#0f0e10]"
                      : status === "connecting" || status === "reconnecting" || status === "thinking"
                      ? "bg-amber-300 text-[#0f0e10]"
                      : isMuted
                      ? "bg-[var(--study-surface-solid)] text-[var(--study-text-muted)]"
                      : isHoldToTalkActive
                      ? "bg-[color:var(--orange)] text-[#0f0e10] ring-4 ring-[color:var(--orange)]/40"
                      : "bg-[color:var(--orange)] text-[#0f0e10]"
                  )}
                  style={{ transform: "scale(var(--voice-scale, 1))" }}
                  aria-label={noisyPlace ? "Hold to speak" : isMuted ? "Unmute microphone" : "Mute microphone"}
                >
                  {status === "connecting" || status === "reconnecting" || status === "thinking" ? (
                    <RefreshCw className="size-5 animate-spin motion-reduce:animate-none" />
                  ) : isMuted ? (
                    <MicOff className="size-5" />
                  ) : (
                    <Mic className="size-5" />
                  )}
                </button>
              </div>

              <div className="min-w-0 flex-1">
                <canvas
                  ref={waveformCanvasRef}
                  width={180}
                  height={20}
                  aria-hidden="true"
                  className="h-5 w-full max-w-[180px] opacity-90"
                />
                {showCaptions && (liveUserCaption || latestCaption) && (
                  <p
                    dir="auto"
                    onClick={() => setShowTranscriptSheet(true)}
                    className="mt-0.5 cursor-pointer truncate text-[11.5px] font-medium text-[var(--study-text)] hover:underline"
                    title="Tap to view full transcript"
                  >
                    {liveUserCaption || latestCaption}
                  </p>
                )}
                {noisyPlace && isConnected && (
                  <p className="text-[9.5px] font-semibold text-[var(--study-text-muted)]">
                    {isHoldToTalkActive
                      ? language === "ar"
                        ? "اترك عند الانتهاء"
                        : "Release when done"
                      : language === "ar"
                      ? "اضغط مطولاً أو Space للتحدث"
                      : "Hold mic or Space to speak"}
                  </p>
                )}
              </div>
            </div>

            {/* Compact Coaching Chips */}
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {coachingChips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  disabled={!isConnected}
                  onClick={() => sendCoachingCue(chip.cue)}
                  className="cursor-pointer rounded-full border border-[var(--study-pill-border)] bg-[var(--study-surface)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--study-text-soft)] transition-colors hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)] disabled:opacity-40"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div
            ref={orbContainerRef}
            style={
              {
                "--voice-level": "0",
                "--voice-scale": "1",
              } as React.CSSProperties
            }
            className="relative flex items-center justify-center"
          >
            {/* Outer Ambient Halo */}
            <div
              className={cn(
                "pointer-events-none absolute size-44 rounded-full transition-colors duration-300 motion-reduce:transition-none",
                status === "speaking"
                  ? "bg-[color:var(--mint)]/18"
                  : status === "thinking"
                  ? "bg-amber-400/22"
                  : isHoldToTalkActive
                  ? "bg-[color:var(--orange)]/25"
                  : "bg-[color:var(--orange)]/12"
              )}
              style={{
                transform: "scale(calc(var(--voice-scale, 1) * 1.12))",
              }}
            />

            {/* Primary Interactive Orb (pointer capture prevents accidental slip-cutoffs) */}
            <button
              type="button"
              onPointerDown={(e) => {
                if (!noisyPlace) return;
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {}
                startHoldToTalk();
              }}
              onPointerUp={(e) => {
                if (!noisyPlace) return;
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {}
                stopHoldToTalk();
              }}
              onPointerCancel={(e) => {
                if (!noisyPlace) return;
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {}
                stopHoldToTalk();
              }}
              onClick={!noisyPlace ? toggleMute : undefined}
              className={cn(
                "relative z-10 flex size-32 cursor-pointer select-none touch-none items-center justify-center rounded-full border-2 border-[var(--study-panel-border)] shadow-[0_0_40px_rgba(255,76,0,0.22)] transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)] motion-reduce:transform-none",
                status === "speaking"
                  ? "bg-[color:var(--mint)] text-[#0f0e10]"
                  : status === "connecting" || status === "reconnecting"
                  ? "bg-[color:var(--cream)] text-[#0f0e10]"
                  : status === "thinking"
                  ? "bg-amber-300 text-[#0f0e10]"
                  : isMuted
                  ? "bg-[var(--study-surface-solid)] text-[var(--study-text-muted)] border-[var(--study-panel-border)]"
                  : isHoldToTalkActive
                  ? "bg-[color:var(--orange)] text-[#0f0e10] ring-4 ring-[color:var(--orange)]/40"
                  : "bg-[color:var(--orange)] text-[#0f0e10]"
              )}
              style={{
                transform: "scale(var(--voice-scale, 1))",
              }}
              aria-label={
                noisyPlace
                  ? "Hold to speak"
                  : isMuted
                  ? "Unmute microphone"
                  : "Mute microphone"
              }
            >
              {status === "connecting" || status === "reconnecting" || status === "thinking" ? (
                <RefreshCw className="size-9 animate-spin motion-reduce:animate-none" />
              ) : isMuted ? (
                <MicOff className="size-9" />
              ) : (
                <Mic className="size-9" />
              )}
            </button>
          </div>

          {/* Live 32-Bar Audio Waveform Ribbon */}
          <canvas
            ref={waveformCanvasRef}
            width={220}
            height={28}
            aria-hidden="true"
            className="mt-4 h-7 w-56 opacity-90"
          />

          {/* Helper hint for Noisy Place */}
          {noisyPlace && isConnected && (
            <p className="mt-2 text-[11px] font-semibold tracking-wide text-[var(--study-text-muted)]">
              {isHoldToTalkActive
                ? language === "ar"
                  ? "اترك الزر عند الانتهاء"
                  : "Release when done"
                : language === "ar"
                ? "اضغط مطولاً على الدائرة أو زر المسافة للتحدث"
                : "Hold orb or Spacebar to speak"}
            </p>
          )}

          {/* Live User Transcript Preview ("Hearing you…") */}
          {liveUserCaption && (
            <div
              dir={resolveTextDirection(liveUserCaption)}
              className="ascleon-bidi mt-3 max-w-[40ch] rounded-2xl border border-[color:var(--orange)]/45 bg-[color:var(--orange)]/10 px-3.5 py-1.5 text-xs font-medium text-[var(--study-text)] line-clamp-2"
            >
              <BiDiText text={liveUserCaption} />
            </div>
          )}

          {/* Single Live Mentor Caption Line */}
          {showCaptions && latestCaption && (
            <button
              type="button"
              onClick={() => setShowTranscriptSheet(true)}
              dir="auto"
              className="mt-3 max-w-[42ch] cursor-pointer rounded-2xl border border-[var(--study-pill-border)]/45 bg-[var(--study-surface)] px-4 py-2 text-center text-sm font-medium leading-relaxed text-[var(--study-text)] transition-colors hover:bg-[var(--study-glass-hover)] line-clamp-3"
              title="Tap to view full mentor transcript"
            >
              {latestCaption}
            </button>
          )}

          {/* One-Tap Live Coaching Chips */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
            {coachingChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={!isConnected}
                onClick={() => sendCoachingCue(chip.cue)}
                className="cursor-pointer rounded-full border border-[var(--study-pill-border)] bg-[var(--study-surface)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--study-text-soft)] transition-colors hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)] disabled:opacity-40"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
        )}

        {/* Always-Visible Quick Silent Ask / Interrupt Bar */}
        <form
          onSubmit={handleSendText}
          className="mx-4 mb-2 flex items-center gap-2 rounded-2xl border border-[var(--study-pill-border)]/70 bg-[var(--study-surface)] px-2.5 py-1.5 shadow-[var(--study-glass-shadow)]"
        >
          <input
            type="text"
            dir="auto"
            value={typedInput}
            onChange={(e) => setTypedInput(e.target.value)}
            placeholder={
              language === "ar"
                ? "اكتب سؤال أو توجيه سريع…"
                : "Ask or interrupt silently…"
            }
            className="ascleon-bidi flex-1 bg-transparent px-1.5 py-1 text-xs font-medium text-[var(--study-text)] placeholder:text-[var(--study-text-muted)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!typedInput.trim()}
            className="flex size-7 cursor-pointer items-center justify-center rounded-xl border border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10] disabled:opacity-40"
            aria-label="Send"
          >
            <Send className="size-3.5" />
          </button>
        </form>

        {/* Bottom 4-Button Dock */}
        <div className="flex items-center justify-center gap-4 px-4 pb-6 pt-2">
          {/* 1. Mute / Unmute */}
          <button
            type="button"
            onClick={toggleMute}
            className={cn(
              "flex size-12 cursor-pointer items-center justify-center rounded-full border-2 transition-all duration-150",
              isMuted
                ? "border-[var(--study-red-border)] bg-[var(--study-red-bg)] text-[var(--study-red-text)] hover:brightness-105"
                : "border-[var(--study-pill-border)] bg-[var(--study-surface)] text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
            )}
            title={isMuted ? "Unmute microphone" : "Mute microphone"}
            aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
          >
            {isMuted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
          </button>

          {/* 2. Reconnect / Recover Session if stalled */}
          <button
            type="button"
            onClick={() => reconnectSession()}
            className="flex size-12 cursor-pointer items-center justify-center rounded-full border-2 border-[var(--study-pill-border)] bg-[var(--study-surface)] text-[var(--study-text)] transition-all duration-150 hover:bg-[var(--study-glass-hover)]"
            title={language === "ar" ? "تحديث الاتصال واستكمال الصوت" : "Refresh voice connection"}
            aria-label="Refresh voice connection"
          >
            <RefreshCw className="size-5" />
          </button>

          {/* 3. Noisy Place (Hold-to-Talk) */}
          <button
            type="button"
            onClick={() => setNoisyPlace(!noisyPlace)}
            className={cn(
              "flex size-12 cursor-pointer items-center justify-center rounded-full border-2 transition-all duration-150",
              noisyPlace
                ? "border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10]"
                : "border-[var(--study-pill-border)] bg-[var(--study-surface)] text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
            )}
            title={
              noisyPlace
                ? "Noisy Place ON (Hold-to-talk) — tap for hands-free"
                : "Hands-free — tap to switch to Noisy Place (Hold-to-talk)"
            }
            aria-label="Toggle Noisy Place hold-to-talk"
            aria-pressed={noisyPlace}
          >
            <ShieldAlert className="size-5" />
          </button>

          {/* 3. Captions / Transcript Sheet */}
          <button
            type="button"
            onClick={() => setShowTranscriptSheet((s) => !s)}
            className={cn(
              "flex size-12 cursor-pointer items-center justify-center rounded-full border-2 transition-all duration-150",
              showTranscriptSheet
                ? "border-[var(--study-panel-border)] bg-[color:var(--mint)] text-[#0f0e10]"
                : "border-[var(--study-pill-border)] bg-[var(--study-surface)] text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
            )}
            title="View mentor transcript"
            aria-label="View mentor transcript"
          >
            <Captions className="size-5" />
          </button>

          {/* 4. End Session */}
          <button
            type="button"
            onClick={disconnect}
            className="flex size-12 cursor-pointer items-center justify-center rounded-full border-2 border-red-500 bg-red-600 text-white transition-all duration-150 hover:bg-red-500"
            title="End live session"
            aria-label="End live session"
          >
            <PhoneOff className="size-5" />
          </button>
        </div>

        {/* Slide-up Mentor Transcript Sheet */}
        {showTranscriptSheet && (
          <div className="absolute inset-x-0 bottom-0 top-14 z-20 flex flex-col rounded-t-2xl border-t-2 border-[var(--study-panel-border)] bg-[var(--study-surface-solid)] text-[var(--study-text)] shadow-[var(--study-shadow-lg)]">
            <div className="flex items-center justify-between border-b border-[var(--study-border)] px-4 py-3">
              <span className="text-xs font-black uppercase tracking-wider">
                Mentor Transcript
              </span>
              <button
                type="button"
                onClick={() => setShowTranscriptSheet(false)}
                className="cursor-pointer rounded-full p-1 hover:bg-[var(--study-glass-hover)]"
                aria-label="Close transcript"
              >
                <X className="size-4" />
              </button>
            </div>

            <div ref={transcriptScrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.length === 0 && !currentCaption && (
                <p className="py-8 text-center text-xs font-medium text-[var(--study-text-muted)]">
                  Mentor captions will appear here as the session progresses.
                </p>
              )}
              {messages.map((m) => (
                <div
                  key={m.id}
                  dir={resolveTextDirection(m.text)}
                  className={cn(
                    "ascleon-bidi rounded-xl border p-3 text-xs leading-relaxed text-[var(--study-text)] text-start",
                    m.role === "user"
                      ? "ml-6 border-[var(--study-active-border)]/60 bg-[var(--study-active-bg)]"
                      : "mr-4 border-[var(--study-border)] bg-[var(--study-surface-muted)]"
                  )}
                >
                  <div dir="ltr" className="mb-1 flex items-center justify-between text-[10px] font-bold text-[var(--study-text-muted)]">
                    <span>{m.role === "user" ? "YOU" : "ASCLEON TUTOR"}</span>
                    <div className="flex items-center gap-1.5">
                      {m.interrupted && (
                        <span className="rounded bg-[var(--study-amber-bg)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--study-amber-text)]">
                          Interrupted
                        </span>
                      )}
                      <span>{m.time}</span>
                    </div>
                  </div>
                  <BiDiText as="p" className="whitespace-pre-wrap" text={m.text} />
                </div>
              ))}
              {currentCaption && (
                <div
                  dir={resolveTextDirection(currentCaption)}
                  className="ascleon-bidi rounded-xl border border-[color:var(--orange)]/45 bg-[color:var(--orange)]/10 p-3 text-xs leading-relaxed text-[var(--study-text)] text-start"
                >
                  <BiDiText as="p" className="whitespace-pre-wrap" text={currentCaption} />
                </div>
              )}
            </div>

            <form
              onSubmit={handleSendText}
              className="flex items-center gap-2 border-t border-[var(--study-border)] bg-[var(--study-surface)] p-3"
            >
              <input
                type="text"
                dir="auto"
                value={typedInput}
                onChange={(e) => setTypedInput(e.target.value)}
                placeholder="Type a question silently…"
                className="ascleon-bidi flex-1 rounded-xl border border-[var(--study-pill-border)] bg-[var(--study-surface-solid)] px-3 py-2 text-xs font-medium text-[var(--study-text)] placeholder:text-[var(--study-text-muted)] focus:border-[color:var(--orange)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!typedInput.trim()}
                className="flex size-9 cursor-pointer items-center justify-center rounded-xl border border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10] disabled:opacity-40"
                aria-label="Send"
              >
                <Send className="size-4" />
              </button>
            </form>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 2. IDLE / POST-CALL VIEW
  // =========================================================================
  return (
    <div className="relative flex h-full flex-col bg-transparent text-[var(--study-text)]">
      {/* Clean Header */}
      <div className="flex items-center justify-between border-b border-[var(--study-border)] bg-[var(--study-surface)]/75 backdrop-blur-md px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-black uppercase tracking-wider text-[var(--study-text)]">
            Ascleon Voice
          </span>
          <span className="rounded-full border border-[var(--study-pill-border)] bg-[var(--study-surface-muted)] px-2 py-0.5 text-[10px] font-semibold text-[var(--study-text-muted)]">
            Page {currentPageNumber}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={resetSession}
              className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-pill-border)] bg-[var(--study-surface)] px-2.5 py-1 text-[11px] font-bold text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
              title="Clear history and start a new session"
            >
              <RotateCcw className="size-3" />
              <span>New</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSettings((s) => !s)}
            className={cn(
              "flex size-8 cursor-pointer items-center justify-center rounded-full border-[1.5px] transition-colors",
              showSettings
                ? "border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10]"
                : "border-[var(--study-pill-border)] bg-[var(--study-surface)] text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
            )}
            title="Voice settings"
            aria-label="Voice settings"
          >
            <Settings2 className="size-4" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="flex size-8 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface)] text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
              aria-label="Close"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>

      {renderSettingsPanel()}

      {/* Error Notice */}
      {errorMessage && (
        <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-xl border border-[var(--study-red-border)] bg-[var(--study-red-bg)] px-3 py-2 text-xs text-[var(--study-red-text)]">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span className="font-medium">{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={connect}
            className="flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-red-500 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-400"
          >
            <RefreshCw className="size-3" />
            Retry
          </button>
        </div>
      )}

      {/* Main Content: Empty Hero vs Post-Call Review */}
      {messages.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <button
            type="button"
            onPointerEnter={prefetchToken}
            onFocus={prefetchToken}
            onClick={connect}
            className="flex size-28 cursor-pointer items-center justify-center rounded-full border-2 border-[var(--study-panel-border)] bg-[color:var(--orange)] text-[#0f0e10] shadow-[0_0_40px_rgba(255,76,0,0.22)] transition-transform duration-150 hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--orange)]"
            aria-label="Start live voice session"
          >
            <Mic className="size-10" />
          </button>

          <h3 className="mt-5 text-sm font-bold text-[var(--study-text)]">
            {language === "ar"
              ? "ابدأ جلسة صوتية حية"
              : "Tap to start a live voice session"}
          </h3>
          <p className="mt-1.5 max-w-[36ch] text-xs leading-relaxed text-[var(--study-text-muted)]">
            {language === "ar"
              ? "مدرسك الذكي شايف الكتاب كله والمراجع الأعلى — اسأل عن أي موضوع أو رسمة."
              : "Your AI Tutor sees the entire book & higher-authority references — ask about any topic or figure."}
          </p>

          {/* Teaching Mode Selector */}
          <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-1 rounded-full border border-[var(--study-pill-border)] bg-[var(--study-surface)] p-1 shadow-[var(--study-glass-shadow)]">
            {VOICE_TEACHING_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setTeachingMode(m.id)}
                className={cn(
                  "cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition-colors",
                  teachingMode === m.id
                    ? "bg-[color:var(--orange)] text-[#0f0e10]"
                    : "text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
                )}
                title={language === "ar" ? m.shortAr : m.shortEn}
              >
                {language === "ar" ? m.labelAr : m.labelEn}
              </button>
            ))}
          </div>

          {/* Starter Chips */}
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {[
              language === "ar"
                ? "اشرح لي الموضوع ده بالكامل"
                : language === "mixed"
                ? "اشرح لي الموضوع ده بالكامل وببساطة"
                : "Explain this whole topic deeply",
              language === "ar"
                ? "اشرح لي الصفحة دي ببساطة"
                : language === "mixed"
                ? "اشرح لي الـ mechanism هنا"
                : "Explain this page clearly",
              language === "ar"
                ? "امتحني شفوي في النقطة دي"
                : language === "mixed"
                ? "Quiz me شفوي على النقطة دي"
                : "Run an oral viva on this",
            ].map((chip) => (
              <button
                key={chip}
                type="button"
                dir={resolveTextDirection(chip)}
                onClick={() => handleStarterChip(chip)}
                className="ascleon-bidi cursor-pointer rounded-full border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface)] px-3 py-1.5 text-xs font-medium text-[var(--study-text)] shadow-[var(--study-glass-shadow)] transition-colors hover:border-[color:var(--orange)] hover:bg-[var(--study-glass-hover)]"
              >
                <BiDiText text={chip} />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div ref={transcriptScrollRef} className="study-scrollbar flex-1 space-y-3 overflow-y-auto p-4">
            {messages.length === 0 ? (
              <p className="py-8 text-center text-xs font-medium text-[var(--study-text-muted)]">
                No captions captured in this session yet.
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  dir={resolveTextDirection(m.text)}
                  className={cn(
                    "ascleon-bidi rounded-xl border p-3 text-xs leading-relaxed text-[var(--study-text)] text-start",
                    m.role === "user"
                      ? "ml-6 border-[var(--study-active-border)]/60 bg-[var(--study-active-bg)]"
                      : "mr-4 border-[var(--study-pill-border)]/50 bg-[var(--study-surface)]"
                  )}
                >
                  <div dir="ltr" className="mb-1 flex items-center justify-between text-[10px] font-bold text-[var(--study-text-muted)]">
                    <span>{m.role === "user" ? "YOU" : "ASCLEON TUTOR"}</span>
                    <span>{m.time}</span>
                  </div>
                  <BiDiText as="p" className="whitespace-pre-wrap" text={m.text} />
                </div>
              ))
            )}
          </div>

          {/* Resume & Continue Actions */}
          <div className="flex items-center gap-2 border-t border-[var(--study-border)] bg-[var(--study-surface)]/80 backdrop-blur-md p-3">
            <button
              type="button"
              onClick={connect}
              className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-[var(--study-panel-border)] bg-[color:var(--orange)] py-2.5 text-xs font-black text-[#0f0e10] transition-opacity hover:opacity-95"
            >
              <Mic className="size-4" />
              <span>{language === "ar" ? "استكمال الجلسة" : "Resume Voice"}</span>
            </button>

            {onContinueInChat && (
              <button
                type="button"
                onClick={() => {
                  const summary = messages
                    .map((m) => `${m.role === "user" ? "Student" : "Mentor"}: ${m.text}`)
                    .join("\n\n");
                  onContinueInChat(summary);
                }}
                className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[var(--study-pill-border)] bg-[var(--study-surface)] px-3.5 py-2.5 text-xs font-bold text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
              >
                <MessageSquare className="size-4" />
                <span>{language === "ar" ? "متابعة في الشات" : "AI Chat"}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
