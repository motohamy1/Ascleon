import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PROFESSOR_JOINT_LIMITS,
  clampJointEuler,
  inspectGlbRigBinary,
} from "../professor/rig";

const LEGACY_PATH = resolve(process.cwd(), "public/models/dr-ascleon.glb");
const V2_PATH = resolve(process.cwd(), "public/models/dr-ascleon-professor-v2.glb");

describe("Professor O1 — 3D Rig Audit & Repaired Derivative GLB", () => {
  it("confirms legacy dr-ascleon.glb has substantial arm/hand bleed into the head/neck zone", () => {
    const legacyBytes = readFileSync(LEGACY_PATH);
    const audit = inspectGlbRigBinary(legacyBytes);
    expect(audit.meshCount).toBe(1);
    expect(audit.vertexCount).toBe(33933);
    expect(audit.skinJointCount).toBe(15);
    expect(audit.faceBleedVerts).toBeGreaterThan(450);
    expect(audit.hasPointerSocket).toBe(true);
    expect(audit.hasBookGripSocket).toBe(false);
    expect(audit.hasEyeGazeAnchor).toBe(false);
    expect(audit.hasArticulatedBookHinge).toBe(false);
    expect(audit.hasSculptedEyelidMorphs).toBe(false);
    expect(audit.dccBlockedItems).toContain("fused_book_mesh_separation");
    expect(audit.dccBlockedItems).toContain("sculpted_eyelid_and_eyeball_morphs");
  });

  it("verifies Blender professor-v2 derivative has articulated book bones, sculpted blinks, sockets, and zero face-bleed vertices", () => {
    const v2Bytes = readFileSync(V2_PATH);
    const audit = inspectGlbRigBinary(v2Bytes);
    expect(audit.meshCount).toBe(1);
    expect(audit.vertexCount).toBeGreaterThanOrEqual(33933);
    expect(audit.vertexCount).toBeLessThanOrEqual(34000);
    expect(audit.skinJointCount).toBeGreaterThanOrEqual(17);
    expect(audit.faceBleedVerts).toBe(0);
    expect(audit.maxWeightSumError).toBeLessThan(1e-4);
    expect(audit.morphTargets).toEqual(
      expect.arrayContaining([
        "jawOpen",
        "mouthSmile",
        "mouthFunnel",
        "eyeBlinkLeft",
        "eyeBlinkRight",
      ])
    );
    expect(audit.hasPointerSocket).toBe(true);
    expect(audit.hasBookGripSocket).toBe(true);
    expect(audit.hasEyeGazeAnchor).toBe(true);
    expect(audit.hasArticulatedBookHinge).toBe(true);
    expect(audit.hasSculptedEyelidMorphs).toBe(true);
    expect(audit.dccBlockedItems).toEqual([]);
    expect(audit.extrasProvenance).toBeDefined();
    expect(audit.extrasProvenance?.fixedFaceBleedVerts).toBeGreaterThan(450);
    expect(String(audit.extrasProvenance?.builtWith || "")).toContain("Blender");
  });

  it("clamps joint Euler rotations strictly within anatomical limits and rejects NaN", () => {
    const clampedArm = clampJointEuler("leftArm", { x: 9, y: -9, z: 5 });
    expect(clampedArm.x).toBe(PROFESSOR_JOINT_LIMITS.leftArm.maxX);
    expect(clampedArm.y).toBe(PROFESSOR_JOINT_LIMITS.leftArm.minY);
    expect(clampedArm.z).toBe(PROFESSOR_JOINT_LIMITS.leftArm.maxZ);

    const clampedNaN = clampJointEuler("head", { x: Number.NaN, y: 0.2, z: -2 });
    expect(clampedNaN.x).toBe(0);
    expect(clampedNaN.y).toBeCloseTo(0.2, 5);
    expect(clampedNaN.z).toBe(PROFESSOR_JOINT_LIMITS.head.minZ);
  });
});
