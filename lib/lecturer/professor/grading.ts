import type {
  QuizCheckpointSpec,
  SocraticCheckInSpec,
} from "@/types/lecturer";

export type GradedChoiceStatus = "correct" | "incorrect" | "ungraded";

export interface GradedChoiceResult {
  status: GradedChoiceStatus;
  isGraded: boolean;
  isCorrect: boolean;
  selectedIndex: number;
  resolvedCorrectIndex: number | null;
}

/**
 * Returns a valid 0-based index strictly within [0, optionsLength - 1],
 * or undefined when missing, non-integer, or out of range.
 * Never silently defaults an invalid answer key to index 0 or clamps to a different option.
 */
export function normalizeMultipleChoiceIndex(
  rawIndex: unknown,
  optionsLength: number
): number | undefined {
  if (!Number.isInteger(optionsLength) || optionsLength < 2) return undefined;
  if (typeof rawIndex !== "number" || !Number.isFinite(rawIndex)) return undefined;
  if (!Number.isInteger(rawIndex)) return undefined;
  if (rawIndex < 0 || rawIndex >= optionsLength) return undefined;
  return rawIndex;
}

/**
 * Single deterministic grading contract shared by ProfessorQuestion,
 * ProfessorSectionQuiz, QuizNode, ProfessorReview, and Direct Talk check-ins.
 */
export function gradeMultipleChoiceAnswer(params: {
  selectedIndex: number;
  correctIndex?: number | null;
  optionsLength: number;
}): GradedChoiceResult {
  const { selectedIndex, correctIndex, optionsLength } = params;
  const resolvedCorrect = normalizeMultipleChoiceIndex(correctIndex, optionsLength);
  if (resolvedCorrect === undefined) {
    return {
      status: "ungraded",
      isGraded: false,
      isCorrect: false,
      selectedIndex,
      resolvedCorrectIndex: null,
    };
  }
  const safeSelected = normalizeMultipleChoiceIndex(selectedIndex, optionsLength);
  if (safeSelected === undefined) {
    return {
      status: "incorrect",
      isGraded: true,
      isCorrect: false,
      selectedIndex,
      resolvedCorrectIndex: resolvedCorrect,
    };
  }
  const isCorrect = safeSelected === resolvedCorrect;
  return {
    status: isCorrect ? "correct" : "incorrect",
    isGraded: true,
    isCorrect,
    selectedIndex: safeSelected,
    resolvedCorrectIndex: resolvedCorrect,
  };
}

/**
 * Validates a QuizCheckpointSpec without silently mutating an out-of-range correctIndex
 * into a different (potentially wrong) option.
 */
export function sanitizeQuizCheckpointSpec(
  spec: QuizCheckpointSpec | null | undefined
): QuizCheckpointSpec | undefined {
  if (!spec) return undefined;
  const options = Array.isArray(spec.options)
    ? spec.options.map((o) => String(o || "").trim()).filter(Boolean)
    : [];
  const question = String(spec.question || "").trim();
  const rationale = String(spec.rationale || "").trim();
  if (!question || !rationale || options.length < 2) return undefined;
  const validCorrectIndex = normalizeMultipleChoiceIndex(
    spec.correctIndex,
    options.length
  );
  if (validCorrectIndex === undefined) return undefined;
  return {
    question,
    options,
    correctIndex: validCorrectIndex,
    rationale,
  };
}

/**
 * Validates a SocraticCheckInSpec. If correctIndex is missing or out of bounds
 * relative to options.length, drops correctIndex so the UI honestly treats the
 * check-in as ungraded reflection instead of grading against a wrong option.
 */
export function sanitizeSocraticCheckInSpec(
  spec: SocraticCheckInSpec | null | undefined
): SocraticCheckInSpec | undefined {
  if (!spec) return undefined;
  const prompt = String(spec.prompt || "").trim();
  if (!prompt) return undefined;
  const options = Array.isArray(spec.options)
    ? spec.options.map((o) => String(o || "").trim()).filter(Boolean)
    : undefined;
  const cleanOptions = options && options.length >= 2 ? options : undefined;
  const validCorrectIndex = cleanOptions
    ? normalizeMultipleChoiceIndex(spec.correctIndex, cleanOptions.length)
    : undefined;

  return {
    ...spec,
    prompt,
    options: cleanOptions,
    correctIndex: validCorrectIndex,
  };
}
