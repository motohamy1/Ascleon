import { describe, expect, it } from "vitest";
import { composeProfessorBoard } from "@/lib/lecturer/professor/compose";
import type { LectureSectionSpec } from "@/types/lecturer";

describe("T4: Domain-General Relationship-First Visual Composer", () => {
  it("composes a decision_fork with condition at split and separate qualified branches (never collapsed)", () => {
    const section: LectureSectionSpec = {
      sectionIndex: 1,
      title: "Hyperkalemia ECG Decision",
      clinicalPhase: "management",
      pageAnchor: 20,
      narrationScript: "If ECG changes exist, give calcium first.",
      explanationCard: { summary: "Stabilize myocardium first", bullets: [] },
      boardOps: [
        { t: "title", text: "Hyperkalemia" },
        { t: "write", text: "ECG decision" },
        { t: "write", text: "Shift potassium" },
      ],
      professorClaims: [
        {
          id: "c-hk",
          subject: "Are ECG changes present?",
          relation: "alternative",
          statement: "IV calcium if ECG changes present; insulin-dextrose otherwise.",
          qualifiers: ["confirm serum K+"],
          alternatives: [
            { condition: "ECG changes present", outcome: "IV calcium gluconate" },
            { condition: "No ECG changes", outcome: "Insulin with dextrose" },
          ],
          evidenceIds: ["ev-20"],
          status: "verified",
        },
      ],
      highYieldSuggestions: [],
    };

    const composed = composeProfessorBoard({
      section,
      revealedOpIndices: [0, 1, 2],
      activeOpIndex: 2,
    });

    expect(composed.relationKind).toBe("decision_fork");
    expect(composed.forkCondition).toBe("Are ECG changes present?");
    const branches = composed.marks.filter((m) => m.role === "branch");
    expect(branches).toHaveLength(2);
    expect(branches[0].condition).toBe("ECG changes present");
    expect(branches[0].label).toBe("IV calcium gluconate");
    expect(branches[1].condition).toBe("No ECG changes");
    expect(branches[1].label).toBe("Insulin with dextrose");
    expect(composed.accessibilitySummary).not.toContain("calcium / insulin");
  });

  it("reveals Clue A first and retains it while adding Clue B with zero hidden leakage in a11y summary", () => {
    const dkaVsHhs: LectureSectionSpec = {
      sectionIndex: 0,
      title: "DKA vs HHS",
      clinicalPhase: "mechanism",
      pageAnchor: 14,
      narrationScript: "Compare acidosis and glucose.",
      explanationCard: { summary: "DKA has ketones; HHS has severe hyperosmolarity", bullets: [] },
      boardOps: [
        { t: "title", text: "DKA vs HHS" },
        {
          t: "compare",
          leftTitle: "DKA",
          rightTitle: "HHS",
          rows: [
            { left: "pH < 7.3 with ketones", right: "pH > 7.3, minimal ketones" },
            { left: "Glucose 250-600 mg/dL", right: "Glucose > 600 mg/dL" },
          ],
        },
      ],
      highYieldSuggestions: [],
    };

    const step0 = composeProfessorBoard({
      section: dkaVsHhs,
      revealedOpIndices: [0],
      activeOpIndex: 0,
    });
    expect(step0.relationKind).toBe("discrimination_table");
    expect(step0.accessibilitySummary).toContain("pH < 7.3");
    expect(step0.accessibilitySummary).not.toContain("Glucose > 600");

    const step1 = composeProfessorBoard({
      section: dkaVsHhs,
      revealedOpIndices: [0, 1],
      activeOpIndex: 1,
    });
    expect(step1.visibleMarkIds.length).toBeGreaterThan(step0.visibleMarkIds.length);
    expect(step1.accessibilitySummary).toContain("pH < 7.3");
    expect(step1.accessibilitySummary).toContain("Glucose > 600");
  });

  it("generalizes to non-medical topics (Merge Sort vs Quick Sort) with zero hardcoded clinical strings", () => {
    const csSection: LectureSectionSpec = {
      sectionIndex: 0,
      title: "Merge Sort vs Quick Sort",
      clinicalPhase: "mechanism",
      pageAnchor: 5,
      narrationScript: "Compare worst-case time complexity.",
      explanationCard: { summary: "Stability vs in-place speed", bullets: [] },
      boardOps: [
        {
          t: "compare",
          leftTitle: "Merge Sort",
          rightTitle: "Quick Sort",
          rows: [{ left: "O(n log n) worst case", right: "O(n^2) worst case" }],
        },
      ],
      highYieldSuggestions: [],
    };

    const composed = composeProfessorBoard({
      section: csSection,
      revealedOpIndices: [0],
      activeOpIndex: 0,
    });
    expect(composed.relationKind).toBe("discrimination_table");
    expect(composed.leftHeading).toBe("Merge Sort");
    expect(composed.rightHeading).toBe("Quick Sort");
    expect(composed.accessibilitySummary).not.toMatch(/MRSA|pneumonia|patient|clinical/i);
  });

  it("downgrades invalid/unsourced data_chart safely instead of rendering empty bars", () => {
    const badChart: LectureSectionSpec = {
      sectionIndex: 0,
      title: "Unsourced Chart",
      clinicalPhase: "mechanism",
      pageAnchor: 2,
      narrationScript: "Values.",
      explanationCard: { summary: "S", bullets: [] },
      boardOps: [
        { t: "data_chart", chartType: "bar", title: "Levels", unit: "", items: [] },
      ],
      highYieldSuggestions: [],
    };
    const composed = composeProfessorBoard({
      section: badChart,
      revealedOpIndices: [0],
      activeOpIndex: 0,
    });
    expect(composed.fallbackUsed).toBe(true);
    expect(composed.relationKind).not.toBe("magnitude_chart");
  });

  it("suppresses quiz answers and rationale during recall_focus when hideFutureAnswers is true", () => {
    const recall: LectureSectionSpec = {
      sectionIndex: 2,
      title: "Final Decision Check",
      clinicalPhase: "recall_check",
      pageAnchor: 18,
      narrationScript: "Which comes first?",
      explanationCard: { summary: "Check recall", bullets: [] },
      boardOps: [{ t: "title", text: "Recall Check" }],
      quizSpec: {
        question: "What is the first step?",
        options: ["Correct SECRET answer", "Wrong option"],
        correctIndex: 0,
        rationale: "SECRET rationale here",
      },
      highYieldSuggestions: [],
    };

    const hidden = composeProfessorBoard({
      section: recall,
      revealedOpIndices: [0],
      activeOpIndex: 0,
      hideFutureAnswers: true,
    });
    expect(hidden.relationKind).toBe("recall_focus");
    expect(hidden.accessibilitySummary).not.toContain("SECRET");
    expect(hidden.marks.some((m) => m.label.includes("SECRET"))).toBe(false);

    const revealed = composeProfessorBoard({
      section: recall,
      revealedOpIndices: [0],
      activeOpIndex: 0,
      hideFutureAnswers: false,
    });
    expect(revealed.marks.some((m) => m.role === "takeaway")).toBe(true);
  });

  it("falls back to rich boardOps when layeredExhibit has callouts but no rendered imageUrl", () => {
    const section: LectureSectionSpec = {
      sectionIndex: 0,
      title: "Aortic Dissection Pathophysiology",
      clinicalPhase: "mechanism",
      pageAnchor: 137,
      narrationScript: "Intimal tear splits the media.",
      explanationCard: { summary: "Tear propagates", bullets: ["Sudden pain", "False lumen"] },
      layeredExhibit: {
        kind: "layered_illustration",
        title: "Dissection",
        callouts: [{ id: "c1", label: "Finding 1", detail: "Tear", xPct: 50, yPct: 50, tone: "pathology" }],
        fallbackMode: "board_diagram",
      },
      boardOps: [
        { t: "title", text: "Aortic Dissection" },
        {
          t: "flow",
          steps: [
            { label: "Intimal tear" },
            { label: "False lumen propagation" },
          ],
        },
      ],
      highYieldSuggestions: [],
    };

    const composed = composeProfessorBoard({
      section,
      revealedOpIndices: [0, 1],
      activeOpIndex: 1,
    });

    expect(composed.relationKind).toBe("mechanism_schematic");
    expect(composed.marks.some((m) => m.label === "Intimal tear")).toBe(true);
    expect(composed.marks.some((m) => m.label === "False lumen propagation")).toBe(true);
  });
});
