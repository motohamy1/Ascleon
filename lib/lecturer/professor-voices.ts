import type { StudyLanguage } from "@/lib/language";

export type ProfessorVoiceId = "Charon" | "Sulafat";

export interface ProfessorVoicePersona {
  id: ProfessorVoiceId;
  name: string;
  displayName: string;
  displayNameAr: string;
  gender: "Male" | "Female";
  tone: string;
  description: string;
  speechStyleEn: string;
  speechStyleAr: string;
}

export const DEFAULT_PROFESSOR_VOICE: ProfessorVoiceId = "Charon";

export const LECTURER_PROFESSOR_VOICES: ProfessorVoicePersona[] = [
  {
    id: "Charon",
    name: "Ascleon",
    displayName: "Ascleon (Male)",
    displayNameAr: "أسكليون",
    gender: "Male",
    tone: "Senior Clinical Attending",
    description:
      "Deep, calm, authoritative Egyptian university professor voice with crisp English medical terminology.",
    speechStyleEn:
      "warm, grounded senior medical school professor lecturing beside a student, calm authoritative cadence, natural breathing, zero robotic stiffness",
    speechStyleAr:
      "warm, grounded Egyptian medical university professor lecturing naturally in Egyptian Arabic with crisp English clinical terms, calm unhurried authoritative cadence, natural breathing",
  },
  {
    id: "Sulafat",
    name: "Ascleona",
    displayName: "Ascleona (Female)",
    displayNameAr: "أسكليونا",
    gender: "Female",
    tone: "Senior Academic Professor",
    description:
      "Warm, articulate, supportive female medical professor voice across Egyptian Arabic and English clinical terms.",
    speechStyleEn:
      "warm, articulate female medical university professor guiding a student step by step, expressive natural prosody, zero robotic cadence",
    speechStyleAr:
      "warm, articulate Egyptian female medical university professor explaining naturally in Egyptian Arabic with crisp English clinical terms, supportive unhurried cadence",
  },
];

const LEGACY_FEMALE_VOICE_IDS = new Set([
  "sulafat",
  "kore",
  "aoede",
  "zephyr",
  "leda",
  "callirrhoe",
  "autonoe",
  "vindemiatrix",
]);

export function resolveProfessorVoiceId(voiceId?: string | null): ProfessorVoiceId {
  const normalized = String(voiceId || "").trim().toLowerCase();
  if (!normalized) return DEFAULT_PROFESSOR_VOICE;
  if (normalized === "sulafat" || LEGACY_FEMALE_VOICE_IDS.has(normalized)) {
    return "Sulafat";
  }
  return "Charon";
}

export function getProfessorVoicePersona(voiceId?: string | null): ProfessorVoicePersona {
  const resolved = resolveProfessorVoiceId(voiceId);
  return (
    LECTURER_PROFESSOR_VOICES.find((v) => v.id === resolved) ||
    LECTURER_PROFESSOR_VOICES[0]
  );
}

export function getProfessorSpeechStyle(
  language: StudyLanguage,
  voiceId?: string | null
): string {
  const persona = getProfessorVoicePersona(voiceId);
  return language === "ar" || language === "mixed"
    ? persona.speechStyleAr
    : persona.speechStyleEn;
}

export function normalizeLecturerNarrationForSpeech(
  raw: string,
  language: StudyLanguage
): string {
  const cleaned = raw.replace(/[*_`#]+/g, "");

  if (language === "ar" || language === "mixed") {
    return cleaned
      .replace(/\s*->\s*/g, "، وده بيؤدي لـ ")
      .replace(/\s*>=\s*/g, " أكبر من أو يساوي ")
      .replace(/\s*<=\s*/g, " أقل من أو يساوي ")
      .replace(/\s*≥\s*/g, " أكبر من أو يساوي ")
      .replace(/\s*≤\s*/g, " أقل من أو يساوي ")
      .replace(/\s*>\s*/g, " أكبر من ")
      .replace(/\s*<\s*/g, " أقل من ")
      .replace(/\bPaO2\b/gi, "P a O 2")
      .replace(/\bSpO2\b/gi, "S p O 2")
      .replace(/\bCURB[\s-]?65\b/gi, "CURB sixty-five")
      .replace(/\bCRB[\s-]?65\b/gi, "C R B sixty-five")
      .replace(/\bAMTS\b/g, "A M T S")
      .replace(/\bCXR\b/g, "chest X-ray")
      .replace(/\bABG\b/g, "A B G")
      .replace(/\bCRP\b/g, "C R P")
      .replace(/\bCAP\b/g, "C A P")
      .replace(/\bHAP\b/g, "H A P")
      .replace(/\bmg\/dL\b/gi, "milligrams per deciliter")
      .replace(/\bmg\/L\b/gi, "milligrams per liter")
      .replace(/\bmmol\/L\b/gi, "millimoles per liter")
      .replace(/\bmEq\/L\b/gi, "milliequivalents per liter")
      .replace(/\bmmHg\b/gi, "millimeters of mercury")
      .replace(/\bHbA1c\b/g, "hemoglobin A 1 C")
      .replace(/\s+/g, " ")
      .trim();
  }

  return cleaned
    .replace(/\s*->\s*/g, ", leading to ")
    .replace(/\s*>=\s*/g, " greater than or equal to ")
    .replace(/\s*<=\s*/g, " less than or equal to ")
    .replace(/\s*≥\s*/g, " greater than or equal to ")
    .replace(/\s*≤\s*/g, " less than or equal to ")
    .replace(/\s*>\s*/g, " greater than ")
    .replace(/\s*<\s*/g, " less than ")
    .replace(/\bPaO2\b/gi, "P a O 2")
    .replace(/\bSpO2\b/gi, "S p O 2")
    .replace(/\bCURB[\s-]?65\b/gi, "CURB sixty-five")
    .replace(/\bCRB[\s-]?65\b/gi, "C R B sixty-five")
    .replace(/\bAMTS\b/g, "A M T S")
    .replace(/\bCXR\b/g, "chest X-ray")
    .replace(/\bABG\b/g, "A B G")
    .replace(/\bmg\/dL\b/gi, "milligrams per deciliter")
    .replace(/\bmg\/L\b/gi, "milligrams per liter")
    .replace(/\bmmol\/L\b/gi, "millimoles per liter")
    .replace(/\bmEq\/L\b/gi, "milliequivalents per liter")
    .replace(/\bmmHg\b/gi, "millimeters of mercury")
    .replace(/\bHbA1c\b/g, "hemoglobin A 1 C")
    .replace(/\s+/g, " ")
    .trim();
}

export function measureArabicScriptRatio(text: string): {
  arabicLetters: number;
  latinLetters: number;
  arabicRatio: number;
} {
  const arabicMatches = text.match(/[\u0600-\u06FF]/g);
  const latinMatches = text.match(/[A-Za-z]/g);
  const arabicLetters = arabicMatches ? arabicMatches.length : 0;
  const latinLetters = latinMatches ? latinMatches.length : 0;
  const total = arabicLetters + latinLetters;
  const arabicRatio = total > 0 ? arabicLetters / total : 0;
  return { arabicLetters, latinLetters, arabicRatio };
}

export function needsBilingualRewrite(
  narration: string,
  language: StudyLanguage
): boolean {
  if (language === "en") return false;
  const trimmed = narration.trim();
  if (trimmed.length < 40) return false;
  const { arabicLetters, arabicRatio } = measureArabicScriptRatio(trimmed);
  if (arabicLetters < 20) return true;
  return arabicRatio < 0.45;
}

export function buildBilingualLanguageDirective(language: StudyLanguage): string {
  if (language === "mixed") {
    return [
      `LANGUAGE & DIALECT CONTRACT (CRITICAL — STRICTLY ENFORCED):`,
      `- Write narrationScript in natural, warm Egyptian university medical professor Arabic (العامية المصرية الطبية المثقفة), NOT English sentences with an Arabic greeting.`,
      `- Every sentence frame, explanation, reasoning connector ("علشان كده", "خد بالك بقى", "تخيل معايا", "السر هنا في", "أوعى تغلط وتدي"), and clinical story MUST be in Egyptian Arabic.`,
      `- Keep ONLY core medical, anatomical, pathophysiological, drug, and lab terms in English inside the Arabic sentence.`,
      `- At least 60% of the script MUST be Arabic script. NEVER switch into writing full English paragraphs.`,
      `- Authentic style example: "تخيل معايا مريض جالك الطوارئ بنفس سريع وريحته acetone... هنا المشكلة الأساسية إن الـ insulin وقع، فالـ glucose مش قادر يدخل جوه الـ cells. علشان كده الجسم بيضطر يكسر الـ fatty acids ويطلع ketone bodies ترفع الـ anion gap acidosis. خد بالك بقى من الفخ الكبير في الامتحان: أوعى تبدأ insulin قبل ما تتأكد إن الـ serum potassium فوق 3.3!"`,
    ].join("\n");
  }

  if (language === "ar") {
    return [
      `LANGUAGE & DIALECT CONTRACT (CRITICAL — STRICTLY ENFORCED):`,
      `- Write narrationScript in clear, engaging Egyptian/Modern Standard Arabic clinical professor style.`,
      `- At least 65% of the script MUST be Arabic script while keeping essential medical, anatomical, and drug terms in accurate English.`,
    ].join("\n");
  }

  return [
    `LANGUAGE & TONE CONTRACT:`,
    `- Write narrationScript in warm, conversational senior attending physician English.`,
    `- Use crisp bedside phrasing, short rhythmic sentences, and natural spoken transitions — never stiff textbook prose.`,
  ].join("\n");
}
