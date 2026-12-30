import type { LiveVoiceStatus } from "@/hooks/useLiveVoice";
import type { ProfessorStageMode } from "./project";
import type { TeachingCue, TimingConfidence } from "@/types/lecturer";

export type ProfessorIntentKind =
  | "orient"
  | "point_mark"
  | "trace_path"
  | "compare_two"
  | "consult_book"
  | "ask_student"
  | "listen_student"
  | "recap";

export type BookPoseKind = "held_rest" | "open_consult" | "turn_page";
export type StickPoseKind = "none" | "rest_ready" | "point_target" | "trace_curve" | "tuck_for_question";
export type HandGestureKind =
  | "rest"
  | "present"
  | "emphasize"
  | "compare"
  | "welcome"
  | "think"
  | "consult";
export type GazeTargetKind = "student" | "board_target" | "book" | "thinking_up";

export interface ProfessorPerformanceState {
  intent: ProfessorIntentKind;
  bookPose: BookPoseKind;
  stickPose: StickPoseKind;
  handGesture: HandGestureKind;
  gazeTarget: GazeTargetKind;
  pageFlipToken: number;
  pageFlipCount: number;
  stickVisible: boolean;
  headBiasX: number;
  headBiasY: number;
  headBiasZ: number;
  precisionAllowed: boolean;
}

export function resolveProfessorPerformance(params: {
  stageMode: ProfessorStageMode;
  cue: TeachingCue | null;
  activeMarkId: string | null;
  sourcePage: number | null;
  prevSourcePage: number | null;
  prevFlipCount: number;
  timingConfidence: TimingConfidence;
  isPaused: boolean;
  isLiveActive: boolean;
  liveVoiceStatus?: LiveVoiceStatus;
}): ProfessorPerformanceState {
  const {
    stageMode,
    cue,
    activeMarkId,
    sourcePage,
    prevSourcePage,
    prevFlipCount,
    timingConfidence,
    isPaused,
    isLiveActive,
    liveVoiceStatus,
  } = params;

  const precisionAllowed =
    timingConfidence === "measured" || timingConfidence === "aligned";

  const pageChanged =
    sourcePage !== null && prevSourcePage !== null && sourcePage !== prevSourcePage;
  const pageFlipCount = pageChanged ? prevFlipCount + 1 : prevFlipCount;
  const pageFlipToken = pageChanged ? pageFlipCount : prevFlipCount;

  if (isLiveActive) {
    const isListening = liveVoiceStatus !== "speaking";
    return {
      intent: isListening ? "listen_student" : "orient",
      bookPose: "held_rest",
      stickPose: "none",
      handGesture: isListening ? "rest" : "present",
      gazeTarget: "student",
      pageFlipToken,
      pageFlipCount,
      stickVisible: false,
      headBiasX: isListening ? 0.04 : 0,
      headBiasY: 0,
      headBiasZ: isListening ? 0.06 : 0,
      precisionAllowed,
    };
  }

  if (stageMode === "checking") {
    return {
      intent: "ask_student",
      bookPose: "held_rest",
      stickPose: "none",
      handGesture: "welcome",
      gazeTarget: "student",
      pageFlipToken,
      pageFlipCount,
      stickVisible: false,
      headBiasX: 0.02,
      headBiasY: 0,
      headBiasZ: 0.08,
      precisionAllowed,
    };
  }

  if (stageMode === "completed_recap") {
    return {
      intent: "recap",
      bookPose: "open_consult",
      stickPose: "none",
      handGesture: "present",
      gazeTarget: "student",
      pageFlipToken,
      pageFlipCount,
      stickVisible: false,
      headBiasX: 0,
      headBiasY: 0,
      headBiasZ: 0,
      precisionAllowed,
    };
  }

  if (pageChanged) {
    return {
      intent: "consult_book",
      bookPose: "turn_page",
      stickPose: "none",
      handGesture: "consult",
      gazeTarget: "book",
      pageFlipToken,
      pageFlipCount,
      stickVisible: false,
      headBiasX: 0.16,
      headBiasY: 0.22,
      headBiasZ: -0.04,
      precisionAllowed,
    };
  }

  if (cue?.pdfQuote && !activeMarkId) {
    return {
      intent: "consult_book",
      bookPose: "open_consult",
      stickPose: "none",
      handGesture: "consult",
      gazeTarget: "book",
      pageFlipToken,
      pageFlipCount,
      stickVisible: false,
      headBiasX: 0.14,
      headBiasY: 0.2,
      headBiasZ: -0.03,
      precisionAllowed,
    };
  }

  if (stageMode === "comparing") {
    return {
      intent: "compare_two",
      bookPose: "held_rest",
      stickPose: "none",
      handGesture: isPaused ? "rest" : "compare",
      gazeTarget: activeMarkId ? "board_target" : "student",
      pageFlipToken,
      pageFlipCount,
      stickVisible: false,
      headBiasX: -0.02,
      headBiasY: -0.18,
      headBiasZ: 0,
      precisionAllowed,
    };
  }

  if (cue?.gesture === "thinking_bubble") {
    return {
      intent: "orient",
      bookPose: "held_rest",
      stickPose: "none",
      handGesture: "think",
      gazeTarget: "thinking_up",
      pageFlipToken,
      pageFlipCount,
      stickVisible: false,
      headBiasX: -0.1,
      headBiasY: -0.08,
      headBiasZ: 0.04,
      precisionAllowed,
    };
  }

  if (!isPaused && precisionAllowed && activeMarkId) {
    const isTrace = cue?.gesture === "climb_exhibit";
    return {
      intent: isTrace ? "trace_path" : "point_mark",
      bookPose: "held_rest",
      stickPose: "none",
      handGesture: isTrace ? "emphasize" : "present",
      gazeTarget: "board_target",
      pageFlipToken,
      pageFlipCount,
      stickVisible: false,
      headBiasX: -0.03,
      headBiasY: -0.16,
      headBiasZ: 0,
      precisionAllowed,
    };
  }

  return {
    intent: "orient",
    bookPose: "held_rest",
    stickPose: "none",
    handGesture: isPaused ? "rest" : "present",
    gazeTarget: "student",
    pageFlipToken,
    pageFlipCount,
    stickVisible: false,
    headBiasX: 0,
    headBiasY: -0.06,
    headBiasZ: 0,
    precisionAllowed,
  };
}

export interface MouthDriveResult {
  mouthOpen: number;
  funnelAmount: number;
  smileBias: number;
}

export function computeProfessorMouthDrive(params: {
  prevOpen: number;
  dtSec: number;
  levels: {
    outputRms: number;
    mouthOpen?: number;
    f1Low?: number;
    f2Mid?: number;
    sibilantHigh?: number;
  };
  professorIsSpeaking: boolean;
  studentIsSpeaking: boolean;
  isPaused: boolean;
  isMuted: boolean;
  isInterrupted: boolean;
}): MouthDriveResult {
  const {
    prevOpen,
    dtSec,
    levels,
    professorIsSpeaking,
    studentIsSpeaking,
    isPaused,
    isMuted,
    isInterrupted,
  } = params;

  const safeDt = Math.max(0.001, Math.min(0.1, dtSec));
  const shouldSpeak =
    professorIsSpeaking && !studentIsSpeaking && !isPaused && !isMuted && !isInterrupted;

  const f1Low = shouldSpeak ? (levels.f1Low ?? levels.mouthOpen ?? levels.outputRms * 1.4) : 0;
  const f2Mid = shouldSpeak ? (levels.f2Mid ?? levels.outputRms * 1.2) : 0;
  const sibilantHigh = shouldSpeak ? (levels.sibilantHigh ?? 0) : 0;

  const targetOpen = shouldSpeak
    ? Math.max(0, Math.min(1, (levels.mouthOpen ?? f1Low) - sibilantHigh * 0.28))
    : 0;

  // Fast attack (45ms) and snappy close (35ms)
  const tau = targetOpen > prevOpen ? 0.045 : 0.035;
  const alpha = 1 - Math.exp(-safeDt / tau);
  const mouthOpen = prevOpen + (targetOpen - prevOpen) * alpha;
  const clampedOpen = mouthOpen < 0.005 && targetOpen === 0 ? 0 : Math.max(0, Math.min(1, mouthOpen));

  const roundness = Math.max(0, Math.min(1, f1Low - f2Mid * 0.45));
  const funnelAmount = shouldSpeak ? clampedOpen * 0.42 * roundness : 0;
  const smileBias = shouldSpeak
    ? Math.max(0.12, Math.min(0.45, 0.16 + f2Mid * 0.22))
    : 0.12;

  return {
    mouthOpen: clampedOpen,
    funnelAmount,
    smileBias,
  };
}
