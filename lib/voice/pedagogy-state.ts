export interface VoicePedagogyState {
  activeSubtopic: string | null;
  coveredPoints: string[];
  pendingQuestion: string | null;
  pendingCaseTitle: string | null;
  lastTutorSummary: string | null;
}

export function createInitialPedagogyState(): VoicePedagogyState {
  return {
    activeSubtopic: null,
    coveredPoints: [],
    pendingQuestion: null,
    pendingCaseTitle: null,
    lastTutorSummary: null,
  };
}

const BACKCHANNEL_RE =
  /^(?:معاك|تمام|ايوه|أيوة|ايوة|أه|اه|آه|ماشي|اوكي|أوكي|فاهم|فهمت|كمل|كمّل|وبعدين|طيب|يس|yes|yeah|yep|ok|okay|sure|got it|continue|go on|next|uh huh|mm hmm|right|clear)[\s.!؟?,،]*$/i;

const AUDIO_CHECK_RE =
  /(?:سامعني|سامع|الصوت واضح|تسمعني|can you hear me|do you hear me|are you there|mic check|test(?:ing)?\s*(?:1|one|mic)?|hello\s*\??$)/i;

const DONT_KNOW_RE =
  /(?:مش عارف|ما أعرف|معرفش|لا أعلم|مش فاكر|قولي انت|قول أنت|جاوبني|i don'?t know|no idea|not sure|tell me the answer|skip|give me a hint)/i;

export function isShortBackchannel(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length > 28) return false;
  return BACKCHANNEL_RE.test(clean);
}

export function isAudioCheckUtterance(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length > 80) return false;
  return AUDIO_CHECK_RE.test(clean);
}

export function isDontKnowUtterance(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length > 100) return false;
  return DONT_KNOW_RE.test(clean);
}

/**
 * Extracts a trailing question or clinical prompt from a mentor utterance
 * so the student's next turn (especially "I don't know" / "مش عارف") stays
 * anchored to that exact question even across context window compression.
 */
export function extractPendingQuestion(mentorText: string): string | null {
  const clean = mentorText.replace(/\s+/g, " ").trim();
  if (!clean) return null;

  const isCheckIn =
    /(?:معايا لحد هنا|فاهم لحد هنا|واضح لحد هنا|makes sense so far|follow(?:ing)? so far|ready to continue|نكمل ولا)\s*[؟?]?$/i.test(
      clean
    );
  if (isCheckIn) return null;

  if (!/[؟?]/.test(clean)) return null;

  const parts = clean.split(/(?<=[.!؟?])\s+/);
  const questionParts: string[] = [];
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i].trim();
    if (!p) continue;
    if (/[؟?]/.test(p)) {
      questionParts.unshift(p);
      if (questionParts.length >= 2) break;
    } else if (questionParts.length > 0) {
      questionParts.unshift(p);
      break;
    }
  }
  const joined = questionParts.join(" ").trim();
  if (joined.length < 12) return null;
  return joined.slice(0, 260);
}

export function extractShortTopicSnippet(text: string): string | null {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length < 18) return null;
  return clean.slice(0, 110);
}

export function advancePedagogyStateAfterMentor(
  prev: VoicePedagogyState,
  mentorText: string,
  opts?: { subtopic?: string | null; caseTitle?: string | null; explicitQuestion?: string | null }
): VoicePedagogyState {
  const clean = mentorText.trim();
  const nextPending =
    opts?.explicitQuestion !== undefined
      ? opts.explicitQuestion
      : extractPendingQuestion(clean);
  const point = extractShortTopicSnippet(clean);
  const nextCovered = point
    ? [...prev.coveredPoints.filter((p) => p !== point), point].slice(-4)
    : prev.coveredPoints;

  return {
    activeSubtopic: opts?.subtopic !== undefined ? opts.subtopic : prev.activeSubtopic,
    coveredPoints: nextCovered,
    pendingQuestion: nextPending,
    pendingCaseTitle:
      opts?.caseTitle !== undefined
        ? opts.caseTitle
        : nextPending
          ? prev.pendingCaseTitle
          : null,
    lastTutorSummary: clean ? clean.slice(0, 180) : prev.lastTutorSummary,
  };
}

export function advancePedagogyStateAfterChallenge(
  prev: VoicePedagogyState,
  title: string,
  question: string
): VoicePedagogyState {
  return {
    ...prev,
    pendingCaseTitle: title.slice(0, 100),
    pendingQuestion: question.slice(0, 260),
  };
}

export function buildTutorStateAnchor(
  state: VoicePedagogyState,
  userUtterance?: string
): string | null {
  const parts: string[] = [];
  if (state.pendingQuestion) {
    const label = state.pendingCaseTitle
      ? `Open question on "${state.pendingCaseTitle}"`
      : "Open question you just asked";
    parts.push(`${label}: ${state.pendingQuestion}`);
    if (userUtterance && isDontKnowUtterance(userUtterance)) {
      parts.push(
        "The student said they don't know — debrief and answer THAT exact question step-by-step now. Do NOT restart the page or repeat an earlier script."
      );
    }
  }
  if (state.activeSubtopic) {
    parts.push(`Active subtopic: ${state.activeSubtopic}`);
  }
  if (state.coveredPoints.length > 0) {
    parts.push(`Already covered (do NOT repeat verbatim): ${state.coveredPoints.slice(-2).join(" | ")}`);
  }
  if (parts.length === 0) return null;
  return `[TUTOR STATE]\n${parts.join("\n")}`;
}
