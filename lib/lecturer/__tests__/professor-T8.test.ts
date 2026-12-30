import { describe, expect, it } from "vitest";
import { validateTeachingClaims } from "../professor/claims";
import { composeProfessorBoard } from "../professor/compose";
import { DEFAULT_PROFESSOR_FLAGS, resolveProfessorFeatureFlags } from "../professor/flags";
import { computeAvatarBudget, verifyTypographyFloor } from "../professor/layout";
import { resolveProfessorPerformance } from "../professor/performance";
import { projectProfessorStageState } from "../professor/project";
import { buildProfessorRecap } from "../professor/recap";
import { normalizeSpeechWithProvenance, resolveProfessorVoiceProfile } from "../professor/speech";
import type { LectureOutlineItem, LectureSectionSpec } from "@/types/lecturer";

function runFullPipeline(params: {
  outlineItem: LectureOutlineItem;
  section: LectureSectionSpec;
  timingConfidence: "measured" | "aligned" | "estimated" | "degraded";
}) {
  const { outlineItem, section, timingConfidence } = params;
  const validation = validateTeachingClaims({
    claims: section.professorClaims || [],
    evidence: section.professorEvidence || [],
    surfaces: [{ id: "card", surface: "recap", text: section.explanationCard.summary }],
  });
  const projection = projectProfessorStageState({
    sessionId: "sess-gen",
    playbackGeneration: 1,
    outline: [outlineItem],
    sections: [section],
    activeSectionIndex: 0,
    sectionElapsedMs: 2500,
    sectionDurationMs: 10_000,
    playbackStatus: "playing",
    timingConfidence,
    isPlaying: true,
    isLiveActive: false,
    isOverview: false,
    isFreeRoam: false,
    activeCheckInCueKey: null,
    handledCheckInKeys: new Set<string>(),
    detourSnapshot: null,
    scopedPages: (section.professorEvidence || []).map((e) => ({
      physicalPageIndex: e.physicalPageIndex,
      displayedPageLabel: String(e.physicalPageIndex),
      text: e.quote,
    })),
    scope: { type: "range", startPage: 1, endPage: 100 },
    syncPdfPages: true,
    currentPdfPage: outlineItem.pageAnchor,
    lastAutoSyncedPdfPage: outlineItem.pageAnchor,
    pdfOwnedByUser: false,
  });
  const board = composeProfessorBoard({
    section,
    outlineItem,
    revealedOpIndices: projection.revealedOpIndices,
    activeOpIndex: projection.activeOpIndex,
    priorDistinction: projection.priorDistinction,
    hideFutureAnswers: projection.hideFutureAnswers,
  });
  const perf = resolveProfessorPerformance({
    stageMode: projection.mode,
    cue: projection.confirmedCue,
    activeMarkId: projection.activeMarkId,
    sourcePage: projection.pdfIntent.targetPage,
    prevSourcePage: outlineItem.pageAnchor,
    prevFlipCount: 0,
    timingConfidence,
    isPaused: false,
    isLiveActive: false,
  });
  const recap = buildProfessorRecap({
    outline: [outlineItem],
    sections: [section],
    sectionStatuses: { 0: "ready" },
    playbackStatus: "completed",
  });
  return { validation, projection, board, perf, recap };
}

describe("Professor T8 — Held-Out Generalization, Legacy Sessions & Matrices", () => {
  it("runs 4 distinct non-pneumonia domains through the full pipeline without fixtures or hardcoding", () => {
    const cases: Array<{
      label: string;
      expectedRelation: string;
      outlineItem: LectureOutlineItem;
      section: LectureSectionSpec;
    }> = [
      {
        label: "cardiology mechanism",
        expectedRelation: "mechanism_schematic",
        outlineItem: { sectionIndex: 0, title: "Frank-Starling Curve", clinicalPhase: "mechanism", pageAnchor: 21 },
        section: {
          sectionIndex: 0,
          title: "Frank-Starling Curve",
          clinicalPhase: "mechanism",
          status: "ready",
          pageAnchor: 21,
          narrationScript: "Increased preload stretches sarcomeres.",
          explanationCard: { title: "Mechanism", summary: "Preload raises stroke volume.", keyPoints: [] },
          boardOps: [
            { t: "flow", steps: ["Venous return", "Sarcomere stretch", "Stroke volume"] },
          ],
          professorEvidence: [
            { id: "ev-c", physicalPageIndex: 21, quote: "Increased preload stretches sarcomeres.", status: "verified" },
          ],
          professorClaims: [
            {
              id: "cl-c",
              subject: "Preload",
              relation: "causes",
              statement: "Increased preload stretches myocardial sarcomeres.",
              qualifiers: ["until descending limb failure"],
              evidenceIds: ["ev-c"],
              status: "verified",
            },
          ],
        } as unknown as LectureSectionSpec,
      },
      {
        label: "anatomy annotated figure",
        expectedRelation: "annotated_figure",
        outlineItem: { sectionIndex: 0, title: "Brachial Plexus Roots", clinicalPhase: "case_hook", pageAnchor: 44 },
        section: {
          sectionIndex: 0,
          title: "Brachial Plexus Roots",
          clinicalPhase: "case_hook",
          status: "ready",
          pageAnchor: 44,
          narrationScript: "Identify C5 to T1 roots.",
          explanationCard: { title: "Anatomy", summary: "C5-T1 form trunks.", keyPoints: [] },
          boardOps: [],
          layeredExhibit: {
            kind: "layered_illustration",
            title: "Plexus diagram",
            caption: "Anterior rami",
            callouts: [{ id: "c5", xPct: 30, yPct: 40, label: "C5 root", tone: "normal" }],
          },
          professorEvidence: [],
          professorClaims: [],
        } as unknown as LectureSectionSpec,
      },
      {
        label: "renal decision fork",
        expectedRelation: "decision_fork",
        outlineItem: { sectionIndex: 0, title: "Electrolyte Branch", clinicalPhase: "management", pageAnchor: 55 },
        section: {
          sectionIndex: 0,
          title: "Electrolyte Branch",
          clinicalPhase: "management",
          status: "ready",
          pageAnchor: 55,
          narrationScript: "Branch on serum osmolality.",
          explanationCard: { title: "Branch", summary: "Stratify hyponatremia by tonicity.", keyPoints: [] },
          boardOps: [{ t: "title", text: "Serum Osmolality" }],
          professorEvidence: [],
          professorClaims: [
            {
              id: "cl-r",
              subject: "Osmolality",
              relation: "alternative",
              statement: "Check serum osmolality first.",
              qualifiers: ["confirm glucose corrected Na"],
              alternatives: [
                { condition: "Low osmolality", outcome: "True hypotonic hyponatremia" },
                { condition: "High osmolality", outcome: "Translocational shift" },
              ],
              evidenceIds: [],
              status: "verified",
            },
          ],
        } as unknown as LectureSectionSpec,
      },
      {
        label: "non-medical comparison (TCP vs UDP)",
        expectedRelation: "discrimination_table",
        outlineItem: { sectionIndex: 0, title: "Transport Protocols", clinicalPhase: "mechanism", pageAnchor: 8 },
        section: {
          sectionIndex: 0,
          title: "Transport Protocols",
          clinicalPhase: "mechanism",
          status: "ready",
          pageAnchor: 8,
          narrationScript: "Compare ordered delivery against low overhead.",
          explanationCard: { title: "Compare", summary: "TCP guarantees order; UDP prioritizes latency.", keyPoints: [] },
          boardOps: [
            {
              t: "compare",
              leftTitle: "TCP",
              rightTitle: "UDP",
              rows: [{ left: "Connection-oriented handshake", right: "Stateless datagrams" }],
            },
          ],
          professorEvidence: [],
          professorClaims: [],
        } as unknown as LectureSectionSpec,
      },
    ];

    for (const c of cases) {
      const res = runFullPipeline({
        outlineItem: c.outlineItem,
        section: c.section,
        timingConfidence: "aligned",
      });
      expect(res.board.relationKind).toBe(c.expectedRelation);
      expect(res.projection.boardVisible).toBe(true);
      expect(res.perf.stickVisible).toBe(false);
      expect(res.recap.sessionComplete).toBe(true);
      expect(res.recap.distinctions.length).toBeGreaterThanOrEqual(1);
    }
  });

  it("handles legacy v0/v1 persisted sessions cleanly with safe fallback and zero throws", () => {
    const legacyOutline: LectureOutlineItem = {
      sectionIndex: 0,
      title: "Old Beat",
      clinicalPhase: "mechanism",
      pageAnchor: 3,
    };
    const legacySection = {
      sectionIndex: 0,
      title: "Old Beat",
      clinicalPhase: "mechanism",
      status: "ready",
      pageAnchor: 3,
      narrationScript: "Legacy narration",
      explanationCard: { title: "Legacy", summary: "Old summary text.", keyPoints: [] },
      boardOps: [{ t: "title", text: "Legacy Title" }],
    } as unknown as LectureSectionSpec;

    const res = runFullPipeline({
      outlineItem: legacyOutline,
      section: legacySection,
      timingConfidence: "estimated",
    });

    expect(res.projection.legacyFallback).toBe(true);
    expect(res.projection.precisionGesturesAllowed).toBe(false);
    expect(res.perf.precisionAllowed).toBe(false);
    expect(res.perf.stickPose).toBe("none");
    expect(res.perf.stickVisible).toBe(false);
    expect(res.recap.distinctions[0].label).toBe("Old summary text.");
  });

  it("supports reversible flag combinations, both professor voices across EN/AR/MIX, and responsive device matrices", () => {
    expect(DEFAULT_PROFESSOR_FLAGS).toEqual({
      professorStage: false,
      professorVoiceV2: false,
      professorPreciseTiming: false,
      professorRigV2: false,
    });
    const partial = resolveProfessorFeatureFlags({ professorStage: true, professorRigV2: true });
    expect(partial.professorStage).toBe(true);
    expect(partial.professorVoiceV2).toBe(false);
    expect(partial.professorRigV2).toBe(true);

    for (const voice of ["Charon", "Sulafat"] as const) {
      for (const lang of ["en", "ar", "mixed"] as const) {
        const profile = resolveProfessorVoiceProfile({ voiceId: voice, language: lang });
        expect(profile.voiceId).toBe(voice);
        const sample =
          lang === "ar"
            ? "الجرعة 0.5 mg مش أعلى من كده"
            : lang === "mixed"
              ? "هنا في الـ eGFR لازم نراجع 0.5 mg"
              : "Do not exceed 0.5 mg per dose.";
        const norm = normalizeSpeechWithProvenance(sample, lang);
        expect(norm.spokenText).toContain("0.5");
        expect(norm.spokenText.length).toBeGreaterThan(0);
      }
    }

    for (const vp of [
      { w: 320, h: 480 },
      { w: 480, h: 720 },
      { w: 620, h: 800 },
      { w: 900, h: 1080 },
    ]) {
      const budget = computeAvatarBudget(vp.h);
      expect(budget.heightRatio).toBeLessThanOrEqual(0.2);
      expect(verifyTypographyFloor({ bodyFontPx: 16, secondaryFontPx: 14 }).ok).toBe(true);
    }
  });
});
