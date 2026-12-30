import { describe, expect, it } from "vitest";
import {
  collectSectionClaimSurfaces,
  deriveSectionClaimsAndEvidence,
  sanitizeSectionWithClaimGuard,
  validateTeachingClaims,
} from "@/lib/lecturer/professor/claims";
import {
  normalizeEvidenceText,
  resolveCueEvidenceAnchors,
  resolveEvidenceInScopedPages,
} from "@/lib/lecturer/professor/evidence";
import {
  DEFAULT_PROFESSOR_FLAGS,
  resolveProfessorFeatureFlags,
} from "@/lib/lecturer/professor/flags";
import type {
  LectureSectionSpec,
  ProfessorClaim,
  ProfessorEvidenceAnchor,
} from "@/types/lecturer";

describe("T1: Claim Integrity, Qualifier Quarantine & Evidence Resolution", () => {
  it("defaults all professor feature flags to false and supports independent overrides", () => {
    expect(DEFAULT_PROFESSOR_FLAGS).toEqual({
      professorStage: false,
      professorVoiceV2: false,
      professorPreciseTiming: false,
      professorRigV2: false,
    });
    const resolved = resolveProfessorFeatureFlags({ professorStage: true });
    expect(resolved.professorStage).toBe(true);
    expect(resolved.professorVoiceV2).toBe(false);
    expect(resolved.professorPreciseTiming).toBe(false);
    expect(resolved.professorRigV2).toBe(false);
  });

  it("passes a valid contrast with verified evidence and preserved qualifiers", () => {
    const evidence: ProfessorEvidenceAnchor[] = [
      {
        id: "ev-1",
        physicalPageIndex: 12,
        quote: "Add vancomycin only if MRSA risk factors are present.",
        status: "verified",
      },
    ];
    const claims: ProfessorClaim[] = [
      {
        id: "claim-mrsa",
        subject: "MRSA coverage",
        relation: "qualifies",
        statement: "Add MRSA coverage only if prior MRSA risk factors are present.",
        qualifiers: ["only if MRSA risk factors"],
        evidenceIds: ["ev-1"],
      },
    ];

    const report = validateTeachingClaims({
      claims,
      evidence,
      surfaces: [
        {
          surface: "spoken",
          id: "spoken-0",
          text: "For MRSA coverage, add vancomycin only if MRSA risk factors are present.",
          claimIds: ["claim-mrsa"],
        },
        {
          surface: "board",
          id: "board-0-op-1",
          text: "MRSA coverage: only if MRSA risk factors present",
          claimIds: ["claim-mrsa"],
        },
      ],
    });

    expect(report.status).toBe("verified");
    expect(report.conflicts).toHaveLength(0);
    expect(report.quarantinedClaimIds.size).toBe(0);
    expect(report.requiresSpokenRegeneration).toBe(false);
  });

  it("quarantines dropped qualifier/exception (mandatory MRSA negative fixture) across dependent quiz & recap", () => {
    const evidence: ProfessorEvidenceAnchor[] = [
      {
        id: "ev-12",
        physicalPageIndex: 12,
        quote: "Empiric MRSA coverage is recommended only if MRSA risk factors are suspected, except in mild outpatient illness.",
        status: "verified",
      },
    ];
    const claims: ProfessorClaim[] = [
      {
        id: "claim-mrsa-cond",
        subject: "Empiric MRSA coverage",
        relation: "qualifies",
        statement: "Use empiric MRSA coverage only if MRSA risk factors are suspected, except mild outpatient illness.",
        qualifiers: ["MRSA risk factors"],
        exception: "except mild outpatient illness",
        evidenceIds: ["ev-12"],
      },
    ];

    const section: LectureSectionSpec = {
      sectionIndex: 0,
      title: "Empiric Coverage Comparison",
      clinicalPhase: "management",
      pageAnchor: 12,
      narrationScript: "Always start empiric MRSA coverage for every pneumonia patient.",
      explanationCard: {
        summary: "Give empiric MRSA coverage to all hospitalized patients.",
        bullets: ["Vancomycin is required routinely"],
      },
      boardOps: [
        { t: "title", text: "Empiric Coverage" },
        { t: "write", text: "Empiric MRSA coverage for all cases" },
      ],
      thoughtWidget: {
        label: "Exam Tip",
        insight: "Empiric MRSA coverage first-line for everyone",
        tone: "pearl",
      },
      quizSpec: {
        question: "Which patient needs empiric MRSA coverage?",
        options: ["Every patient", "Only no antibiotics"],
        correctIndex: 0,
        rationale: "Blanket empiric MRSA coverage is standard.",
      },
      professorClaims: claims,
      professorEvidence: evidence,
      highYieldSuggestions: [],
    };

    const report = validateTeachingClaims({
      claims,
      evidence,
      surfaces: collectSectionClaimSurfaces(section),
    });

    expect(report.status).toBe("quarantined");
    expect(report.quarantinedClaimIds.has("claim-mrsa-cond")).toBe(true);
    expect(report.requiresSpokenRegeneration).toBe(true);
    expect(report.conflicts.some((c) => c.code === "dropped_qualifier")).toBe(true);
    expect(report.conflicts.some((c) => c.code === "dropped_exception")).toBe(true);

    const sanitized = sanitizeSectionWithClaimGuard(section, report);
    expect(sanitized.quizSpec).toBeUndefined();
    expect(sanitized.thoughtWidget).toBeUndefined();
    expect(sanitized.explanationCard.summary).toContain("quarantined");
    expect(JSON.stringify(sanitized.boardOps)).toContain("quarantined");
  });

  it("detects negation polarity flips and collapsed slash-separated alternatives", () => {
    const evidence: ProfessorEvidenceAnchor[] = [
      { id: "ev-1", physicalPageIndex: 5, quote: "Avoid insulin if K+ < 3.3 mEq/L.", status: "verified" },
      { id: "ev-2", physicalPageIndex: 6, quote: "Penicillin allergy: macrolide; otherwise beta-lactam.", status: "verified" },
    ];
    const claims: ProfessorClaim[] = [
      {
        id: "c-neg",
        subject: "Insulin initiation",
        relation: "contraindicates",
        statement: "Avoid insulin initiation when serum K+ < 3.3 mEq/L.",
        qualifiers: ["K+ < 3.3"],
        negation: true,
        evidenceIds: ["ev-1"],
      },
      {
        id: "c-alt",
        subject: "First-line regimen",
        relation: "alternative",
        statement: "Choose beta-lactam for non-allergic patients and macrolide for penicillin-allergic patients.",
        qualifiers: [],
        alternatives: [
          { condition: "non-allergic patient", outcome: "beta-lactam" },
          { condition: "penicillin allergy", outcome: "macrolide" },
        ],
        evidenceIds: ["ev-2"],
      },
    ];

    const report = validateTeachingClaims({
      claims,
      evidence,
      surfaces: [
        {
          surface: "board",
          id: "board-neg",
          text: "Insulin initiation: start immediately regardless of labs",
          claimIds: ["c-neg"],
        },
        {
          surface: "recap",
          id: "recap-alt",
          text: "First-line regimen: beta-lactam / macrolide",
          claimIds: ["c-alt"],
        },
      ],
    });

    expect(report.conflicts.some((c) => c.code === "negation_polarity_flip")).toBe(true);
    expect(report.conflicts.some((c) => c.code === "collapsed_alternatives")).toBe(true);
    expect(report.quarantinedClaimIds.has("c-neg")).toBe(true);
    expect(report.quarantinedClaimIds.has("c-alt")).toBe(true);
  });

  it("resolves evidence strictly inside scope and refuses ambiguous/out-of-scope/empty jumps", () => {
    const pages = [
      {
        physicalPageIndex: 10,
        displayedPageLabel: "10",
        printedPage: "88",
        text: "Start fluid resuscitation before vasopressors. Target MAP >= 65 mmHg.",
      },
      {
        physicalPageIndex: 11,
        displayedPageLabel: "11",
        printedPage: "89",
        text: "Repeated phrase in summary. Target MAP >= 65 mmHg.",
      },
    ];

    // Preserves inequalities and Arabic diacritics stripping
    expect(normalizeEvidenceText("Target  MAP ≥ 65  mmHg")).toBe("target map ≥ 65 mmhg");
    expect(normalizeEvidenceText("أَلَا تَبْدَأْ")).toBe("الا تبدا");

    // 1. Unique match -> verified with distinct page label vs printedPage
    const exact = resolveEvidenceInScopedPages({
      quote: "fluid resuscitation before vasopressors",
      scope: { startPage: 10, endPage: 12 },
      pages,
    });
    expect(exact.status).toBe("verified");
    expect(exact.allowAutoJump).toBe(true);
    expect(exact.allowHighlight).toBe(true);
    expect(exact.anchor?.physicalPageIndex).toBe(10);
    expect(exact.anchor?.printedPage).toBe("88");

    // 2. Identical quote on 2 pages without context -> ambiguous, NO auto-jump
    const ambiguous = resolveEvidenceInScopedPages({
      quote: "Target MAP >= 65 mmHg",
      scope: { startPage: 10, endPage: 12 },
      pages,
    });
    expect(ambiguous.status).toBe("ambiguous");
    expect(ambiguous.allowAutoJump).toBe(false);
    expect(ambiguous.allowHighlight).toBe(false);
    expect(ambiguous.candidatePages).toEqual([10, 11]);

    // 3. Disambiguated by local context -> verified
    const disambig = resolveEvidenceInScopedPages({
      quote: "Target MAP >= 65 mmHg",
      contextBefore: "before vasopressors",
      scope: { startPage: 10, endPage: 12 },
      pages,
    });
    expect(disambig.status).toBe("verified");
    expect(disambig.anchor?.physicalPageIndex).toBe(10);

    // 4. Out-of-scope preferredPage -> never clamped to nearby page
    const outOfScope = resolveEvidenceInScopedPages({
      quote: "Target MAP >= 65 mmHg",
      preferredPage: 99,
      scope: { startPage: 10, endPage: 12 },
      pages,
    });
    expect(outOfScope.status).toBe("unverified");
    expect(outOfScope.allowAutoJump).toBe(false);
    expect(outOfScope.reason).toBe("out_of_scope_citation");

    // 5. Scanned/empty pages -> unverified, no jump
    const scanned = resolveEvidenceInScopedPages({
      quote: "Target MAP >= 65 mmHg",
      scope: { startPage: 10, endPage: 12 },
      pages: [{ physicalPageIndex: 10, text: "   " }],
    });
    expect(scanned.status).toBe("unverified");
    expect(scanned.allowAutoJump).toBe(false);
    expect(scanned.reason).toBe("no_extractable_text");

    // 6. Cue helper supports pdfQuote fallback
    const cueRes = resolveCueEvidenceAnchors(
      {
        id: "c-1",
        spokenText: "Check MAP.",
        stageMode: "board_mode",
        gesture: "point_board",
        pdfQuote: "fluid resuscitation before vasopressors",
        startMs: 0,
        endMs: 2000,
      },
      undefined,
      pages,
      { startPage: 10, endPage: 12 }
    );
    expect(cueRes).toHaveLength(1);
    expect(cueRes[0].status).toBe("verified");
  });

  it("keeps legacy sections without professorClaims readable without crashing", () => {
    const legacySection: LectureSectionSpec = {
      sectionIndex: 0,
      title: "Legacy Beat",
      clinicalPhase: "mechanism",
      pageAnchor: 3,
      narrationScript: "Legacy narration",
      explanationCard: { summary: "Legacy summary", bullets: ["One"] },
      boardOps: [{ t: "title", text: "Legacy Beat" }],
      highYieldSuggestions: [],
    };
    const report = validateTeachingClaims({
      claims: [],
      evidence: [],
      surfaces: collectSectionClaimSurfaces(legacySection),
    });
    expect(report.status).toBe("unverified_legacy");
    expect(sanitizeSectionWithClaimGuard(legacySection, report)).toBe(legacySection);
  });

  it("derives structured claims, verified evidence, and revealMarkIds for newly compiled beats and quarantines contradicted summaries", () => {
    const derived = deriveSectionClaimsAndEvidence({
      sectionIndex: 0,
      pageAnchor: 14,
      scope: { startPage: 10, endPage: 20 },
      segments: [
        {
          pageNumber: 14,
          content: "Add vancomycin only if prior MRSA colonization is present.",
          goldStandards: ["Add vancomycin only if prior MRSA colonization is present."],
        },
      ],
      boardOps: [
        { t: "title", text: "Empiric MRSA Decision" },
        { t: "write", text: "MRSA colonization -> add vancomycin" },
      ],
      explanationCard: {
        summary: "Give MRSA coverage routinely to every patient.",
        bullets: ["Routine vancomycin for all"],
      },
      teachingCues: [
        {
          id: "cue-0",
          spokenText: "Check prior MRSA colonization before adding vancomycin.",
          stageMode: "board_mode",
          gesture: "point_board",
          revealOpIndices: [0, 1],
          pdfQuote: "Add vancomycin only if prior MRSA colonization is present.",
          startMs: 0,
          endMs: 4000,
        },
      ],
      rawClaims: [
        {
          subject: "MRSA coverage",
          relation: "qualifies",
          statement: "Add vancomycin only if prior MRSA colonization is present.",
          qualifiers: ["prior MRSA colonization"],
          quote: "Add vancomycin only if prior MRSA colonization is present.",
          pageNumber: 14,
        },
      ],
    });

    expect(derived.evidence).toHaveLength(1);
    expect(derived.evidence[0].status).toBe("verified");
    expect(derived.claims).toHaveLength(1);
    expect(derived.claims[0].evidenceIds).toEqual([derived.evidence[0].id]);
    expect(derived.teachingCues[0].revealMarkIds).toEqual(["sec-0-mark-0", "sec-0-mark-1"]);
    expect(derived.teachingCues[0].evidenceIds).toEqual([derived.evidence[0].id]);

    const compiled: LectureSectionSpec = {
      sectionIndex: 0,
      title: "MRSA",
      clinicalPhase: "management",
      pageAnchor: 14,
      narrationScript: derived.teachingCues[0].spokenText,
      explanationCard: {
        summary: "Give MRSA coverage routinely to every patient.",
        bullets: ["Routine vancomycin for all"],
      },
      boardOps: [
        { t: "title", text: "Empiric MRSA Decision" },
        { t: "write", text: "MRSA colonization -> add vancomycin" },
      ],
      teachingCues: derived.teachingCues,
      professorClaims: derived.claims,
      professorEvidence: derived.evidence,
      highYieldSuggestions: [],
    };
    const report = validateTeachingClaims({
      claims: derived.claims,
      evidence: derived.evidence,
      surfaces: collectSectionClaimSurfaces(compiled),
    });
    expect(report.status).toBe("quarantined");
    const sanitized = sanitizeSectionWithClaimGuard(compiled, report);
    expect(sanitized.explanationCard.summary).toContain("quarantined");
  });
});
