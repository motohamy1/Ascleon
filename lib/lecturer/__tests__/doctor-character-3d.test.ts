import { expect, it } from "vitest";
import { Mesh, Object3D, Raycaster, Vector3 } from "three";
import { buildDoctorAscleonCharacter, updateDoctorCharacterAnimation, disposeDoctorCharacter, type DoctorAnimationParams } from "../doctor-character-3d";

const frame: DoctorAnimationParams = {
  timeSec: 0.04, dt: 1 / 60, mood: "explaining", outputRms: 0, inputRms: 0,
  isSpeaking: false, isListening: false, isPaused: false,
};

it("keeps the skull stable when talking and raising brows", () => {
  const rig = buildDoctorAscleonCharacter();
  const head = rig.headMesh;
  const before = head.getVertexPosition(0, new Vector3());
  for (let i = 0; i < 30; i++) {
    updateDoctorCharacterAnimation(rig, { ...frame, mood: "questioning", outputRms: 0.3, isSpeaking: true });
  }
  expect(head.getVertexPosition(0, new Vector3()).distanceTo(before)).toBeLessThan(0.001);
  disposeDoctorCharacter(rig);
});

it("keeps both irises ahead of the skin and behind the glasses until a blink", () => {
  const rig = buildDoctorAscleonCharacter();
  rig.root.updateMatrixWorld();
  for (const sign of [-1, 1]) {
    const ray = new Raycaster(new Vector3(sign * 0.112, 0.232, 1), new Vector3(0, 0, -1));
    const hits = ray.intersectObjects([rig.headMesh, rig.eyeGazeGroup, rig.glassesGroup]);
    expect(hits[0].object.parent === rig.glassesGroup).toBe(true);
    expect(hits.find(hit => hit.object.parent !== rig.glassesGroup)?.object.name).toBe("HazelIris");
  }
  disposeDoctorCharacter(rig);
});

const world = (node: Object3D) => node.getWorldPosition(new Vector3());

it("aims a rigid stick from the gripping hand and lowers the arm on pause", () => {
  const rig = buildDoctorAscleonCharacter();
  const grip = rig.rightForearm.getObjectByName("PointerGrip");
  expect(grip).toBeDefined();
  const tip = grip!.getObjectByName("PointerTip")!;
  expect(tip).toBeInstanceOf(Mesh);
  const length = world(tip).distanceTo(world(grip!));
  expect(length).toBeGreaterThan(0.3);
  for (const y of [0.5, -0.7]) {
    const teachingTarget = { x: 1.4, y };
    for (let i = 0; i < 100; i++) {
      updateDoctorCharacterAnimation(rig, { ...frame, teachingTarget, mood: "drawing" });
    }
    const origin = world(grip!);
    const direction = world(tip).sub(origin);
    expect(direction.length()).toBeCloseTo(length);
    expect(direction.normalize().dot(new Vector3(1.4, y, origin.z).sub(origin).normalize())).toBeGreaterThan(0.995);
  }
  const raised = world(grip!).y;
  for (let i = 0; i < 80; i++) updateDoctorCharacterAnimation(rig, { ...frame, mood: "drawing", isPaused: true });
  expect(world(grip!).y).toBeLessThan(raised - 0.1);
  disposeDoctorCharacter(rig);
});
