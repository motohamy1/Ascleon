import type { StudyLanguage } from "@/lib/language";
import type {
  CueAnchorMap,
  LectureScope,
  TeachingCue,
  TimingConfidence,
} from "@/types/lecturer";

export type PlaybackEventOrigin = "prepared" | "live" | "replay";

export type PlaybackEventKind =
  | "generated"
  | "decoded"
  | "queued"
  | "playing"
  | "interrupted"
  | "drained"
  | "cancelled"
  | "completed";

export interface ProfessorPlaybackEvent {
  sessionId: string;
  playbackGeneration: number;
  seq: number;
  sectionIndex: number;
  turnId: string;
  cueId: string | null;
  semanticAnchorId: string | null;
  origin: PlaybackEventOrigin;
  kind: PlaybackEventKind;
  mediaPositionMs: number;
  confidence: TimingConfidence;
  sourceAnchorId?: string;
  markId?: string;
}

export function isStalePlaybackEvent(
  event: Pick<ProfessorPlaybackEvent, "sessionId" | "playbackGeneration" | "seq">,
  active: {
    sessionId: string;
    playbackGeneration: number;
    lastSeq: number;
    allowSeekReset?: boolean;
  }
): boolean {
  if (event.sessionId !== active.sessionId) return true;
  if (event.playbackGeneration < active.playbackGeneration) return true;
  // A newer playbackGeneration (e.g., deliberate backwards seek) resets sequence comparison
  if (event.playbackGeneration > active.playbackGeneration) {
    return false;
  }
  if (active.allowSeekReset) return false;
  return event.seq <= active.lastSeq;
}

export interface DetourSnapshot {
  id: string;
  sessionId: string;
  playbackGeneration: number;
  sectionIndex: number;
  cueId: string | null;
  cueIndex: number;
  lastHeardOffsetMs: number;
  clauseResumeOffsetMs: number;
  lastHeardText: string;
  revealedMarkIds: string[];
  activeTargetId: string | null;
  pendingQuestionCueKey: string | null;
  cameraOwnedByUser: boolean;
  sourcePage: number | null;
  sourceQuote: string | null;
  createdAtMs: number;
}

export function computeClauseResumeOffsetMs(
  cues: TeachingCue[],
  lastHeardOffsetMs: number,
  anchorMap?: CueAnchorMap | null
): number {
  const safeCursor = Math.max(0, Math.round(lastHeardOffsetMs));
  if (!Array.isArray(cues) || cues.length === 0) return 0;

  // Prefer validated sub-cue phrase anchors when present
  if (anchorMap && anchorMap.cues.length === cues.length) {
    let bestPhraseStart = -1;
    for (const entry of anchorMap.cues) {
      if (entry.startMs <= safeCursor && entry.endMs >= safeCursor) {
        if (Array.isArray(entry.phrases) && entry.phrases.length > 0) {
          for (const ph of entry.phrases) {
            if (ph.startMs <= safeCursor) {
              bestPhraseStart = ph.startMs;
            } else {
              break;
            }
          }
          if (bestPhraseStart >= 0) return bestPhraseStart;
        }
        return entry.startMs;
      }
      if (entry.startMs <= safeCursor) {
        bestPhraseStart = entry.startMs;
      }
    }
    if (bestPhraseStart >= 0) return bestPhraseStart;
  }

  // Fallback: nearest cue start at or before lastHeardOffsetMs (never snaps to 0 after cue 0)
  let resumeMs = cues[0].startMs;
  for (const cue of cues) {
    if (cue.startMs <= safeCursor) {
      resumeMs = cue.startMs;
    } else {
      break;
    }
  }
  return Math.max(0, resumeMs);
}

const PACE_REQUEST_RE =
  /\b(?:slower|slow\s+down|faster|speed\s+up|too\s+fast|too\s+slow)\b|(?:أبطأ|بشويش|بالراحة|أسرع|بسرعة\s+أكتر)/i;

const UNRELATED_HINT_RE =
  /\b(?:weather|football|soccer|recipe|joke|movie|unrelated|off\s+topic)\b|(?:الطقس|ماتش|نكتة|فيلم|بره\s+الموضوع)/i;

const WORKED_EXAMPLE_RE =
  /\b(?:example|case|walk\s+me\s+through|scenario|suppose|patient\s+with)\b|(?:مثال|حالة|تخيل|مريض\s+عنده)/i;

const TOKEN_STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "have",
  "will",
  "what",
  "when",
  "where",
  "here",
  "then",
  "about",
  "في",
  "من",
  "على",
  "إلى",
  "عن",
  "ده",
  "دي",
  "يعني",
  "اللي",
]);

function contentTokens(raw: string): Set<string> {
  const matches = raw.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
  return new Set(matches.filter((t) => !TOKEN_STOPWORDS.has(t)));
}

export function classifyDetourOutcome(params: {
  question: string;
  reply: string;
  nextCueText?: string;
}): {
  kind: "short_clarification" | "worked_example" | "pace_change" | "unrelated_detour";
  skipNextCueIfAlreadyAnswered: boolean;
} {
  const { question, reply, nextCueText } = params;
  if (PACE_REQUEST_RE.test(question)) {
    return { kind: "pace_change", skipNextCueIfAlreadyAnswered: false };
  }
  if (UNRELATED_HINT_RE.test(question)) {
    return { kind: "unrelated_detour", skipNextCueIfAlreadyAnswered: false };
  }

  let skipNextCueIfAlreadyAnswered = false;
  if (nextCueText && reply.trim().length > 20) {
    const nextTokens = contentTokens(nextCueText);
    const replyTokens = contentTokens(reply);
    if (nextTokens.size >= 3) {
      let overlap = 0;
      for (const t of nextTokens) {
        if (replyTokens.has(t)) overlap++;
      }
      if (overlap / nextTokens.size >= 0.72) {
        skipNextCueIfAlreadyAnswered = true;
      }
    }
  }

  if (WORKED_EXAMPLE_RE.test(question) || reply.split(/\s+/).length >= 65) {
    return { kind: "worked_example", skipNextCueIfAlreadyAnswered };
  }
  return { kind: "short_clarification", skipNextCueIfAlreadyAnswered };
}

export function buildSilentLecturerContextPayload(params: {
  sectionIndex: number;
  beatTitle: string;
  scope: LectureScope | null;
  anchorPage: number;
  lastHeardClaim?: string;
  openQuestion?: string;
  activeTargetId?: string | null;
  verifiedSourceIds?: string[];
  language: StudyLanguage;
}): string {
  const {
    sectionIndex,
    beatTitle,
    scope,
    anchorPage,
    lastHeardClaim,
    openQuestion,
    activeTargetId,
    verifiedSourceIds,
    language,
  } = params;
  const scopeLabel = scope
    ? `pages ${scope.startPage}-${scope.endPage}`
    : `page ${anchorPage}`;
  const lines = [
    `[SILENT CONTEXT UPDATE — Do not read aloud, do not greet, do not treat as a student question.]`,
    `Active lecture beat: ${sectionIndex + 1} ("${beatTitle}", p. ${anchorPage}, locked scope: ${scopeLabel}, language: ${language}).`,
  ];
  if (lastHeardClaim?.trim()) {
    lines.push(`Last heard claim: "${lastHeardClaim.trim().slice(0, 260)}"`);
  }
  if (openQuestion?.trim()) {
    lines.push(`Open student check-in question: "${openQuestion.trim().slice(0, 220)}"`);
  }
  if (activeTargetId?.trim()) {
    lines.push(`Active visual target ID: ${activeTargetId.trim()}`);
  }
  if (verifiedSourceIds && verifiedSourceIds.length > 0) {
    lines.push(`Verified source IDs: ${verifiedSourceIds.slice(0, 6).join(", ")}`);
  }
  lines.push(
    `Wait for the student's actual question, answer concisely in ${language === "en" ? "English" : "Egyptian Arabic with English medical terms"}, stay strictly within ${scopeLabel}, then stay ready to resume.`
  );
  return lines.join("\n");
}
