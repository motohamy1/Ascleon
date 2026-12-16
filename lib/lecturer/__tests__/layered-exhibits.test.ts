import { describe, expect, it } from "vitest";
import {
  buildLayeredExhibitForBeat,
  matchVerifiedAnatomyOrgan,
  sanitizeExhibitCallouts,
} from "@/lib/lecturer/layered-exhibits";

describe("Phase 3: NotebookLM-Style Layered Visual Exhibits", () => {
  it("matches verified 3D anatomy packs across English and Arabic terms and rejects non-anatomical queries", () => {
    expect(matchVerifiedAnatomyOrgan("Left ventricular preload and heart valves")).toMatchObject({
      organKey: "heart",
    });
    expect(matchVerifiedAnatomyOrgan("تشريح القلب وصمامات البطين")).toMatchObject({
      organKey: "heart",
    });
    expect(matchVerifiedAnatomyOrgan("Glomerular filtration barrier in the kidney")).toMatchObject({
      organKey: "kidney",
    });
    expect(matchVerifiedAnatomyOrgan("Serum electrolyte calculation formula")).toBeNull();
  });

  it("sanitizes, clamps coordinates, and caps callouts to 4 pins", () => {
    const callouts = sanitizeExhibitCallouts([
      { xPct: -10, yPct: 120, label: "Pin 1", detail: "Detail 1", tone: "pathology" },
      { xPct: 45, yPct: 55, label: "Pin 2", tone: "pearl" },
      { xPct: 70, yPct: 30, label: "" },
      { xPct: 60, yPct: 40, label: "Pin 3" },
      { xPct: 80, yPct: 80, label: "Pin 4" },
      { xPct: 90, yPct: 90, label: "Pin 5 (capped)" },
    ]);

    expect(callouts).toHaveLength(4);
    expect(callouts[0]).toMatchObject({
      id: "pin-1",
      xPct: 8,
      yPct: 92,
      label: "Pin 1",
      tone: "pathology",
    });
    expect(callouts[3].label).toBe("Pin 4");
  });

  it("builds verified anatomy_3d exhibits and degrades raster illustrations cleanly under VITEST", async () => {
    const anatomy = await buildLayeredExhibitForBeat({
      scopeHash: "hash1",
      sectionIndex: 0,
      title: "Cardiac Pump Failure",
      exhibitKind: "anatomy_3d",
      sourceText: "Left ventricle ejection fraction drops.",
    });
    expect(anatomy).toMatchObject({
      kind: "anatomy_3d",
      organKey: "heart",
    });

    const missingAnatomy = await buildLayeredExhibitForBeat({
      scopeHash: "hash1",
      sectionIndex: 0,
      title: "Acid-Base Gap Formula",
      exhibitKind: "anatomy_3d",
      sourceText: "Anion gap = Na - (Cl + HCO3)",
    });
    expect(missingAnatomy).toBeUndefined();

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
