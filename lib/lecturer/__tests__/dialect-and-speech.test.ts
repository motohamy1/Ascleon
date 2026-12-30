import { describe, expect, it } from "vitest";
import {
  buildBilingualLanguageDirective,
  getProfessorSpeechStyle,
  needsBilingualRewrite,
  validateMixedModeContent,
} from "@/lib/lecturer/professor-voices";
import { normalizeSpeechWithProvenance } from "@/lib/lecturer/professor/speech";

/**
 * Failure modes verified before writing tests:
 * 1. MSA Mix falsely rejected by Egyptian-only MSA calque detector.
 * 2. Egyptian Mix silently accepting formal MSA calques or missing English separation.
 * 3. Numeric ranges (20–100), ions (K+/Na+), % signs, arrows (->), or glued "الـpotassium"
 *    passed raw to TTS instead of dialect-aware spoken forms.
 * 4. Speech style returning Egyptian colloquial prompt when user selected MSA.
 */
describe("Arabic dialect separation & pronunciation normalization", () => {
  it("keeps Egyptian and MSA Mix contracts distinct and uses dialect-aware speech styles", () => {
    const egDir = buildBilingualLanguageDirective("mixed", "egyptian");
    const msaDir = buildBilingualLanguageDirective("mixed", "msa");

    expect(egDir).toContain("EGYPTIAN COLLOQUIAL MIX");
    expect(msaDir).toContain("MODERN STANDARD ARABIC MIX");
    expect(msaDir).toContain("تشكيل وظيفي");

    expect(getProfessorSpeechStyle("mixed", "Charon", "egyptian")).toContain("Egyptian Colloquial");
    expect(getProfessorSpeechStyle("mixed", "Charon", "msa")).toContain("الفصحى الطبية");
  });

  it("rejects MSA medical calques in Egyptian Mix but allows them in MSA Mix", () => {
    const msaSample =
      "هنا نتكلم عن فشل القلب الاحتقاني مع ارتفاع troponin وتخطيط كهربية القلب في الطوارئ.";

    expect(needsBilingualRewrite(msaSample, "mixed", "egyptian")).toBe(true);
    expect(needsBilingualRewrite(msaSample, "mixed", "msa")).toBe(false);

    expect(
      validateMixedModeContent({
        narration: msaSample,
        language: "mixed",
        arabicDialect: "egyptian",
      }).valid
    ).toBe(false);
    expect(
      validateMixedModeContent({
        narration: msaSample,
        language: "mixed",
        arabicDialect: "msa",
      }).valid
    ).toBe(true);
  });

  it("normalizes symbols, ranges, ions, percentages, and glued الـ across dialects", () => {
    const raw = "الـK+ > 5.5 mmol/L مع CRP 20–100 mg/L و 1st-line علاج -> تحسن 85% في SpO2";

    const eg = normalizeSpeechWithProvenance(raw, "mixed", "egyptian").spokenText;
    const msa = normalizeSpeechWithProvenance(raw, "mixed", "msa").spokenText;

    expect(eg).toContain("الـ potassium");
    expect(eg).toContain("أكتر من");
    expect(eg).toContain("من 20 لـ 100");
    expect(eg).toContain("first-line");
    expect(eg).toContain("، وده بيؤدي لـ ");
    expect(eg).toContain("85 percent");

    expect(msa).not.toContain("الـ potassium");
    expect(msa).toContain("potassium");
    expect(msa).toContain("أَكْبَرَ مِنْ");
    expect(msa).toContain("مِنْ 20 إِلَى 100");
    expect(msa).toContain("، مِمَّا يُؤَدِّي إِلَى ");
    expect(msa).toContain("millimoles per liter");
  });
});
