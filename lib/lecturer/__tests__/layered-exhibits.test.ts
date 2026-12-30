import { describe, expect, it } from "vitest";
import {
  buildLayeredExhibitForBeat,
  sanitizeExhibitCallouts,
} from "@/lib/lecturer/layered-exhibits";

describe("NotebookLM-Style Layered Visual Exhibits & Concept Infographics", () => {
  it("sanitizes, clamps coordinates, and caps callouts to 5 pins", () => {
    const callouts = sanitizeExhibitCallouts([
      { xPct: -10, yPct: 120, label: "Pin 1", detail: "Detail 1", tone: "pathology" },
      { xPct: 45, yPct: 55, label: "Pin 2", tone: "pearl" },
      { xPct: 70, yPct: 30, label: "" },
      { xPct: 60, yPct: 40, label: "Pin 3" },
      { xPct: 80, yPct: 80, label: "Pin 4" },
      { xPct: 85, yPct: 85, label: "Pin 5" },
      { xPct: 90, yPct: 90, label: "Pin 6 (capped)" },
    ]);

    expect(callouts).toHaveLength(5);
    expect(callouts[0]).toMatchObject({
      id: "pin-1",
      xPct: 8,
      yPct: 92,
      label: "Pin 1",
      tone: "pathology",
    });
    expect(callouts[4].label).toBe("Pin 5");
  });

  it("builds concept_infographic and analogy_comic exhibits and degrades cleanly under VITEST", async () => {
    const infographic = await buildLayeredExhibitForBeat({
      scopeHash: "hash1",
      sectionIndex: 0,
      title: "DKA Pathophysiology Summary",
      exhibitKind: "concept_infographic",
      visualPrompt: "Clean flow from insulin deficiency to ketogenesis and acidosis",
      callouts: [
        { id: "p1", xPct: 25, yPct: 40, label: "Low Insulin", tone: "pathology" },
        { id: "p2", xPct: 75, yPct: 40, label: "Ketones", tone: "pearl" },
      ],
      sourceText: "Insulin deficiency drives lipolysis and ketone body accumulation.",
    });
    expect(infographic).toMatchObject({
      kind: "concept_infographic",
      fallbackMode: "board_diagram",
    });
    expect(infographic?.callouts).toHaveLength(2);

    const comic = await buildLayeredExhibitForBeat({
      scopeHash: "hash1",
      sectionIndex: 1,
      title: "Insulin Key & GLUT4 Lock",
      exhibitKind: "analogy_comic",
      visualPrompt: "Minimalist visual metaphor of a key opening a cell gate",
      callouts: [
        { id: "p1", xPct: 25, yPct: 40, label: "Insulin receptor", tone: "normal" },
      ],
      sourceText: "Insulin binds receptor to translocate GLUT4.",
    });
    expect(comic).toMatchObject({
      kind: "analogy_comic",
      fallbackMode: "board_diagram",
    });
    expect(comic?.callouts).toHaveLength(1);
  });
});
