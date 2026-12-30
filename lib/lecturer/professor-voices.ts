import type { ArabicDialect, StudyLanguage } from "@/lib/language";
import {
  normalizeSpeechWithProvenance,
  resolveProfessorVoiceProfile,
  SPEECH_NORMALIZATION_VERSION,
} from "./professor/speech";

export { resolveProfessorVoiceProfile, SPEECH_NORMALIZATION_VERSION };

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
  speechStyleMsa: string;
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
      "warm, grounded Egyptian medical university professor lecturing naturally in Egyptian Colloquial Arabic with silent word endings and crisp native English clinical terms, calm unhurried authoritative cadence, natural breathing pauses between ideas, zero robotic monotone",
    speechStyleMsa:
      "warm, grounded senior medical university professor lecturing fluently in modern academic Arabic (الفصحى الطبية السلسة) with accurate functional diacritics, natural silent pausal endings at sentence ends, and crisp native English clinical terms at the same steady tempo, natural breathing pauses, zero robotic news-anchor stiffness",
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
      "warm, articulate Egyptian female medical university professor explaining naturally in Egyptian Colloquial Arabic with silent word endings and crisp native English clinical terms, supportive unhurried cadence, natural breathing pauses between ideas, zero robotic monotone",
    speechStyleMsa:
      "warm, articulate female medical university professor lecturing fluently in modern academic Arabic (الفصحى الطبية السلسة) with accurate functional diacritics, natural silent pausal endings at sentence ends, and crisp native English clinical terms at the same steady tempo, natural breathing pauses, zero robotic news-anchor stiffness",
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
  voiceId?: string | null,
  arabicDialect: ArabicDialect = "egyptian"
): string {
  const persona = getProfessorVoicePersona(voiceId);
  if (language === "ar" || language === "mixed") {
    return arabicDialect === "msa" ? persona.speechStyleMsa : persona.speechStyleAr;
  }
  return persona.speechStyleEn;
}

export function normalizeLecturerNarrationForSpeech(
  raw: string,
  language: StudyLanguage,
  arabicDialect: ArabicDialect = "egyptian"
): string {
  return normalizeSpeechWithProvenance(raw, language, arabicDialect).spokenText;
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

export const MSA_MEDICAL_CALQUE_PATTERNS: ReadonlyArray<{
  label: string;
  pattern: RegExp;
}> = [
  { label: "الالتهاب الرئوي المكتسب من المجتمع", pattern: /الالتهاب\s+الرئوي\s+المكتسب\s+من\s+المجتمع/ },
  { label: "تخطيط كهربية القلب", pattern: /تخطيط\s+كهربية\s+القلب/ },
  { label: "الأشعة السينية للصدر", pattern: /الأشعة\s+السينية\s+للصدر/ },
  { label: "ضغط الدم الانقباضي", pattern: /ضغط\s+الدم\s+الانقباضي/ },
  { label: "ضغط الدم الانبساطي", pattern: /ضغط\s+الدم\s+الانبساطي/ },
  { label: "فشل القلب الاحتقاني", pattern: /فشل\s+القلب\s+الاحتقاني/ },
  { label: "الحماض الكيتوني السكري", pattern: /الحماض\s+الكيتوني\s+السكري/ },
  { label: "مضادات حيوية واسعة الطيف", pattern: /مضادات\s+حيوية\s+واسعة\s+الطيف/ },
];

export function detectMsaMedicalCalques(text: string): string[] {
  const hits: string[] = [];
  for (const entry of MSA_MEDICAL_CALQUE_PATTERNS) {
    if (entry.pattern.test(text)) {
      hits.push(entry.label);
    }
  }
  return hits;
}

export function needsBilingualRewrite(
  narration: string,
  language: StudyLanguage,
  arabicDialect: ArabicDialect = "egyptian"
): boolean {
  if (language === "en") return false;
  const trimmed = narration.trim();
  const { arabicLetters, latinLetters, arabicRatio } = measureArabicScriptRatio(trimmed);
  if (trimmed.length >= 20 && arabicLetters === 0 && latinLetters >= 15) {
    return true;
  }
  // Only flag stiff MSA medical calques when the student picked Egyptian Colloquial Mix
  if (
    language === "mixed" &&
    arabicDialect === "egyptian" &&
    detectMsaMedicalCalques(trimmed).length > 0
  ) {
    return true;
  }
  if (trimmed.length < 40) return false;
  if (arabicLetters < 20) return true;
  return arabicRatio < 0.45;
}

export function validateMixedModeContent(params: {
  narration: string;
  boardTexts?: string[];
  language: StudyLanguage;
  arabicDialect?: ArabicDialect;
}): { valid: boolean; issues: string[] } {
  const { narration, boardTexts = [], language, arabicDialect = "egyptian" } = params;
  if (language !== "mixed") return { valid: true, issues: [] };
  const issues: string[] = [];
  const trimmedNarration = narration.trim();
  const narRatio = measureArabicScriptRatio(trimmedNarration);
  if (trimmedNarration.length >= 20 && narRatio.arabicLetters === 0 && narRatio.latinLetters >= 15) {
    issues.push("Narration drifted into English-only text.");
  } else if (trimmedNarration.length >= 40 && (narRatio.arabicLetters < 20 || narRatio.arabicRatio < 0.45)) {
    issues.push("Narration Arabic ratio is below mixed-mode floor.");
  }
  if (arabicDialect === "egyptian") {
    for (const calque of detectMsaMedicalCalques(trimmedNarration)) {
      issues.push(`Narration contains MSA medical calque: ${calque}`);
    }
  }
  for (const bt of boardTexts) {
    const clean = bt.trim();
    if (!clean) continue;
    for (const calque of detectMsaMedicalCalques(clean)) {
      issues.push(`Board text contains MSA medical calque: ${calque}`);
    }
    const ratio = measureArabicScriptRatio(clean);
    if (clean.length >= 18 && ratio.arabicRatio > 0.7 && ratio.latinLetters < 3) {
      issues.push(`Board text lacks English clinical terminology: "${clean.slice(0, 60)}"`);
    }
  }
  return { valid: issues.length === 0, issues };
}

export const OPENING_ANGLE_POOL: ReadonlyArray<string> = [
  "Lead directly with a concrete bedside observation (vital sign, physical finding, or symptom mismatch) — do NOT say 'imagine' or 'picture this'.",
  "Open with a sharp causal 'why' question that connects directly from the previous idea.",
  "Start with a paradoxical lab value or counterintuitive twist that surprises juniors.",
  "Begin by contrasting two look-alike presentations in one crisp sentence before unpacking the mechanism.",
  "Open with the exact board-exam phrasing trap and immediately reveal why it matters.",
  "Lead with the single clinical threshold or decision pivot that changes management.",
  "Start mid-mechanism right at the physiological bottleneck causing the patient's symptoms.",
  "Open with the hidden clue that most clinicians miss on initial rounds.",
];

export function getOpeningAngleForBeat(sectionIndex: number): string {
  const idx = Math.max(0, Math.floor(sectionIndex || 0));
  return OPENING_ANGLE_POOL[idx % OPENING_ANGLE_POOL.length];
}

export function buildBilingualLanguageDirective(
  language: StudyLanguage,
  arabicDialect: ArabicDialect = "egyptian"
): string {
  if (language === "mixed") {
    if (arabicDialect === "msa") {
      return [
        `LANGUAGE & DIALECT CONTRACT (CRITICAL — MODERN STANDARD ARABIC MIX):`,
        `- Write narrationScript in fluent, modern academic Arabic (الفصحى الطبية السلسة المعاصرة) accessible to all Arabic-speaking medical students — NOT stiff classical prose and NOT Egyptian slang.`,
        `- Apply **light functional diacritics (تشكيل وظيفي)** ONLY on ambiguous words, passive verbs (e.g., يُعَدُّ، يُؤَدِّي، مُضَاعَفَات، يُمْنَعُ), or homographs so the TTS narrator pronounces every vowel accurately.`,
        `- Write for natural **silent pausal endings (وقف ساكن)** at sentence and comma breaks — avoid heavy broadcast-news tanween.`,
        `- Keep ALL medical diagnoses, anatomy, drugs, labs, scores, units, and numeric thresholds in crisp standard English.`,
        `- NEVER glue Arabic "الـ" directly to English Latin letters! Write "مستوى potassium" or "حالة hyperglycemia" or "مؤشر ST elevation" instead of "الـpotassium".`,
        `- Vary your sentence openings naturally — NEVER default to "تَخَيَّلْ" or "تَصَوَّرْ" on every beat.`,
        `- At least 55% of the script MUST be Arabic script. NEVER write full English paragraphs.`,
        `- Authentic style example: "مريضٌ يَصِلُ إِلَى الطَّوارِئِ بِتَنَفُّسٍ سَرِيعٍ ورَائِحَةِ acetone. المُشْكِلَةُ الأَسَاسِيَّةُ هُنَا هِيَ نَقْصُ insulin، فَلا يَسْتَطِيعُ glucose الدُّخُولَ إِلَى داخل cells. لِذٰلِكَ يَبْدَأُ الجِسْمُ بِتَكْسِيرِ fatty acids وَيُنتِجُ ketone bodies مِمَّا يُسَبِّبُ high anion gap metabolic acidosis. انْتَبِهْ جَيِّداً لِفَخِّ الامْتِحَان: يُمْنَعُ البَدْءُ بِدَوَاءِ insulin قَبْلَ التَّأَكُّدِ مِن أَنَّ serum potassium أَعْلَى مِن 3.3."`,
      ].join("\n");
    }
    return [
      `LANGUAGE & DIALECT CONTRACT (CRITICAL — EGYPTIAN COLLOQUIAL MIX):`,
      `- Write narrationScript in natural, warm Egyptian university medical professor Arabic (العامية المصرية الطبية المثقفة), NOT formal MSA and NOT English sentences with an Arabic greeting.`,
      `- Use pure Egyptian conversational framing with silent word endings ("علشان كده", "خد بالك بقى", "السر هنا في", "لما تبص على", "أوعى تغلط وتدي", "السؤال الأهم هنا") — zero formal MSA case endings or classical grammar.`,
      `- Vary your openings naturally across beats — avoid repeating "تخيل معايا" or "تصور معايا" on consecutive beats.`,
      `- Keep ALL core medical, anatomical, pathophysiological, drug, lab, and numeric terms in crisp standard English separated cleanly by spaces.`,
      `- NEVER glue Arabic "الـ" onto Latin letters without a space ("الـ potassium" or "مستوى potassium", never "الـpotassium").`,
      `- At least 55% of the script MUST be Arabic script. NEVER switch into writing full English paragraphs.`,
      `- Authentic style example: "مريض جالك الطوارئ بنفس سريع وريحته acetone... المشكلة الأساسية هنا إن الـ insulin وقع، فالـ glucose مش قادر يدخل جوه الـ cells. علشان كده الجسم بيضطر يكسر الـ fatty acids ويطلع ketone bodies ترفع الـ anion gap acidosis. خد بالك بقى من الفخ الكبير في الامتحان: أوعى تبدأ insulin قبل ما تتأكد إن الـ serum potassium فوق 3.3!"`,
    ].join("\n");
  }

  if (language === "ar") {
    if (arabicDialect === "msa") {
      return [
        `LANGUAGE & DIALECT CONTRACT (CRITICAL — MODERN STANDARD ARABIC):`,
        `- Write narrationScript in clear, warm, fluent modern academic Arabic (الفصحى الطبية المعاصرة السلسة) for all Arabic-speaking students.`,
        `- Vary your sentence openings across beats — avoid repeating "تَخَيَّلْ" or "تَصَوَّرْ".`,
        `- Add light functional diacritics (تشكيل وظيفي) ONLY on ambiguous words and passive verbs, and keep natural silent pausal endings at breaks.`,
        `- At least 65% of the script MUST be Arabic script while keeping essential medical, anatomical, and drug terms paired in accurate English.`,
      ].join("\n");
    }
    return [
      `LANGUAGE & DIALECT CONTRACT (CRITICAL — EGYPTIAN COLLOQUIAL ARABIC):`,
      `- Write narrationScript strictly in warm, natural Egyptian Colloquial Arabic (العامية المصرية الطبية السلسة) with zero stiff MSA case endings.`,
      `- Vary your openings naturally — avoid repeating "تخيل معايا" across beats.`,
      `- At least 65% of the script MUST be Arabic script while keeping essential medical, anatomical, and drug terms paired in accurate English.`,
    ].join("\n");
  }

  return [
    `LANGUAGE & TONE CONTRACT:`,
    `- Write narrationScript in warm, conversational senior attending physician English.`,
    `- Use crisp bedside phrasing, short rhythmic sentences, and natural spoken transitions — never stiff textbook prose.`,
    `- Vary your openings deliberately — never default to "Imagine this" or "Picture this" across beats.`,
  ].join("\n");
}
