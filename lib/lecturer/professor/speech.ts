import type { ArabicDialect, StudyLanguage } from "@/lib/language";
import {
  getProfessorSpeechStyle,
  getProfessorVoicePersona,
  resolveProfessorVoiceId,
  type ProfessorVoiceId,
} from "@/lib/lecturer/professor-voices";

export const SPEECH_NORMALIZATION_VERSION = 3;

export interface PronunciationRule {
  id: string;
  pattern: RegExp;
  spokenEn: string;
  spokenAr: string;
  spokenMsa?: string;
  category:
    | "acronym_spelled"
    | "acronym_spoken"
    | "unit"
    | "symbol"
    | "drug_or_term";
  preserveCase?: boolean;
}

export interface ResolvedProfessorVoiceProfile {
  voiceId: ProfessorVoiceId;
  displayName: string;
  displayNameAr: string;
  language: StudyLanguage;
  arabicDialect: ArabicDialect;
  ttsProvider: "elevenlabs" | "gemini";
  liveVoiceName: ProfessorVoiceId;
  speechStyle: string;
  fallbackPolicy: "disclose_at_boundary";
}

export function resolveProfessorVoiceProfile(params: {
  voiceId?: string | null;
  language: StudyLanguage;
  arabicDialect?: ArabicDialect;
  configuredProvider?: string;
  hasElevenLabsKey?: boolean;
}): ResolvedProfessorVoiceProfile {
  const voiceId = resolveProfessorVoiceId(params.voiceId);
  const arabicDialect = params.arabicDialect ?? "egyptian";
  const persona = getProfessorVoicePersona(voiceId);
  const providerRaw = (
    params.configuredProvider ??
    (typeof process !== "undefined" ? process.env.LECTURER_TTS_PROVIDER : undefined) ??
    "gemini"
  )
    .trim()
    .toLowerCase();
  const hasKey =
    params.hasElevenLabsKey ??
    (typeof process !== "undefined" ? Boolean(process.env.ELEVENLABS_API_KEY?.trim()) : false);
  const ttsProvider: "elevenlabs" | "gemini" =
    providerRaw === "elevenlabs" && hasKey ? "elevenlabs" : "gemini";

  return Object.freeze({
    voiceId,
    displayName: persona.displayName,
    displayNameAr: persona.displayNameAr,
    language: params.language,
    arabicDialect,
    ttsProvider,
    liveVoiceName: voiceId,
    speechStyle: getProfessorSpeechStyle(params.language, voiceId, arabicDialect),
    fallbackPolicy: "disclose_at_boundary",
  });
}

export const MEDICAL_PRONUNCIATION_RULES: ReadonlyArray<PronunciationRule> = [
  // Un-glue Arabic "الـ" or "ال" tatweel directly attached to English Latin words so TTS switches phonetics cleanly
  { id: "sym-ar-en-glue", pattern: /(?:الـ|ال)(?=[A-Za-z])/g, spokenEn: " ", spokenAr: "الـ ", spokenMsa: " ", category: "symbol" },

  // Symbols, relational operators & ranges
  { id: "sym-arrow", pattern: /\s*->\s*/g, spokenEn: ", leading to ", spokenAr: "، وده بيؤدي لـ ", spokenMsa: "، مِمَّا يُؤَدِّي إِلَى ", category: "symbol" },
  { id: "sym-gte", pattern: /\s*>=\s*/g, spokenEn: " greater than or equal to ", spokenAr: " أكبر من أو يساوي ", spokenMsa: " أَكْبَرَ مِنْ أَوْ يُسَاوِي ", category: "symbol" },
  { id: "sym-lte", pattern: /\s*<=\s*/g, spokenEn: " less than or equal to ", spokenAr: " أقل من أو يساوي ", spokenMsa: " أَقَلَّ مِنْ أَوْ يُسَاوِي ", category: "symbol" },
  { id: "sym-gte-uni", pattern: /\s*≥\s*/g, spokenEn: " greater than or equal to ", spokenAr: " أكبر من أو يساوي ", spokenMsa: " أَكْبَرَ مِنْ أَوْ يُسَاوِي ", category: "symbol" },
  { id: "sym-lte-uni", pattern: /\s*≤\s*/g, spokenEn: " less than or equal to ", spokenAr: " أقل من أو يساوي ", spokenMsa: " أَقَلَّ مِنْ أَوْ يُسَاوِي ", category: "symbol" },
  { id: "sym-gt", pattern: /\s*>\s*/g, spokenEn: " greater than ", spokenAr: " أكتر من ", spokenMsa: " أَكْبَرَ مِنْ ", category: "symbol" },
  { id: "sym-lt", pattern: /\s*<\s*/g, spokenEn: " less than ", spokenAr: " أقل من ", spokenMsa: " أَقَلَّ مِنْ ", category: "symbol" },
  { id: "sym-range-en", pattern: /\b(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)\b/g, spokenEn: "$1 to $2", spokenAr: "من $1 لـ $2", spokenMsa: "مِنْ $1 إِلَى $2", category: "symbol" },
  { id: "sym-percent", pattern: /(\d+(?:\.\d+)?)\s*%/g, spokenEn: "$1 percent", spokenAr: "$1 percent", spokenMsa: "$1 percent", category: "symbol" },
  { id: "sym-alpha", pattern: /α/g, spokenEn: "alpha", spokenAr: "alpha", spokenMsa: "alpha", category: "symbol" },
  { id: "sym-beta", pattern: /β/g, spokenEn: "beta", spokenAr: "beta", spokenMsa: "beta", category: "symbol" },

  // Common ions & electrolytes
  { id: "ion-na", pattern: /\bNa\+(?=\s|$|[.,;:،)])/g, spokenEn: "sodium", spokenAr: "sodium", spokenMsa: "sodium", category: "drug_or_term" },
  { id: "ion-k", pattern: /\bK\+(?=\s|$|[.,;:،)])/g, spokenEn: "potassium", spokenAr: "potassium", spokenMsa: "potassium", category: "drug_or_term" },
  { id: "ion-ca", pattern: /\bCa2?\+(?=\s|$|[.,;:،)])/g, spokenEn: "calcium", spokenAr: "calcium", spokenMsa: "calcium", category: "drug_or_term" },
  { id: "ion-hco3", pattern: /\bHCO[3₃]-?(?=\s|$|[.,;:،)])/g, spokenEn: "bicarbonate", spokenAr: "bicarbonate", spokenMsa: "bicarbonate", category: "drug_or_term" },
  { id: "term-1st-line", pattern: /\b1st[-\s]?line\b/gi, spokenEn: "first-line", spokenAr: "first-line", spokenMsa: "first-line", category: "drug_or_term" },
  { id: "term-2nd-line", pattern: /\b2nd[-\s]?line\b/gi, spokenEn: "second-line", spokenAr: "second-line", spokenMsa: "second-line", category: "drug_or_term" },
  { id: "term-3rd-line", pattern: /\b3rd[-\s]?line\b/gi, spokenEn: "third-line", spokenAr: "third-line", spokenMsa: "third-line", category: "drug_or_term" },

  // Spoken clinical terms & scores
  { id: "term-curb65", pattern: /\bCURB[\s-]?65\b/gi, spokenEn: "CURB sixty-five", spokenAr: "CURB sixty-five", category: "acronym_spoken" },
  { id: "term-crb65", pattern: /\bCRB[\s-]?65\b/gi, spokenEn: "C R B sixty-five", spokenAr: "C R B sixty-five", category: "acronym_spoken" },
  { id: "term-cxr", pattern: /\bCXR\b/g, spokenEn: "chest X-ray", spokenAr: "chest X-ray", category: "acronym_spoken" },
  { id: "term-hba1c", pattern: /\bHbA1c\b/g, spokenEn: "hemoglobin A 1 C", spokenAr: "hemoglobin A 1 C", category: "acronym_spoken" },

  // Spelled-out unambiguous medical acronyms (ambiguous abbreviations like MS, CA, PT, RA intentionally excluded)
  { id: "acr-pao2", pattern: /\bPaO[2₂]\b/gi, spokenEn: "P a O 2", spokenAr: "P a O 2", category: "acronym_spelled" },
  { id: "acr-spo2", pattern: /\bSpO[2₂]\b/gi, spokenEn: "S p O 2", spokenAr: "S p O 2", category: "acronym_spelled" },
  { id: "acr-paco2", pattern: /\bPaCO[2₂]\b/gi, spokenEn: "P a C O 2", spokenAr: "P a C O 2", category: "acronym_spelled" },
  { id: "acr-fio2", pattern: /\bFiO[2₂]\b/gi, spokenEn: "F i O 2", spokenAr: "F i O 2", category: "acronym_spelled" },
  { id: "acr-map", pattern: /\bMAP\b/g, spokenEn: "M A P", spokenAr: "M A P", category: "acronym_spelled" },
  { id: "acr-sbp", pattern: /\bSBP\b/g, spokenEn: "S B P", spokenAr: "S B P", category: "acronym_spelled" },
  { id: "acr-dbp", pattern: /\bDBP\b/g, spokenEn: "D B P", spokenAr: "D B P", category: "acronym_spelled" },
  { id: "acr-nstemi", pattern: /\bNSTEMI\b/g, spokenEn: "N-STEMI", spokenAr: "N-STEMI", category: "acronym_spoken" },
  { id: "acr-stemi", pattern: /\bSTEMI\b/g, spokenEn: "STEMI", spokenAr: "STEMI", category: "acronym_spoken" },
  { id: "acr-aki", pattern: /\bAKI\b/g, spokenEn: "A K I", spokenAr: "A K I", category: "acronym_spelled" },
  { id: "acr-ckd", pattern: /\bCKD\b/g, spokenEn: "C K D", spokenAr: "C K D", category: "acronym_spelled" },
  { id: "acr-egfr", pattern: /\beGFR\b/g, spokenEn: "e G F R", spokenAr: "e G F R", category: "acronym_spelled" },
  { id: "acr-wbc", pattern: /\bWBC\b/g, spokenEn: "W B C", spokenAr: "W B C", category: "acronym_spelled" },
  { id: "acr-bnp", pattern: /\bBNP\b/g, spokenEn: "B N P", spokenAr: "B N P", category: "acronym_spelled" },
  { id: "acr-tsh", pattern: /\bTSH\b/g, spokenEn: "T S H", spokenAr: "T S H", category: "acronym_spelled" },
  { id: "acr-amts", pattern: /\bAMTS\b/g, spokenEn: "A M T S", spokenAr: "A M T S", category: "acronym_spelled" },
  { id: "acr-abg", pattern: /\bABG\b/g, spokenEn: "A B G", spokenAr: "A B G", category: "acronym_spelled" },
  { id: "acr-crp", pattern: /\bCRP\b/g, spokenEn: "C R P", spokenAr: "C R P", category: "acronym_spelled" },
  { id: "acr-cap", pattern: /\bCAP\b/g, spokenEn: "C A P", spokenAr: "C A P", category: "acronym_spelled" },
  { id: "acr-hap", pattern: /\bHAP\b/g, spokenEn: "H A P", spokenAr: "H A P", category: "acronym_spelled" },
  { id: "acr-vap", pattern: /\bVAP\b/g, spokenEn: "V A P", spokenAr: "V A P", category: "acronym_spelled" },
  { id: "acr-mrsa", pattern: /\bMRSA\b/g, spokenEn: "M R S A", spokenAr: "M R S A", category: "acronym_spelled" },
  { id: "acr-icu", pattern: /\bICU\b/g, spokenEn: "I C U", spokenAr: "I C U", category: "acronym_spelled" },
  { id: "acr-iv", pattern: /\bIV\b/g, spokenEn: "I V", spokenAr: "I V", category: "acronym_spelled" },
  { id: "acr-im", pattern: /\bIM\b/g, spokenEn: "I M", spokenAr: "I M", category: "acronym_spelled" },
  { id: "acr-po", pattern: /\bPO\b/g, spokenEn: "P O", spokenAr: "P O", category: "acronym_spelled" },
  { id: "acr-ct", pattern: /\bCT\b/g, spokenEn: "C T", spokenAr: "C T", category: "acronym_spelled" },
  { id: "acr-mri", pattern: /\bMRI\b/g, spokenEn: "M R I", spokenAr: "M R I", category: "acronym_spelled" },
  { id: "acr-ecg", pattern: /\bECG\b/g, spokenEn: "E C G", spokenAr: "E C G", category: "acronym_spelled" },
  { id: "acr-ekg", pattern: /\bEKG\b/g, spokenEn: "E K G", spokenAr: "E K G", category: "acronym_spelled" },
  { id: "acr-cbc", pattern: /\bCBC\b/g, spokenEn: "C B C", spokenAr: "C B C", category: "acronym_spelled" },
  { id: "acr-bun", pattern: /\bBUN\b/g, spokenEn: "B U N", spokenAr: "B U N", category: "acronym_spelled" },
  { id: "acr-gfr", pattern: /\bGFR\b/g, spokenEn: "G F R", spokenAr: "G F R", category: "acronym_spelled" },
  { id: "acr-esr", pattern: /\bESR\b/g, spokenEn: "E S R", spokenAr: "E S R", category: "acronym_spelled" },
  { id: "acr-bp", pattern: /\bBP\b/g, spokenEn: "B P", spokenAr: "B P", category: "acronym_spelled" },
  { id: "acr-hr", pattern: /\bHR\b/g, spokenEn: "H R", spokenAr: "H R", category: "acronym_spelled" },
  { id: "acr-rr", pattern: /\bRR\b/g, spokenEn: "R R", spokenAr: "R R", category: "acronym_spelled" },
  { id: "acr-dka", pattern: /\bDKA\b/g, spokenEn: "D K A", spokenAr: "D K A", category: "acronym_spelled" },
  { id: "acr-hhs", pattern: /\bHHS\b/g, spokenEn: "H H S", spokenAr: "H H S", category: "acronym_spelled" },
  { id: "acr-copd", pattern: /\bCOPD\b/g, spokenEn: "C O P D", spokenAr: "C O P D", category: "acronym_spelled" },
  { id: "acr-pe", pattern: /\bPE\b/g, spokenEn: "P E", spokenAr: "P E", category: "acronym_spelled" },
  { id: "acr-dvt", pattern: /\bDVT\b/g, spokenEn: "D V T", spokenAr: "D V T", category: "acronym_spelled" },

  // Units
  { id: "unit-mgdl", pattern: /\bmg\/dL\b/gi, spokenEn: "milligrams per deciliter", spokenAr: "milligrams per deciliter", category: "unit" },
  { id: "unit-mgl", pattern: /\bmg\/L\b/gi, spokenEn: "milligrams per liter", spokenAr: "milligrams per liter", category: "unit" },
  { id: "unit-mmoll", pattern: /\bmmol\/L\b/gi, spokenEn: "millimoles per liter", spokenAr: "millimoles per liter", category: "unit" },
  { id: "unit-meql", pattern: /\bmEq\/L\b/gi, spokenEn: "milliequivalents per liter", spokenAr: "milliequivalents per liter", category: "unit" },
  { id: "unit-mmhg", pattern: /\bmmHg\b/gi, spokenEn: "millimeters of mercury", spokenAr: "millimeters of mercury", category: "unit" },
  { id: "unit-lmin", pattern: /\bL\/min\b/gi, spokenEn: "liters per minute", spokenAr: "liters per minute", category: "unit" },
  { id: "unit-mlkg", pattern: /\bmL\/kg\b/gi, spokenEn: "milliliters per kilogram", spokenAr: "milliliters per kilogram", category: "unit" },
  { id: "unit-mgkgday", pattern: /\bmg\/kg\/day\b/gi, spokenEn: "milligrams per kilogram per day", spokenAr: "milligrams per kilogram per day", category: "unit" },
  { id: "unit-bpm", pattern: /\bbpm\b/gi, spokenEn: "beats per minute", spokenAr: "beats per minute", category: "unit" },
  { id: "unit-degc", pattern: /°C\b/g, spokenEn: "degrees Celsius", spokenAr: "degrees Celsius", category: "unit" },
];

export interface NormalizedSpeechResult {
  displayText: string;
  spokenText: string;
  normalizationVersion: number;
  appliedRuleIds: string[];
  preservedNumbers: string[];
  preservedNegations: string[];
  spokenToDisplayIndex: number[];
}

const CONTROL_TAG_RE = /\[(?:LECTURE_INTERRUPT|SILENT CONTEXT UPDATE|DIRECTOR_CUE|CHECKPOINT)[^\]]*\]/gi;
const MARKDOWN_SYNTAX_RE = /[*_`#]+|^\s*-{3,}\s*$|\|/gm;
const NUMBER_TOKEN_RE = /\d+(?:\.\d+)?(?:\s*[–-]\s*\d+(?:\.\d+)?)?/g;
const NEGATION_TOKEN_RE =
  /\b(?:no|not|never|without|avoid|except|unless|contraindicated)\b|(?:^|\s)(مش|لا|بدون|أوعى|إلا)(?=\s|$)/gi;

function applyRuleWithMapping(
  text: string,
  indexMap: number[],
  rule: PronunciationRule,
  replacement: string
): { text: string; indexMap: number[]; applied: boolean } {
  const re = new RegExp(rule.pattern.source, rule.pattern.flags);
  let applied = false;
  let lastEnd = 0;
  let out = "";
  const nextMap: number[] = [];

  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0;
    const matchStr = m[0];
    const end = start + matchStr.length;
    applied = true;

    out += text.slice(lastEnd, start);
    for (let i = lastEnd; i < start; i++) {
      nextMap.push(indexMap[i] ?? 0);
    }

    const originIdx = indexMap[start] ?? 0;
    const expanded = replacement.replace(/\$(\d+)/g, (_, gIdx) => m[Number(gIdx)] ?? "");
    out += expanded;
    for (let j = 0; j < expanded.length; j++) {
      nextMap.push(originIdx);
    }
    lastEnd = end;
  }

  if (!applied) return { text, indexMap, applied: false };

  out += text.slice(lastEnd);
  for (let i = lastEnd; i < text.length; i++) {
    nextMap.push(indexMap[i] ?? Math.max(0, indexMap[indexMap.length - 1] ?? 0));
  }
  return { text: out, indexMap: nextMap, applied: true };
}

function stripWithMapping(
  text: string,
  indexMap: number[],
  pattern: RegExp,
  replaceWithSpace: boolean
): { text: string; indexMap: number[] } {
  const re = new RegExp(pattern.source, pattern.flags);
  let lastEnd = 0;
  let out = "";
  const nextMap: number[] = [];
  let matched = false;

  for (const m of text.matchAll(re)) {
    matched = true;
    const start = m.index ?? 0;
    const end = start + m[0].length;
    out += text.slice(lastEnd, start);
    for (let i = lastEnd; i < start; i++) nextMap.push(indexMap[i] ?? 0);
    if (replaceWithSpace) {
      out += " ";
      nextMap.push(indexMap[start] ?? 0);
    }
    lastEnd = end;
  }
  if (!matched) return { text, indexMap };
  out += text.slice(lastEnd);
  for (let i = lastEnd; i < text.length; i++) nextMap.push(indexMap[i] ?? 0);
  return { text: out, indexMap: nextMap };
}

function collapseWhitespaceWithMapping(
  text: string,
  indexMap: number[]
): { text: string; indexMap: number[] } {
  let out = "";
  const nextMap: number[] = [];
  let prevSpace = true;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      if (!prevSpace) {
        out += " ";
        nextMap.push(indexMap[i] ?? 0);
        prevSpace = true;
      }
      continue;
    }
    out += ch;
    nextMap.push(indexMap[i] ?? 0);
    prevSpace = false;
  }

  while (out.endsWith(" ")) {
    out = out.slice(0, -1);
    nextMap.pop();
  }

  return { text: out, indexMap: nextMap };
}

export function normalizeSpeechWithProvenance(
  raw: string,
  language: StudyLanguage,
  arabicDialect: ArabicDialect = "egyptian"
): NormalizedSpeechResult {
  const displayText = raw;
  const initMap: number[] = Array.from({ length: raw.length }, (_, i) => i);

  // Strip control tags first, then Markdown syntax / table pipes
  const noTags = stripWithMapping(raw, initMap, CONTROL_TAG_RE, true);
  const noMd = stripWithMapping(noTags.text, noTags.indexMap, MARKDOWN_SYNTAX_RE, false);

  let workingText = noMd.text;
  let workingMap = noMd.indexMap;
  const appliedRuleIds: string[] = [];
  const isArabic = language === "ar" || language === "mixed";
  const isMsa = isArabic && arabicDialect === "msa";

  for (const rule of MEDICAL_PRONUNCIATION_RULES) {
    const replacement = isMsa
      ? (rule.spokenMsa ?? rule.spokenAr)
      : isArabic
        ? rule.spokenAr
        : rule.spokenEn;
    const res = applyRuleWithMapping(workingText, workingMap, rule, replacement);
    if (res.applied) {
      workingText = res.text;
      workingMap = res.indexMap;
      appliedRuleIds.push(rule.id);
    }
  }

  const collapsed = collapseWhitespaceWithMapping(workingText, workingMap);
  const preservedNumbers = Array.from(displayText.matchAll(NUMBER_TOKEN_RE)).map((m) => m[0]);
  const preservedNegations = Array.from(displayText.matchAll(NEGATION_TOKEN_RE)).map(
    (m) => (m[1] || m[0]).trim()
  );

  return {
    displayText,
    spokenText: collapsed.text,
    normalizationVersion: SPEECH_NORMALIZATION_VERSION,
    appliedRuleIds,
    preservedNumbers,
    preservedNegations,
    spokenToDisplayIndex: collapsed.indexMap,
  };
}

const HEADING_ANNOUNCE_RE =
  /^\s*(?:(?:beat|slide|section|part|step|chapter)\s+\d+\s*[:.\-–—]\s*|(?:الـ?\s*)?(?:شريحة|جزء|فقرة|قسم)\s+\d+\s*[:.\-–—]\s*)/i;

const ROGUE_GREETING_RE =
  /^\s*(?:أهلا(?:ً)?(?:\s+بيك[مو]?|\s+يا\s+شباب|\s+يا\s+دكاترة|\s+يا\s+دكتور)?|اهلا(?:ً)?(?:\s+بيك[مو]?)?|مرحبا(?:ً)?|السلام\s+عليكم|welcome\s+(?:back\s+)?(?:everyone|to)|hello\s+everyone|hi\s+everyone|good\s+(?:morning|afternoon|evening)(?:\s+everyone)?)[!.,،؟\s]*/i;

const FAKE_PRAISE_RE =
  /^\s*(?:ممتاز[!.,،؟\s]*|برافو[!.,،؟\s]*|أحسنت[!.,،؟\s]*|عظيم[!.,،؟\s]*|إجابة\s+ممتازة[!.,،؟\s]*|هايل[!.,،؟\s]*|أكيد\s+لأ[!.,،؟\s]*|بالظبط[!.,،؟\s]*|great\s+job[!.,\s]*|exactly[!.,\s]*|spot\s+on[!.,\s]*|brilliant[!.,\s]*|correct[!.,\s]*|well\s+done[!.,\s]*)+/i;

const PREMATURE_OUTRO_RE =
  /(?:now\s+you['’]?re\s+ready\s+to\s+handle\s+any\s+case[^.!?]*[.!?]?|that\s+wraps\s+up\s+(?:our|today['’]?s)\s+lecture[^.!?]*[.!?]?|كده\s+إحنا\s+خلصنا\s+المحاضرة[^.!?؟]*[.!?؟]?)\s*$/i;

const REPETITIVE_IMAGINE_OPENER_RE =
  /^\s*(?:(?:now\s+)?(?:just\s+)?(?:let['’]?s\s+)?(?:imagine|picture)(?:\s+this|\s+that|\s+a|\s+for\s+a\s+moment)?\s*[:.,—–-]?\s*|(?:تخيل|تصور)(?:(?:\s+معايا|\s+معي|\s+كذا|\s+كده))?\s*[:.,،—–-]?\s*|تَخَيَّلْ\s+)/i;

export function stripLecturerBoilerplate(
  text: string,
  opts: { sectionIndex: number; isFinalBeat: boolean; afterCheckIn?: boolean }
): string {
  let out = text.replace(CONTROL_TAG_RE, " ").trim();
  if (!out) return out;

  // Remove announced slide/beat labels at opening
  const withoutHeading = out.replace(HEADING_ANNOUNCE_RE, "").trim();
  if (withoutHeading.length >= 12) out = withoutHeading;

  // Beat 2+: never re-greet the student
  if (opts.sectionIndex > 0 && ROGUE_GREETING_RE.test(out)) {
    const stripped = out.replace(ROGUE_GREETING_RE, "").trim();
    if (stripped.length >= 12) out = stripped;
  }

  // Beat 2+: trim repetitive "Imagine this / Picture this / تخيل معايا" stock openers
  if (opts.sectionIndex > 0 && REPETITIVE_IMAGINE_OPENER_RE.test(out)) {
    const stripped = out.replace(REPETITIVE_IMAGINE_OPENER_RE, "").trim();
    if (stripped.length >= 18) {
      out = stripped.charAt(0).toUpperCase() + stripped.slice(1);
    }
  }

  // Immediately after a Socratic check-in: never assume/praise an unverified answer
  if (opts.afterCheckIn && FAKE_PRAISE_RE.test(out)) {
    const stripped = out.replace(FAKE_PRAISE_RE, "").trim();
    if (stripped.length >= 12) out = stripped;
  }

  // Non-final beats: remove premature closing outros
  if (!opts.isFinalBeat && PREMATURE_OUTRO_RE.test(out)) {
    const stripped = out.replace(PREMATURE_OUTRO_RE, "").trim();
    if (stripped.length >= 12) out = stripped;
  }

  return out.replace(/\s+/g, " ").trim();
}
