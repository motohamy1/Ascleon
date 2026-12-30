import { describe, expect, it } from "vitest";
import { buildProfessorRecap } from "../professor/recap";
import type { LectureOutlineItem, LectureSectionSpec } from "@/types/lecturer";

const outline: LectureOutlineItem[] = [
  { sectionIndex: 0, title: "Core Distinction", clinicalPhase: "mechanism", pageAnchor: 12 },
  { sectionIndex: 1, title: "Decision Check", clinicalPhase: "recall_check", pageAnchor: 13 },
];

describe("Professor T7 — Deterministic Recap & Partial-Session Honesty", () => {
  it("keeps verified distinctions with qualifiers/alternatives intact and excludes quarantined claims", () => {
    const sections = [
      {
        sectionIndex: 0,
        title: "Core Distinction",
        clinicalPhase: "mechanism",
        status: "ready",
        pageAnchor: 12,
        narrationScript: "Narration",
        boardOps: [],
        explanationCard: { title: "Summary", summary: "Base summary", keyPoints: [] },
        professorEvidence: [
          {
            id: "ev-1",
            physicalPageIndex: 12,
            quote: "Check renal clearance before dosing.",
            status: "verified",
          },
        ],
        professorClaims: [
          {
            id: "c-valid",
            subject: "Dose rule",
            relation: "alternative",
            statement: "Choose dose based on eGFR.",
            qualifiers: ["unless acute dialysis"],
            exception: "skip loading dose if hepatic failure",
            alternatives: [
              { condition: "eGFR >= 60", outcome: "Standard regimen" },
              { condition: "eGFR < 60", outcome: "Renal-adjusted regimen" },
            ],
            evidenceIds: ["ev-1"],
            status: "verified",
          },
          {
            id: "c-bad",
            subject: "Bad rule",
            relation: "supports",
            statement: "Always double the dose regardless of renal function.",
            qualifiers: [],
            evidenceIds: [],
            status: "quarantined",
          },
        ],
      } as unknown as LectureSectionSpec,
      {
        sectionIndex: 1,
        title: "Decision Check",
        clinicalPhase: "recall_check",
        status: "ready",
        pageAnchor: 13,
        narrationScript: "Quiz",
        boardOps: [],
        explanationCard: { title: "Check", summary: "Apply rule", keyPoints: [] },
        quizSpec: {
          question: "Patient has eGFR 35. What changes?",
          options: ["Double dose", "Use renal-adjusted regimen"],
          correctIndex: 1,
          rationale: "Follow the renal-adjusted branch when eGFR < 60.",
        },
      } as unknown as LectureSectionSpec,
    ];

    const recap = buildProfessorRecap({
      outline,
      sections,
      sectionStatuses: { 0: "ready", 1: "ready" },
      playbackStatus: "completed",
    });

    expect(recap.sessionComplete).toBe(true);
    expect(recap.quarantinedCount).toBe(1);
    expect(recap.distinctions).toHaveLength(1);
    expect(recap.distinctions[0].label).toContain("Choose dose based on eGFR");
    expect(recap.distinctions[0].qualifier).toContain("unless acute dialysis");
    expect(recap.distinctions[0].qualifier).toContain("skip loading dose");
    expect(recap.distinctions[0].alternatives).toHaveLength(2);
    expect(recap.distinctions[0].sourcePage).toBe(12);
    expect(recap.transferQuestion?.correctIndex).toBe(1);
  });

  it("never marks a partial or failed session as complete", () => {
    const partial = buildProfessorRecap({
      outline,
      sections: [
        {
          sectionIndex: 0,
          title: "Core Distinction",
          clinicalPhase: "mechanism",
          status: "ready",
          pageAnchor: 12,
          narrationScript: "ok",
          boardOps: [],
          explanationCard: { title: "T", summary: "Legacy summary line.", keyPoints: [] },
        } as unknown as LectureSectionSpec,
        undefined,
      ],
      sectionStatuses: { 0: "ready", 1: "failed" },
      playbackStatus: "completed",
    });

    expect(partial.sessionComplete).toBe(false);
    expect(partial.readySectionCount).toBe(1);
    expect(partial.totalSectionCount).toBe(2);
    expect(partial.distinctions[0].label).toBe("Legacy summary line.");
    expect(partial.transferQuestion).toBeNull();
  });

  it("excludes transfer questions from sections whose claims are all quarantined", () => {
    const blockedRecap = buildProfessorRecap({
      outline: [outline[1]],
      sections: [
        {
          sectionIndex: 1,
          title: "Decision Check",
          clinicalPhase: "recall_check",
          status: "ready",
          pageAnchor: 13,
          narrationScript: "Quiz",
          boardOps: [],
          explanationCard: { title: "Check", summary: "S", keyPoints: [] },
          professorClaims: [
            {
              id: "q-only",
              subject: "S",
              relation: "supports",
              statement: "Unsupported",
              qualifiers: [],
              evidenceIds: [],
              status: "quarantined",
            },
          ],
          quizSpec: {
            question: "Unsafe question?",
            options: ["A", "B"],
            correctIndex: 0,
            rationale: "Unsupported",
          },
        } as unknown as LectureSectionSpec,
      ],
      sectionStatuses: { 0: "ready" },
      playbackStatus: "completed",
    });

    expect(blockedRecap.quarantinedCount).toBe(1);
    expect(blockedRecap.transferQuestion).toBeNull();
  });
});
