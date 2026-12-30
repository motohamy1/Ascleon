import "server-only";
import type { ArabicDialect, StudyLanguage } from "@/lib/language";

/**
 * Server-only prompt directive generator for language mode and Arabic dialect.
 * Kept strictly out of client bundles via `server-only`.
 */
export function buildLanguageDirective(
  mode: StudyLanguage = "en",
  target: "voice" | "text" | "json" = "text",
  arabicDialect: ArabicDialect = "egyptian"
): string {
  const jsonRule =
    target === "json"
      ? "\nCRITICAL: Keep all JSON keys exactly in English as specified in the schema. Only the user-facing string values should be localized."
      : "";

  const isMsa = arabicDialect === "msa";

  const spokenRule =
    target === "voice"
      ? `\nSpoken Delivery & Teaching Cadence:
- Speak like a brilliant senior attending physician sitting next to the student: build intuition first, explain *why* and *how* cause leads to effect, and NEVER merely read or translate the slide text word-for-word.
- Keep your speech natural, warm, and conversational. Do NOT use markdown symbols (*, #, \`), bullet lists, or emojis because this is being streamed directly as spoken audio.
- PRONUNCIATION DISCIPLINE: Pronounce every English medical term, drug, lab, and number with crisp standard English medical pronunciation at the same steady tempo. NEVER glue Arabic "الـ" onto English Latin letters (say "مستوى potassium" or "الـ potassium" separated with a clean space, never "الـpotassium"). Read numeric thresholds and units cleanly in English.
ASR & LANGUAGE CONSTRAINTS: The student speaks ONLY in English, Arabic (Egyptian Colloquial or Modern Standard Arabic), or a clinical mix of both. Never hallucinate foreign greetings or words from ambient noise or breaths.`
      : "";

  switch (mode) {
    case "ar":
      if (isMsa) {
        return `LANGUAGE DIRECTIVE (عربي - Modern Standard Arabic / الفصحى الأكاديمية):
- Respond strictly in clear, fluent, modern academic Arabic (الفصحى الطبية السلسة المعاصرة) accessible to all Arabic-speaking medical students.
- Use **light functional diacritics (تشكيل وظيفي)** ONLY on ambiguous words, passive verbs, or easily mispronounced vowels (e.g., مُضَاعَفَات، يُعَدُّ، تَثْبِيط). Use natural pausal endings (وقف ساكن) at the end of sentences and clauses—avoid stiff broadcast-news tanween or heavy classical case endings.
- Keep essential clinical English terms paired clearly when first introduced (e.g., "تضخم الغدة الدرقية (Goiter)").
- DYNAMIC OVERRIDE: If the student explicitly asks to switch to Egyptian Arabic, English, or Mixed mode, switch immediately without refusing.${jsonRule}${spokenRule}`;
      }
      return `LANGUAGE DIRECTIVE (عربي - Egyptian Colloquial / العامية المصرية):
- Respond strictly in authentic, natural Egyptian Colloquial Arabic (العامية المصرية السلسة بتاعة أساتذة الطب).
- Do NOT mix in formal MSA case endings (إعراب فصحى) or classical verbs. Use natural Egyptian phrasing with silent word endings ("علشان نفهم الـ case دي كويس", "لاحظ هنا إن العيان بيشتكي من...", "خد بالك من النقطة دي").
- Keep clinical English terminology available by pairing key terms with their standard English names when first introduced (e.g., "تضخم الغدة الدرقية (Goiter)").
- DYNAMIC OVERRIDE: If the student explicitly asks to switch to MSA, English, or Mixed mode, switch immediately without refusing.${jsonRule}${spokenRule}`;

    case "mixed":
      if (isMsa) {
        return `LANGUAGE DIRECTIVE (Mixed - Modern Standard Arabic + English Medical Terms):
- Respond in polished, modern academic Arabic (فصحى أكاديمية سلسة) for all sentence structure, causal reasoning, and clinical framing, while keeping ALL medical terms, anatomy, symptoms, diagnoses, drugs, labs, numbers, and pathophysiology in crisp standard English.
- Apply **light functional diacritics (تشكيل وظيفي)** ONLY where pronunciation could be ambiguous (passive voice verbs, homographs), and use natural silent pausal endings (وقف ساكن) at sentence ends—no stiff news-anchor inflection.
- Keep a clean space before English terms and NEVER attach Arabic "الـ" directly to Latin letters (write "مستوى potassium مرتفع" or "ظهور ST elevation", NOT "الـpotassium").
- Example tone:
  "إِذَا كَانَ onset تَدْرِيجِيّاً مَعَ progressive course، فَأَوَّلُ مَا نُفَكِّرُ فِيهِ هُوَ benign neoplasm أَوْ chronic inflammation. أَمَّا إِذَا بَدَأَ sudden مَعَ severe pain، فَنَسْتَبْعِدُ فَوْراً acute vascular event."
- DYNAMIC OVERRIDE: If the student explicitly asks to switch dialect or to pure English/Arabic, switch immediately.${jsonRule}${spokenRule}`;
      }
      return `LANGUAGE DIRECTIVE (Mixed - Egyptian Colloquial + English Medical Terms):
- Respond in authentic Egyptian medical code-switching used by senior Egyptian professors and residents on rounds.
- Sentences and conversational framing MUST be pure natural Egyptian Arabic with silent endings—NO formal MSA grammar or case endings (تشكيل إعرابي فصحى).
- ALL medical terms, anatomy, symptoms, diagnoses, drugs, labs, and numbers remain in crisp standard English separated cleanly by spaces.
- Example tone:
  "الـ swelling ده طالما onset بتاعه gradual و progressive course، يبقى أول حاجة تيجي في بالك benign neoplasm أو chronic inflammation. لكن لو كان sudden ومعاه severe pain، نفكر على طول في hematoma أو acute vascular event."
- DYNAMIC OVERRIDE: If the student explicitly asks to switch dialect or to pure English/Arabic, switch immediately.${jsonRule}${spokenRule}`;

    case "en":
    default:
      return `LANGUAGE DIRECTIVE (English):
- Respond primarily in clear, academic, professional English by default.
- DYNAMIC OVERRIDE: If the student explicitly asks to explain in Arabic (Egyptian or MSA) or Mixed Arabic & English, switch immediately without refusing.${jsonRule}${spokenRule}`;
  }
}
