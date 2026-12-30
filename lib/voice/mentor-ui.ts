export type VoiceTeachingMode = "tutor" | "lecture" | "viva";

export type VoiceAnswerDepth = "quick" | "normal" | "deep";

export type VoiceResponseMode = "spoken" | "silent";

export type VoiceTransportPreference = "auto" | "livekit" | "direct";

export type VoiceActiveTransport = "livekit" | "direct";

export interface VoiceTeachingModeMeta {
  id: VoiceTeachingMode;
  labelEn: string;
  labelAr: string;
  shortEn: string;
  shortAr: string;
}

export interface VoiceAnswerDepthMeta {
  id: VoiceAnswerDepth;
  labelEn: string;
  labelAr: string;
  shortEn: string;
  shortAr: string;
}

export const VOICE_TEACHING_MODES: VoiceTeachingModeMeta[] = [
  {
    id: "tutor",
    labelEn: "Interactive Tutor",
    labelAr: "مدرس تفاعلي",
    shortEn: "Teaches step-by-step & checks understanding",
    shortAr: "يشرح خطوة بخطوة ويتفاعل معاك",
  },
  {
    id: "lecture",
    labelEn: "Lecture Mode",
    labelAr: "شرح محاضرة",
    shortEn: "Deep cohesive lecture from start to finish",
    shortAr: "شرح متكامل وعميق للموضوع بدون مقاطعة",
  },
  {
    id: "viva",
    labelEn: "Oral Viva",
    labelAr: "اختبار شفوي",
    shortEn: "Examiner mode with targeted clinical Q&A",
    shortAr: "وضع ممتحن شفوي بأسئلة مركزة وتقييم",
  },
];

export const VOICE_ANSWER_DEPTHS: VoiceAnswerDepthMeta[] = [
  {
    id: "quick",
    labelEn: "Quick",
    labelAr: "مختصر",
    shortEn: "1-2 crisp sentences for fast back-and-forth",
    shortAr: "جملة أو جملتين سراع ومباشرين",
  },
  {
    id: "normal",
    labelEn: "Normal",
    labelAr: "متوازن",
    shortEn: "Natural 2-3 sentence mentor turn with check-in",
    shortAr: "شرح طبيعي في ٢-٣ جمل مع متابعة",
  },
  {
    id: "deep",
    labelEn: "Deep",
    labelAr: "عميق",
    shortEn: "Full intuition, mechanism, and exam pearls",
    shortAr: "شرح كامل بالميكانيزم وأسرار الامتحان",
  },
];

export interface CompactTopicEntry {
  title: string;
  startPage: number;
  endPage: number;
}

export interface VoiceStudyScopeInput {
  type?: "page" | "range" | "topic";
  startPage?: number;
  endPage?: number;
  topicTitle?: string;
}

export const VOICE_VAD_CONFIG = {
  prefixPaddingMs: 200,
  silenceDurationMs: 600,
} as const;

export const VOICE_COMPRESSION_CONFIG = {
  triggerTokens: "24000",
  slidingWindow: {
    targetTokens: "14000",
  },
} as const;

export const VOICE_TIMING_CONFIG = {
  pttReleaseTailMs: 250,
  turnWatchdogMs: 8_000,
  toolClientTimeoutMs: 8_000,
  liveKitAutoTimeoutMs: 4_000,
  liveKitBackoffMs: 60_000,
} as const;

export interface LiveSketchStep {
  title: string;
  detail?: string;
  tone?: "normal" | "pathology" | "pearl";
}

export interface LiveSketchPayload {
  id: string;
  title: string;
  subtitle?: string;
  layout?: "chain" | "compare" | "formula";
  steps: LiveSketchStep[];
  formula?: string;
  sourcePage?: number;
  createdAt: number;
}

export interface ClinicalChallengePayload {
  id: string;
  title: string;
  vignette: string;
  clues?: string[];
  question: string;
  hint?: string;
  answer?: string;
  sourcePage?: number;
  createdAt: number;
}
