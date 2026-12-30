import type { LessonPlaybackStatus } from "@/hooks/useLessonAudioEngine";
import { composeProfessorBoard, type ComposedProfessorBoard } from "./compose";
import {
  planProfessorPdfSync,
  resolveCueEvidenceAnchors,
  type PdfNavigationIntent,
  type ResolvedEvidenceResult,
  type ScopedEvidencePage,
} from "./evidence";
import type { DetourSnapshot } from "./turns";
import type {
  LectureOutlineItem,
  LectureScope,
  LectureSectionSpec,
  SocraticCheckInSpec,
  TeachingCue,
  ThoughtWidgetSpec,
  TimingConfidence,
} from "@/types/lecturer";

export type ProfessorStageMode =
  | "orient"
  | "teaching"
  | "comparing"
  | "checking"
  | "listening_aside"
  | "buffering"
  | "degraded"
  | "completed_recap";

export interface ProfessorCameraIntent {
  authority: "professor" | "user";
  action: "hold" | "focus_target" | "frame_comparison" | "overview_opt_in";
  targetId: string | null;
}

export interface SectionQuizResolution {
  status: "idle" | "correct" | "incorrect" | "skipped";
  selectedIndex: number | null;
  attemptCount: number;
  recordedAttempt: boolean;
}

export interface ProfessorProjectionInput {
  sessionId: string | null;
  playbackGeneration: number;
  outline: LectureOutlineItem[];
  sections: Array<LectureSectionSpec | undefined>;
  activeSectionIndex: number;
  sectionElapsedMs: number;
  sectionDurationMs: number;
  playbackStatus: LessonPlaybackStatus;
  timingConfidence: TimingConfidence;
  isPlaying: boolean;
  isLiveActive: boolean;
  isOverview: boolean;
  isFreeRoam: boolean;
  activeCheckInCueKey: string | null;
  handledCheckInKeys: ReadonlySet<string>;
  detourSnapshot: DetourSnapshot | null;
  sectionQuizResolution?: SectionQuizResolution | null;
  scopedPages: ScopedEvidencePage[];
  scope: LectureScope | null;
  syncPdfPages: boolean;
  currentPdfPage: number;
  lastAutoSyncedPdfPage: number | null;
  pdfOwnedByUser: boolean;
}

export interface ProfessorStageProjection {
  identity: {
    sessionId: string | null;
    playbackGeneration: number;
    sectionIndex: number;
    cueIndex: number;
    cueId: string | null;
  };
  mode: ProfessorStageMode;
  boardVisible: boolean;
  composedBoard: ComposedProfessorBoard;
  openingQuestion: string;
  priorDistinction: { sectionIndex: number; title: string; summary: string } | null;
  confirmedCue: TeachingCue | null;
  timingConfidence: TimingConfidence;
  precisionGesturesAllowed: boolean;
  revealedOpIndices: number[];
  activeOpIndex: number | null;
  revealedMarkIds: string[];
  activeMarkId: string | null;
  evidenceResults: ResolvedEvidenceResult[];
  pdfIntent: PdfNavigationIntent;
  thoughtAnnotation: ThoughtWidgetSpec | null;
  pendingCheckIn: { cueKey: string; spec: SocraticCheckInSpec } | null;
  quizActionable: boolean;
  hideFutureAnswers: boolean;
  cameraIntent: ProfessorCameraIntent;
  statusNotice: { tone: "info" | "warning"; message: string } | null;
  legacyFallback: boolean;
}

const TOKEN_SPLIT_RE = /[\p{L}\p{N}]+/gu;

function tokenJaccard(a: string, b: string): number {
  const tokA = new Set((a.toLowerCase().match(TOKEN_SPLIT_RE) || []).filter((t) => t.length >= 3));
  const tokB = new Set((b.toLowerCase().match(TOKEN_SPLIT_RE) || []).filter((t) => t.length >= 3));
  if (tokA.size === 0 || tokB.size === 0) return 0;
  let inter = 0;
  for (const t of tokA) {
    if (tokB.has(t)) inter++;
  }
  const union = tokA.size + tokB.size - inter;
  return union > 0 ? inter / union : 0;
}

function buildOpeningQuestion(
  section: LectureSectionSpec | undefined,
  outlineItem: LectureOutlineItem | undefined
): string {
  const title = (section?.title || outlineItem?.title || "Core Concept").trim();
  const cleanTitle = title.replace(/^(?:beat|slide|section)\s+\d+\s*[:.\-–—]\s*/i, "").trim();
  if (/[?؟]$/.test(cleanTitle)) return cleanTitle;
  return `Focus: ${cleanTitle}`;
}

function thoughtLeaksCheckInAnswer(
  thought: ThoughtWidgetSpec,
  checkIn: SocraticCheckInSpec | null | undefined
): boolean {
  if (!checkIn || typeof checkIn.correctIndex !== "number" || !checkIn.options) return false;
  const correctOpt = (checkIn.options[checkIn.correctIndex] || "").trim();
  if (correctOpt.length < 3) return false;
  const insightNorm = `${thought.label} ${thought.insight}`.toLowerCase();
  return insightNorm.includes(correctOpt.toLowerCase());
}

const LEGACY_OP_ID_RE = /^sec-\d+-op-(\d+)$/;

function resolveToComposedMarkIds(
  rawIds: string[] | undefined,
  composed: ComposedProfessorBoard
): string[] {
  if (!Array.isArray(rawIds) || rawIds.length === 0) return [];
  const validMarkIdSet = new Set(composed.marks.map((m) => m.id));
  const resolved: string[] = [];
  const seen = new Set<string>();
  const push = (id: string) => {
    if (!seen.has(id)) {
      seen.add(id);
      resolved.push(id);
    }
  };
  for (const id of rawIds) {
    if (validMarkIdSet.has(id)) {
      push(id);
      continue;
    }
    const opMatch = LEGACY_OP_ID_RE.exec(id);
    if (opMatch) {
      const mapped = composed.markIdsByOpIndex[Number(opMatch[1])] || [];
      for (const mId of mapped) push(mId);
    }
  }
  return resolved;
}

export function projectProfessorStageState(
  input: ProfessorProjectionInput
): ProfessorStageProjection {
  const {
    sessionId,
    playbackGeneration,
    outline,
    sections,
    activeSectionIndex,
    sectionElapsedMs,
    sectionDurationMs,
    playbackStatus,
    timingConfidence,
    isPlaying,
    isLiveActive,
    isOverview,
    isFreeRoam,
    activeCheckInCueKey,
    handledCheckInKeys,
    detourSnapshot,
    sectionQuizResolution = null,
    scopedPages,
    scope,
    syncPdfPages,
    currentPdfPage,
    lastAutoSyncedPdfPage,
    pdfOwnedByUser,
  } = input;

  const safeIdx = Math.max(0, activeSectionIndex);
  const outlineItem = outline[safeIdx];
  const section = sections[safeIdx];
  const safeDuration = Math.max(1000, sectionDurationMs || section?.audioDurationMs || 10_000);
  const safeElapsed = Math.max(0, Math.min(safeDuration, sectionElapsedMs || 0));
  const cues = section?.teachingCues || [];

  // 1. Resolve active confirmed cue strictly from playback elapsed time
  let cueIndex = 0;
  let confirmedCue: TeachingCue | null = null;
  if (cues.length > 0) {
    for (let i = 0; i < cues.length; i++) {
      if (safeElapsed >= cues[i].startMs) {
        cueIndex = i;
      } else {
        break;
      }
    }
    confirmedCue = cues[cueIndex];
  }

  // 2. Exact reveal membership (ZERO prefix leakage on sparse revealOpIndices)
  const opsCount = section?.boardOps?.length || 0;
  const hasExplicitRevealIndices = cues.some(
    (c) => Array.isArray(c.revealOpIndices) && c.revealOpIndices.length > 0
  );

  let revealedOpIndices: number[] = [];
  let activeOpIndex: number | null = null;
  let legacyFallback = false;

  if (hasExplicitRevealIndices) {
    const allowed = new Set<number>();
    for (let i = 0; i <= cueIndex; i++) {
      const indices = cues[i]?.revealOpIndices;
      if (!Array.isArray(indices)) continue;
      for (const opIdx of indices) {
        if (Number.isInteger(opIdx) && opIdx >= 0 && (opsCount === 0 || opIdx < opsCount)) {
          allowed.add(opIdx);
        }
      }
    }
    if (allowed.size === 0 && opsCount > 0) {
      // Never render a blank instructional frame 0: show opening title/anchor op only
      allowed.add(0);
    }
    revealedOpIndices = Array.from(allowed).sort((a, b) => a - b);

    const activeCueOps = confirmedCue?.revealOpIndices?.filter(
      (idx) => Number.isInteger(idx) && idx >= 0 && (opsCount === 0 || idx < opsCount)
    );
    activeOpIndex =
      activeCueOps && activeCueOps.length > 0
        ? activeCueOps[activeCueOps.length - 1]
        : revealedOpIndices.length > 0
          ? revealedOpIndices[revealedOpIndices.length - 1]
          : null;
  } else {
    legacyFallback = true;
    if (opsCount > 0) {
      const frac = safeElapsed / safeDuration;
      const count = Math.max(1, Math.min(opsCount, Math.ceil(Math.max(0.01, frac) * opsCount)));
      revealedOpIndices = Array.from({ length: count }, (_, idx) => idx);
      activeOpIndex = revealedOpIndices[revealedOpIndices.length - 1];
    }
  }

  // 3. Board ALWAYS stays visible once a section or outline exists
  const boardVisible = Boolean(section || outlineItem || outline.length > 0);

  // 4. Retained prior distinction across beats
  const priorSec = safeIdx > 0 ? sections[safeIdx - 1] : undefined;
  const priorDistinction = priorSec
    ? {
        sectionIndex: safeIdx - 1,
        title: priorSec.title,
        summary: priorSec.explanationCard?.summary || "",
      }
    : null;

  // 5. Evidence resolution & PDF sync intent
  const evidenceResults = resolveCueEvidenceAnchors(
    confirmedCue,
    section,
    scopedPages,
    scope ?? { startPage: 1, endPage: 100_000 }
  );
  const pdfIntent = planProfessorPdfSync({
    resolvedEvidence: evidenceResults,
    fallbackSectionAnchor: section?.pageAnchor ?? outlineItem?.pageAnchor,
    scope,
    syncPdfPages,
    currentPdfPage,
    lastAutoSyncedPage: lastAutoSyncedPdfPage,
    pdfOwnedByUser,
  });

  // 6. Precision honesty from validated timing confidence
  const precisionGesturesAllowed =
    timingConfidence === "measured" || timingConfidence === "aligned";

  // 7. Check-in & quiz gating (never reveal answers early)
  let pendingCheckIn: { cueKey: string; spec: SocraticCheckInSpec } | null = null;
  if (
    activeCheckInCueKey !== null &&
    !handledCheckInKeys.has(activeCheckInCueKey)
  ) {
    const exactCue = cues.find((c) => `${safeIdx}:${c.id}` === activeCheckInCueKey);
    const checkInSpec = exactCue?.socraticCheckIn ?? confirmedCue?.socraticCheckIn;
    if (checkInSpec) {
      pendingCheckIn = { cueKey: activeCheckInCueKey, spec: checkInSpec };
    }
  } else if (
    playbackStatus !== "completed" &&
    detourSnapshot?.pendingQuestionCueKey &&
    detourSnapshot.sectionIndex === safeIdx &&
    !handledCheckInKeys.has(detourSnapshot.pendingQuestionCueKey)
  ) {
    const matchingCue = cues.find(
      (c) => `${safeIdx}:${c.id}` === detourSnapshot.pendingQuestionCueKey
    );
    if (matchingCue?.socraticCheckIn) {
      pendingCheckIn = {
        cueKey: detourSnapshot.pendingQuestionCueKey,
        spec: matchingCue.socraticCheckIn,
      };
    }
  }

  const hasSectionQuiz = Boolean(section?.quizSpec);
  const quizStatus = sectionQuizResolution?.status ?? "idle";
  const isSectionQuizResolved =
    quizStatus === "correct" || quizStatus === "incorrect" || quizStatus === "skipped";
  const reachedQuizWindow =
    safeElapsed > 0 &&
    (playbackStatus === "completed" ||
      Boolean(confirmedCue?.focusTarget?.startsWith("quiz-")) ||
      safeElapsed >= safeDuration * 0.85);
  const quizActionable = hasSectionQuiz && (isSectionQuizResolved || reachedQuizWindow);
  const hideFutureAnswers = hasSectionQuiz
    ? !isSectionQuizResolved
    : Boolean(pendingCheckIn) || !reachedQuizWindow;

  // 8. Compose authoritative board and resolve mark IDs strictly from rendered marks
  const composedBoard = composeProfessorBoard({
    section,
    outlineItem,
    revealedOpIndices,
    activeOpIndex,
    priorDistinction,
    hideFutureAnswers,
  });
  const visibleMarkSet = new Set(composedBoard.visibleMarkIds);
  const explicitMarkCandidates: string[] = [];
  const hasExplicitMarkIds = cues.some(
    (c) => Array.isArray(c.revealMarkIds) && c.revealMarkIds.length > 0
  );
  if (hasExplicitMarkIds) {
    for (let i = 0; i <= cueIndex; i++) {
      for (const id of resolveToComposedMarkIds(cues[i]?.revealMarkIds, composedBoard)) {
        if (visibleMarkSet.has(id) && !explicitMarkCandidates.includes(id)) {
          explicitMarkCandidates.push(id);
        }
      }
    }
  }
  const revealedMarkIds =
    explicitMarkCandidates.length > 0
      ? explicitMarkCandidates
      : [...composedBoard.visibleMarkIds];

  const confirmedCueMarkIds = resolveToComposedMarkIds(
    confirmedCue?.revealMarkIds,
    composedBoard
  ).filter((id) => visibleMarkSet.has(id));
  const activeMarkId =
    confirmedCueMarkIds.length > 0
      ? confirmedCueMarkIds[confirmedCueMarkIds.length - 1]
      : composedBoard.activeMarkId;

  // 9. Thought annotation anti-duplication & anti-spoiler guard
  let thoughtAnnotation: ThoughtWidgetSpec | null = null;
  const candidateThought = confirmedCue?.thoughtBubble ?? null;
  if (candidateThought) {
    const isDuplicate =
      Boolean(confirmedCue?.spokenText) &&
      tokenJaccard(candidateThought.insight, confirmedCue!.spokenText) >= 0.75;
    const leaksAnswer =
      hideFutureAnswers &&
      thoughtLeaksCheckInAnswer(candidateThought, pendingCheckIn?.spec ?? confirmedCue?.socraticCheckIn);
    if (!isDuplicate && !leaksAnswer) {
      thoughtAnnotation = candidateThought;
    }
  }

  // 10. Single camera authority (pause & manual roam never auto-fit or force jump)
  let cameraIntent: ProfessorCameraIntent;
  if (isFreeRoam) {
    cameraIntent = { authority: "user", action: "hold", targetId: null };
  } else if (isOverview) {
    cameraIntent = { authority: "user", action: "overview_opt_in", targetId: null };
  } else if (!isPlaying && !isLiveActive && playbackStatus !== "completed") {
    cameraIntent = { authority: "professor", action: "hold", targetId: activeMarkId };
  } else if (revealedOpIndices.length >= 2) {
    cameraIntent = {
      authority: "professor",
      action: "frame_comparison",
      targetId: activeMarkId || `board-${safeIdx}`,
    };
  } else {
    cameraIntent = {
      authority: "professor",
      action: "focus_target",
      targetId: activeMarkId || confirmedCue?.focusTarget || `board-${safeIdx}`,
    };
  }

  // 11. Stage mode & unobtrusive status notice
  let mode: ProfessorStageMode;
  let statusNotice: { tone: "info" | "warning"; message: string } | null = null;

  if (isLiveActive) {
    mode = "listening_aside";
  } else if (playbackStatus === "completed") {
    mode = "completed_recap";
  } else if (pendingCheckIn) {
    mode = "checking";
  } else if (!section || playbackStatus === "buffering") {
    mode = "buffering";
    statusNotice = {
      tone: "info",
      message: "Preparing the next explanation — current context remains visible.",
    };
  } else if (playbackStatus === "error" || timingConfidence === "degraded") {
    mode = "degraded";
    statusNotice = {
      tone: "warning",
      message:
        playbackStatus === "error"
          ? "Audio paused for this beat — reading view remains available."
          : "Timing sync degraded — showing full beat context without precision gestures.",
    };
  } else if (safeElapsed === 0 && !isPlaying) {
    mode = "orient";
  } else if (revealedOpIndices.length >= 2) {
    mode = "comparing";
  } else {
    mode = "teaching";
  }

  return {
    identity: {
      sessionId,
      playbackGeneration,
      sectionIndex: safeIdx,
      cueIndex,
      cueId: confirmedCue?.id ?? null,
    },
    mode,
    boardVisible,
    composedBoard,
    openingQuestion: buildOpeningQuestion(section, outlineItem),
    priorDistinction,
    confirmedCue,
    timingConfidence,
    precisionGesturesAllowed,
    revealedOpIndices,
    activeOpIndex,
    revealedMarkIds,
    activeMarkId,
    evidenceResults,
    pdfIntent,
    thoughtAnnotation,
    pendingCheckIn,
    quizActionable,
    hideFutureAnswers,
    cameraIntent,
    statusNotice,
    legacyFallback,
  };
}
