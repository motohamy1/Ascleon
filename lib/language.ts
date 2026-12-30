export type StudyLanguage = "en" | "ar" | "mixed";
export type ArabicDialect = "egyptian" | "msa";

export const DEFAULT_ARABIC_DIALECT: ArabicDialect = "egyptian";

export const ARABIC_DIALECT_OPTIONS: ReadonlyArray<{
  id: ArabicDialect;
  label: string;
  sublabel: string;
}> = [
  { id: "egyptian", label: "مصري", sublabel: "عامية مصرية طبية سلسة" },
  { id: "msa", label: "فصحى", sublabel: "عربية فصحى أكاديمية واضحة" },
];

export interface LanguageOption {
  id: StudyLanguage;
  label: string;
  sublabel: string;
  flag?: string;
  dir: "ltr" | "rtl";
}

export const STUDY_LANGUAGES: LanguageOption[] = [
  { id: "en", label: "EN", sublabel: "English only", dir: "ltr" },
  { id: "ar", label: "عربي", sublabel: "مصري أو فصحى", dir: "rtl" },
  { id: "mixed", label: "Mix عربي/EN", sublabel: "مصري أو فصحى + EN", dir: "ltr" },
];

export const DEFAULT_STUDY_LANGUAGE: StudyLanguage = "en";

/**
 * Normalizes streaming transcript fragments so mixed Arabic + English text
 * doesn't glue characters across script boundaries or scramble layout.
 */
export function joinStreamingTranscript(previous: string, chunk: string): string {
  if (!previous) return chunk || "";
  if (!chunk) return previous;

  const prevLastChar = previous.slice(-1);
  const nextFirstChar = chunk.charAt(0);

  // If there's already whitespace at boundary, join directly
  if (/\s/.test(prevLastChar) || /\s/.test(nextFirstChar)) {
    return previous + chunk;
  }

  // Detect script boundary: Arabic (\u0600-\u06FF) transition to/from Latin or Digit
  const isArabicChar = (c: string) => /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(c);
  const isLatinOrDigit = (c: string) => /[A-Za-z0-9]/.test(c);

  if (
    (isArabicChar(prevLastChar) && isLatinOrDigit(nextFirstChar)) ||
    (isLatinOrDigit(prevLastChar) && isArabicChar(nextFirstChar))
  ) {
    return previous + " " + chunk;
  }

  return previous + chunk;
}

/**
 * Checks whether an incoming voice transcription fragment is spurious foreign noise
 * (e.g., Spanish greetings like '¿Qué tal?' or '¿Qué?' produced by unconstrained ASR on speaker bleed/breaths).
 */
export function isHallucinatedNoiseTranscript(text: string): boolean {
  if (!text) return true;
  const cleaned = text.trim();
  if (!cleaned) return true;

  // Standalone single-word or short foreign greeting/noise hallucinations
  const foreignNoiseRegex = /^(¿?\s*(qué|que|qué tal|hola|gracias|bueno|por favor|cómo|como)\s*\??|\?|¿|¡)+$/i;
  if (foreignNoiseRegex.test(cleaned)) {
    return true;
  }

  // If text has Spanish question/exclamation marks without any Arabic or standard medical English
  if (/^[¿¡]/.test(cleaned) && !/[\u0600-\u06FF]/.test(cleaned) && cleaned.split(/\s+/).length <= 2) {
    return true;
  }

  return false;
}
