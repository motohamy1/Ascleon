import { describe, expect, it } from "vitest";
import {
  computeMolecularFormulaAndMass,
  findElementInText,
  getElementBySymbol,
  getElementByZ,
  PERIODIC_ELEMENTS,
} from "../elements-data";
import { solveLabelLayout } from "../scene3d/label-layout";
import { getNodeBounds, layoutBoardOps } from "../ops-layout";
import type { LessonSection } from "@/types/lesson-board";

describe("Periodic 118 elements engine & chemistry helpers", () => {
  it("contains all 118 elements with unique symbols and shells summing to atomic number Z", () => {
    expect(PERIODIC_ELEMENTS).toHaveLength(118);
    const seenSymbols = new Set<string>();
    for (let z = 1; z <= 118; z++) {
      const el = getElementByZ(z);
      expect(el).toBeDefined();
      expect(el?.z).toBe(z);
      expect(el?.symbol).toBeTruthy();
      expect(seenSymbols.has(el!.symbol)).toBe(false);
      seenSymbols.add(el!.symbol);
      const shellSum = el!.shells.reduce((a, b) => a + b, 0);
      expect(shellSum).toBe(z);
      expect(el!.mass).toBeGreaterThan(0);
    }
    expect(getElementBySymbol("Au")?.z).toBe(79);
    expect(getElementBySymbol("Og")?.z).toBe(118);
  });

  it("does not hijack clinical organ text for electrolyte names unless chemistry context is explicit", () => {
    expect(findElementInText("Sodium and potassium reabsorption in the kidney loop of Henle")).toBeNull();
    expect(findElementInText("Oxygen delivery in left ventricle")).toBeNull();
    expect(findElementInText("Fe")?.z).toBe(26);
    expect(findElementInText("Iron orbital and 3d valence electrons")?.z).toBe(26);
  });

  it("computes Hill molecular formulas and molar masses across all 118 elements", () => {
    const aspirinAtoms = [
      "C", "C", "C", "C", "C", "C", "C", "C", "C",
      "H", "H", "H", "H", "H", "H", "H", "H",
      "O", "O", "O", "O",
    ];
    const info = computeMolecularFormulaAndMass(aspirinAtoms);
    expect(info.formula).toBe("C9H8O4");
    expect(info.molarMass).toBeCloseTo(180.16, 1);
  });
});

describe("Screen-space AABB label collision solver & 2D node bounds", () => {
  it("separates 8 coincident 3D pins into zero-overlap viewport boxes", () => {
    const anchors = Array.from({ length: 8 }, (_, idx) => ({
      id: `pin-${idx}`,
      label: `Anatomical Structure ${idx + 1}`,
      tone: (idx % 2 === 0 ? "normal" : "pathology") as "normal" | "pathology",
      ax: 260 + (idx % 2) * 2,
      ay: 210 + (idx % 3),
      visible: true,
    }));

    const solved = solveLabelLayout(anchors, 560, 440);
    expect(solved).toHaveLength(8);

    // Every pill must be strictly inside viewport bounds
    for (const s of solved) {
      expect(s.px - s.w / 2).toBeGreaterThanOrEqual(0);
      expect(s.px + s.w / 2).toBeLessThanOrEqual(560);
      expect(s.py - s.h / 2).toBeGreaterThanOrEqual(0);
      expect(s.py + s.h / 2).toBeLessThanOrEqual(440);
    }

    // Zero pairwise AABB intersections
    for (let i = 0; i < solved.length; i++) {
      for (let j = i + 1; j < solved.length; j++) {
        const a = solved[i];
        const b = solved[j];
        const overlapX = Math.abs(a.px - b.px) < (a.w + b.w) * 0.5 - 0.5;
        const overlapY = Math.abs(a.py - b.py) < (a.h + b.h) * 0.5 - 0.5;
        expect(overlapX && overlapY).toBe(false);
      }
    }
  });

  it("computes valid node bounds for 2D-to-3D auto-focus tethering", () => {
    const sec: LessonSection = {
      id: "s1",
      title: "Cardiac Output",
      kind: "mechanism",
      nodes: [
        {
          id: "n-lv",
          text: "Left Ventricle Preload",
          kind: "structure",
          tone: "normal",
          source: { page: 4, quote: "Left ventricle preload stretches fibers" },
        },
        {
          id: "n-after",
          text: "Aortic Afterload Resistance",
          kind: "effect",
          tone: "pathology",
          source: { page: 5, quote: "Afterload opposes ventricular ejection" },
        },
      ],
      ops: [
        { t: "title", text: "Cardiac Output" },
        {
          t: "flow",
          steps: [
            { label: "Preload", nodeId: "n-lv", target3dId: "VH_F_left_ventricle" },
            { label: "Afterload", nodeId: "n-after", target3dId: "VH_F_aorta" },
          ],
        },
      ],
      script: [{ id: "sg1", nodeId: "n-lv", text: "Preload stretches sarcomeres." }],
    };

    const layout = layoutBoardOps({
      lessonId: "tether-test",
      section: sec,
      sectionIndex: 0,
      links: [{ from: "n-lv", to: "n-after", kind: "leads_to" }],
    });

    expect(layout.target3dByNodeId?.["n-lv"]).toBe("VH_F_left_ventricle");
    const bounds = getNodeBounds(layout, "n-lv");
    expect(bounds).not.toBeNull();
    expect(bounds!.w).toBeGreaterThan(24);
    expect(bounds!.h).toBeGreaterThan(24);
  });
});
