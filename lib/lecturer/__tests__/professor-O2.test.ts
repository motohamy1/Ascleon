import { describe, expect, it } from "vitest";
import {
  POINTER_ACCURACY_MARGIN_PX,
  computeRigidStickLengthPx,
  segmentIntersectsRect,
  solveConstrainedPointerReach,
} from "../professor/reach";
import { sampleContourTracePoint } from "../professor/targets";

describe("Professor O2 — Target Resolution & Rigid-Stick Reach", () => {
  it("reaches 12 distributed board marks with a strictly rigid stick and zero target-box overlap in 620x800 and 900x720 panels", () => {
    const viewports = [
      { w: 620, h: 800 },
      { w: 900, h: 720 },
    ];
    for (const vp of viewports) {
      const cols = [0.22, 0.5, 0.78];
      const rows = [0.22, 0.42, 0.62, 0.78];
      let reachableCount = 0;

      for (const cx of cols) {
        for (const cy of rows) {
          const target = { x: vp.w * cx, y: vp.h * cy };
          const targetRect = {
            left: target.x - 40,
            top: target.y - 20,
            width: 80,
            height: 40,
          };
          const sol = solveConstrainedPointerReach({
            hostWidth: vp.w,
            hostHeight: vp.h,
            targetPoint: target,
            targetRect,
            precisionGesturesAllowed: true,
          });
          expect(sol.avatarHeightPx).toBeLessThanOrEqual(vp.h * 0.2);

          // Stick length MUST remain strictly rigid (zero telescoping)
          const actualStickLen = Math.hypot(
            sol.stickTip.x - sol.handWorld.x,
            sol.stickTip.y - sol.handWorld.y
          );
          const expectedStickLen = computeRigidStickLengthPx(sol.avatarHeightPx);
          expect(Math.abs(actualStickLen - expectedStickLen)).toBeLessThan(0.5);

          if (sol.mode === "physical_pointer") {
            reachableCount += 1;
            expect(sol.accuracyErrorPx).toBeLessThanOrEqual(POINTER_ACCURACY_MARGIN_PX);
            expect(sol.occludedHead).toBe(false);

            // Avatar bounding box must not overlap targetRect
            const halfW = sol.avatarHeightPx * 0.28;
            const avatarRect = {
              left: sol.anchorX - halfW,
              top: sol.anchorY - sol.avatarHeightPx,
              width: halfW * 2,
              height: sol.avatarHeightPx,
            };
            const overlaps =
              avatarRect.left < targetRect.left + targetRect.width &&
              avatarRect.left + avatarRect.width > targetRect.left &&
              avatarRect.top < targetRect.top + targetRect.height &&
              avatarRect.top + avatarRect.height > targetRect.top;
            expect(overlaps).toBe(false);
          } else {
            expect(sol.reason).toBeTruthy();
          }
        }
      }
      expect(reachableCount).toBeGreaterThanOrEqual(10);
    }
  });

  it("samples curved SVG contour trace points using getPointAtLength and getScreenCTM", () => {
    const mockPath = {
      getTotalLength: () => 200,
      getPointAtLength: (dist: number) => ({
        x: dist * 0.5,
        y: Math.sin((dist / 200) * Math.PI) * 40,
      }),
      getScreenCTM: () => ({ a: 2, b: 0, c: 0, d: 2, e: 100, f: 50 }),
    } as unknown as SVGGeometryElement;

    const mid = sampleContourTracePoint(mockPath, 0.5, { left: 40, top: 20 });
    expect(mid).not.toBeNull();
    expect(mid!.x).toBeCloseTo(160, 4);
    expect(mid!.y).toBeCloseTo(110, 4);
  });

  it("falls back cleanly for off-panel cross-pane targets and when timing confidence forbids precision", () => {
    const offPanel = solveConstrainedPointerReach({
      hostWidth: 620,
      hostHeight: 800,
      targetPoint: { x: -120, y: 300 },
      precisionGesturesAllowed: true,
    });
    expect(offPanel.reachable).toBe(false);
    expect(offPanel.mode).toBe("anchored_fallback");
    expect(offPanel.reason).toBe("target_out_of_panel");

    const lowConfidence = solveConstrainedPointerReach({
      hostWidth: 620,
      hostHeight: 800,
      targetPoint: { x: 310, y: 350 },
      precisionGesturesAllowed: false,
    });
    expect(lowConfidence.reachable).toBe(false);
    expect(lowConfidence.mode).toBe("anchored_fallback");
    expect(lowConfidence.reason).toBe("timing_confidence_disallows_precision");
  });

  it("detects full-rod intersection across a rectangle even when both endpoints are outside", () => {
    const rect = { left: 100, top: 100, width: 80, height: 80 };
    expect(segmentIntersectsRect({ x: 50, y: 140 }, { x: 250, y: 140 }, rect)).toBe(true);
    expect(segmentIntersectsRect({ x: 50, y: 50 }, { x: 250, y: 50 }, rect)).toBe(false);
    expect(segmentIntersectsRect({ x: 140, y: 140 }, { x: 250, y: 140 }, rect)).toBe(true);
  });
});
