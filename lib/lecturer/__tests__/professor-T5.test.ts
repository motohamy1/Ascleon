import { describe, expect, it } from "vitest";
import {
  checkAvatarOcclusion,
  computeAvatarBudget,
  computeSafeStageRect,
  verifyTypographyFloor,
} from "../professor/layout";

describe("Professor T5 — Stage Framing, Avatar Budget & Readability Floor", () => {
  it("caps ordinary teaching avatar height strictly at or below 20% of usable height", () => {
    for (const h of [320, 480, 720, 800, 1080]) {
      const budget = computeAvatarBudget(h);
      expect(budget.recommendedHeightPx).toBeLessThanOrEqual(Math.floor(h * 0.2));
      expect(budget.heightRatio).toBeLessThanOrEqual(0.2);
    }
  });

  it("computes safe stage rect from panel insets and detects active content occlusion", () => {
    const safe = computeSafeStageRect(900, 720, { top: 48, bottom: 60, right: 20 });
    expect(safe).toEqual({ left: 0, top: 48, width: 880, height: 612 });

    const occ = checkAvatarOcclusion(
      { left: 740, top: 560, width: 120, height: 140 },
      [
        { id: "mark-a", rect: { left: 40, top: 100, width: 320, height: 120 } },
        { id: "mark-b", rect: { left: 700, top: 600, width: 120, height: 80 } },
      ]
    );
    expect(occ.occluded).toBe(true);
    expect(occ.overlappingIds).toEqual(["mark-b"]);
    expect(occ.maxOverlapAreaPx).toBeGreaterThan(0);
  });

  it("enforces >=16px active body and >=14px secondary typography floors", () => {
    expect(verifyTypographyFloor({ bodyFontPx: 16, secondaryFontPx: 14 }).ok).toBe(true);
    const bad = verifyTypographyFloor({ bodyFontPx: 14, secondaryFontPx: 12 });
    expect(bad.ok).toBe(false);
    expect(bad.violations.length).toBe(2);
  });
});
