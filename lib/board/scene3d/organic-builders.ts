"use client";

import * as THREE from "three";
import { evalMathExprSafe } from "@/lib/board/math-presets";
import { solveAnatomyRigPose } from "@/lib/board/rig-solver";
import type {
  AnatomyRigModelId,
  LessonSection,
  LessonTone,
  Procedural3DBlueprintId,
} from "@/types/lesson-board";
import type { BuiltSceneResult } from "./chemistry-builder";
import { createBandTube, createSegmentCylinder, disposeObject3D } from "./studio-lighting";

/**
 * Generates sculpted organic LatheGeometry long bone with flared proximal/distal epiphyses
 * and tapered diaphysis shaft (replaces plain cylinders in joint exam rigs).
 */
function createOsteologicalBone(
  a: [number, number, number],
  b: [number, number, number],
  radius: number,
  material: THREE.Material
): THREE.Mesh {
  const start = new THREE.Vector3(...a);
  const end = new THREE.Vector3(...b);
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = Math.max(0.05, dir.length());

  const pts: THREE.Vector2[] = [];
  const segs = 16;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const epiphysealFlare =
      Math.exp(-Math.pow(t / 0.14, 2)) * 0.48 +
      Math.exp(-Math.pow((1 - t) / 0.14, 2)) * 0.44;
    const r = radius * (0.82 + epiphysealFlare) * Math.sin(Math.min(1, Math.max(0.06, t)) * Math.PI * 0.94 + 0.08);
    pts.push(new THREE.Vector2(Math.max(0.005, r), (t - 0.5) * len));
  }

  const geom = new THREE.LatheGeometry(pts, 20);
  const mesh = new THREE.Mesh(geom, material);
  mesh.position.copy(start).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

/**
 * Creates a true biconcave discoid red blood cell geometry via LatheGeometry.
 */
function createBiconcaveRbcGeometry(scale = 0.068): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const rNorm = 0.5 + 0.5 * Math.cos(theta);
    const yHalf =
      Math.sin(theta) *
      (0.18 + 0.36 * rNorm * rNorm) *
      scale;
    pts.push(new THREE.Vector2(Math.max(0.002, rNorm * scale), yHalf));
  }
  return new THREE.LatheGeometry(pts, 20);
}

/**
 * Creates an organically displaced cellular lobule / acinar cluster geometry (zero bare spheres).
 */
function createDisplacedOrganLobule(
  radius: number,
  amp: number,
  freq: number,
  detail = 2
): THREE.IcosahedronGeometry {
  const geom = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const lobe =
      1 +
      amp *
        Math.sin((x / len) * freq + 0.6) *
        Math.cos((y / len) * freq - 0.4) +
      amp * 0.55 * Math.sin((z / len) * (freq * 1.4));
    pos.setXYZ(i, x * lobe, y * lobe, z * lobe);
  }
  geom.computeVertexNormals();
  return geom;
}

export function buildArticulatedAnatomyRig(params: {
  model: AnatomyRigModelId;
  pose?: Record<string, number>;
  highlight?: string[];
  selectedStructId?: string | null;
}): BuiltSceneResult {
  const root = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const anchors: BuiltSceneResult["anchors"] = [];
  const pose = solveAnatomyRigPose(params.model, params.pose || {}, params.highlight);

  const boneMat = new THREE.MeshPhysicalMaterial({
    color: 0xf1e6d2,
    roughness: 0.62,
    metalness: 0.04,
    clearcoat: 0.16,
  });
  const contextBoneMat = new THREE.MeshPhysicalMaterial({
    color: 0xcbd5e1,
    roughness: 0.72,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });

  const register = (
    obj: THREE.Object3D,
    id: string,
    label: string,
    tone: LessonTone,
    pos: [number, number, number]
  ) => {
    obj.userData = { id, label };
    pickables.push(obj);
    anchors.push({ id, label, tone, worldPos: new THREE.Vector3(...pos) });
  };

  if (pose.bones.length > 0) {
    for (const b of pose.bones) {
      const mesh = createOsteologicalBone(
        b.start,
        b.end,
        b.radius,
        b.context ? contextBoneMat : boneMat
      );
      root.add(mesh);
      mesh.userData = { id: b.id, label: b.label };
      pickables.push(mesh);
    }

    for (const band of pose.bands) {
      const color =
        band.id === params.selectedStructId
          ? 0xff4c00
          : band.tone === "pathology"
          ? 0xef4444
          : band.tension > 0.72
          ? 0xf59e0b
          : 0x3b82f6;
      const bandMat = new THREE.MeshPhysicalMaterial({
        color,
        emissive: band.active ? color : 0x000000,
        emissiveIntensity: band.active ? 0.25 : 0,
        roughness: 0.36,
        clearcoat: 0.28,
        transparent: !band.active,
        opacity: band.active ? 0.96 : 0.48,
      });
      const tube = createBandTube(band.path, band.baseRadius, bandMat);
      root.add(tube);
      tube.userData = { id: band.id, label: band.label };
      pickables.push(tube);
    }

    if (pose.goniometer) {
      const { vertex, armA, armB } = pose.goniometer;
      const lineGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(...armA).lerp(new THREE.Vector3(...vertex), 0.55),
        new THREE.Vector3(...vertex),
        new THREE.Vector3(...armB).lerp(new THREE.Vector3(...vertex), 0.55),
      ]);
      root.add(new THREE.Line(lineGeom, new THREE.LineBasicMaterial({ color: 0x38bdf8 })));
    }
  } else if (params.model === "skull") {
    const craniumMat = new THREE.MeshPhysicalMaterial({
      color: 0xf1e6d2,
      roughness: 0.56,
      clearcoat: 0.18,
    });
    const maxillaMat = new THREE.MeshPhysicalMaterial({
      color: 0xebdcb9,
      roughness: 0.62,
      clearcoat: 0.14,
    });
    const darkSocketMat = new THREE.MeshStandardMaterial({
      color: 0x16141a,
      roughness: 0.92,
    });
    const toothMat = new THREE.MeshPhysicalMaterial({
      color: 0xfefce8,
      roughness: 0.25,
      clearcoat: 0.5,
    });
    const jawRad = (pose.angleDeg * Math.PI) / 180;

    // Cranial vault & occiput
    const vault = new THREE.Mesh(new THREE.SphereGeometry(0.42, 28, 22), craniumMat);
    vault.scale.set(0.88, 0.88, 1.08);
    vault.position.set(0, 0.28, -0.06);
    root.add(vault);
    register(vault, "cranium", "Cranium & Parietal Vault", "neutral", [0, 0.52, -0.05]);

    // Upper face / maxilla
    const midFace = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.34, 20), maxillaMat);
    midFace.scale.set(1.06, 1, 0.95);
    midFace.position.set(0, 0.0, 0.22);
    root.add(midFace);
    register(midFace, "maxilla", "Maxilla & Zygomatic Arch", "neutral", [0.3, 0.02, 0.36]);

    // Orbits & bilateral zygomatic arches
    for (const side of [-1, 1]) {
      const orbit = new THREE.Mesh(new THREE.SphereGeometry(0.088, 16, 16), darkSocketMat);
      orbit.scale.set(1.05, 0.9, 0.55);
      orbit.position.set(side * 0.14, 0.14, 0.35);
      root.add(orbit);
      if (side === -1) {
        register(orbit, "orbit", "Orbital Cavity", "normal", [-0.22, 0.16, 0.44]);
      }

      const browRim = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.022, 10, 22), craniumMat);
      browRim.position.set(side * 0.14, 0.14, 0.35);
      root.add(browRim);

      const zygoma = createBandTube(
        [[side * 0.22, 0.08, 0.28], [side * 0.34, 0.06, 0.12], [side * 0.32, 0.08, -0.06]],
        0.028,
        craniumMat
      );
      root.add(zygoma);

      const tmjCap = new THREE.Mesh(
        new THREE.SphereGeometry(0.045, 14, 14),
        new THREE.MeshPhysicalMaterial({ color: 0xff6b2c, emissive: 0xff4c00, emissiveIntensity: 0.25, roughness: 0.35 })
      );
      tmjCap.position.set(side * 0.27, -0.02, 0.02);
      root.add(tmjCap);
      if (side === 1) {
        register(tmjCap, "tmj", "Temporomandibular Joint (TMJ)", "pathology", [0.34, -0.04, 0.04]);
      }
    }

    // Nasal septum cavity
    const nasal = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.14, 12), darkSocketMat);
    nasal.scale.set(0.8, 1, 0.45);
    nasal.position.set(0, 0.02, 0.4);
    root.add(nasal);

    // Upper dental arch
    const upperTeeth = createBandTube(
      [[-0.14, -0.15, 0.27], [-0.08, -0.15, 0.38], [0, -0.15, 0.41], [0.08, -0.15, 0.38], [0.14, -0.15, 0.27]],
      0.028,
      toothMat
    );
    root.add(upperTeeth);

    // Articulated mandible pivoting around bilateral TMJ condyles
    const jawPivot = new THREE.Group();
    jawPivot.position.set(0, -0.02, 0.02);
    jawPivot.rotation.x = jawRad;
    const jawArch = createBandTube(
      [
        [-0.27, 0.0, 0.0],
        [-0.25, -0.22, 0.04],
        [-0.14, -0.32, 0.24],
        [0, -0.34, 0.35],
        [0.14, -0.32, 0.24],
        [0.25, -0.22, 0.04],
        [0.27, 0.0, 0.0],
      ],
      0.044,
      maxillaMat
    );
    jawPivot.add(jawArch);
    const lowerTeeth = createBandTube(
      [[-0.13, -0.22, 0.23], [-0.07, -0.22, 0.33], [0, -0.22, 0.36], [0.07, -0.22, 0.33], [0.13, -0.22, 0.23]],
      0.024,
      toothMat
    );
    jawPivot.add(lowerTeeth);
    root.add(jawPivot);
    register(jawArch, "mandible", "Mandible Body & Ramus", "normal", [0, -0.44, 0.38]);
  } else if (params.model === "skeleton") {
    const skelMat = new THREE.MeshPhysicalMaterial({
      color: 0xf1e6d2,
      roughness: 0.58,
      clearcoat: 0.16,
    });
    const jointCartMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      roughness: 0.36,
      transparent: true,
      opacity: 0.72,
    });
    const flexRad = (pose.angleDeg * Math.PI) / 180;

    // Upper body axial trunk pivots around pelvis at (0, -0.06, 0)
    const upperTrunk = new THREE.Group();
    upperTrunk.position.set(0, -0.06, 0);
    upperTrunk.rotation.x = flexRad * 0.45;
    root.add(upperTrunk);

    const skullCap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 18), skelMat);
    skullCap.scale.set(0.86, 1.02, 1.05);
    skullCap.position.set(0, 0.95, 0.03);
    upperTrunk.add(skullCap);
    register(skullCap, "axial_cranium", "Cranium & Cervical Spine", "neutral", [0, 0.92, 0.08]);

    // Vertebral column
    const spineCol = createSegmentCylinder([0, 0.04, -0.04], [0, 0.8, -0.03], 0.044, skelMat);
    upperTrunk.add(spineCol);

    // Sternum + Thoracic Ribcage (6 pairs)
    const sternumMesh = createSegmentCylinder([0, 0.36, 0.18], [0, 0.64, 0.16], 0.036, skelMat);
    upperTrunk.add(sternumMesh);
    for (let r = 0; r < 6; r++) {
      const y = 0.32 + r * 0.065;
      const w = 0.22 + Math.sin(((r + 1) / 7) * Math.PI) * 0.08;
      for (const side of [-1, 1]) {
        const rib = createBandTube(
          [
            [side * 0.03, y + 0.02, -0.04],
            [side * w, y, 0.05],
            [side * (r > 1 ? 0.04 : w * 0.55), y - 0.03, 0.17],
          ],
          0.015,
          skelMat
        );
        upperTrunk.add(rib);
      }
    }
    register(sternumMesh, "thoracic_cage", "Thoracic Ribcage & Sternum", "normal", [0, 0.46, 0.24]);

    // Shoulder girdle & arms
    for (const side of [-1, 1]) {
      const clav = createBandTube(
        [[0, 0.68, 0.14], [side * 0.16, 0.72, 0.1], [side * 0.31, 0.68, 0.02]],
        0.02,
        skelMat
      );
      upperTrunk.add(clav);
      const humerus = createOsteologicalBone([side * 0.31, 0.68, 0.02], [side * 0.38, 0.3, 0.03], 0.034, skelMat);
      const radius = createOsteologicalBone([side * 0.38, 0.3, 0.03], [side * 0.42, -0.02, 0.08], 0.026, skelMat);
      upperTrunk.add(humerus, radius);
      if (side === 1) {
        register(humerus, "upper_limb", "Humerus & Radius", "normal", [0.5, 0.36, 0.06]);
      }
    }

    // Pelvic girdle & Lower limbs
    const pelvisRing = createBandTube(
      [
        [-0.22, -0.02, 0.06],
        [-0.26, 0.06, -0.02],
        [0, 0.02, -0.06],
        [0.26, 0.06, -0.02],
        [0.22, -0.02, 0.06],
        [0, -0.14, 0.1],
        [-0.22, -0.02, 0.06],
      ],
      0.042,
      skelMat
    );
    root.add(pelvisRing);
    register(pelvisRing, "pelvis_girdle", "Pelvic Girdle & Sacrum", "neutral", [0, -0.06, 0.12]);

    for (const side of [-1, 1]) {
      const hipBall = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 12), jointCartMat);
      hipBall.position.set(side * 0.18, -0.1, 0.04);
      const femur = createOsteologicalBone([side * 0.18, -0.1, 0.04], [side * 0.15, -0.52, 0.04], 0.04, skelMat);
      const tibia = createOsteologicalBone([side * 0.15, -0.52, 0.04], [side * 0.15, -0.92, 0.02], 0.032, skelMat);
      root.add(hipBall, femur, tibia);
      if (side === -1) {
        register(femur, "lower_limb", "Femur & Tibia", "neutral", [-0.22, -0.58, 0.08]);
      }
    }
  } else {
    // Organic visceral fallback only if custom rig called without GLB pack
    const sculptedOrgan = new THREE.Mesh(
      createDisplacedOrganLobule(0.42, 0.16, 4.2, 3),
      new THREE.MeshPhysicalMaterial({
        color: 0xe11d48,
        roughness: 0.36,
        clearcoat: 0.32,
      })
    );
    root.add(sculptedOrgan);
    register(sculptedOrgan, "core", `${params.model.toUpperCase()} Anatomy`, "normal", [0, 0.45, 0.25]);
  }

  for (const lm of pose.landmarks) {
    if (!anchors.some((a) => a.id === lm.id)) {
      anchors.push({
        id: lm.id,
        label: lm.label,
        tone: lm.tone,
        worldPos: new THREE.Vector3(...lm.pos),
      });
    }
  }

  return {
    root,
    pickables,
    anchors,
    animate: () => {},
    dispose: () => disposeObject3D(root),
  };
}

export function buildOrganicProceduralScene(params: {
  blueprint: Procedural3DBlueprintId;
  intensity: number;
  severity: number;
  fxy?: string;
}): BuiltSceneResult {
  const { blueprint, intensity, severity, fxy } = params;
  const root = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const anchors: BuiltSceneResult["anchors"] = [];
  const particles: Array<{ mesh: THREE.Mesh; phase: number; speed: number; mode?: string }> = [];
  let waveRing: THREE.Mesh | null = null;

  const register = (
    obj: THREE.Object3D,
    id: string,
    label: string,
    tone: LessonTone,
    pos: [number, number, number]
  ) => {
    obj.userData = { id, label };
    pickables.push(obj);
    anchors.push({ id, label, tone, worldPos: new THREE.Vector3(...pos) });
  };

  if (blueprint === "glandular-acinus") {
    const reserveFactor = Math.max(0.45, 1 - severity * 0.45);
    const acinusMat = new THREE.MeshPhysicalMaterial({
      color: severity > 0.55 ? 0xfb7185 : 0xf472b6,
      emissive: severity > 0.55 ? 0x9f1239 : 0x831843,
      emissiveIntensity: 0.16,
      roughness: 0.34,
      clearcoat: 0.32,
      transparent: true,
      opacity: 0.88,
    });
    const ductMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.18,
      roughness: 0.34,
      clearcoat: 0.3,
      transparent: true,
      opacity: 0.72,
    });

    const mainDuct = createBandTube(
      [[0, 0.08, 0], [0.48, 0.12, 0.04], [0.98, 0.06, -0.02]],
      0.105,
      ductMat
    );
    const upperBranch = createBandTube(
      [[-0.62, 0.42, 0.14], [-0.28, 0.26, 0.06], [0.04, 0.08, 0]],
      0.066,
      ductMat
    );
    const lowerBranch = createBandTube(
      [[-0.6, -0.36, -0.14], [-0.26, -0.18, -0.06], [0.04, 0.08, 0]],
      0.066,
      ductMat
    );
    root.add(mainDuct, upperBranch, lowerBranch);
    register(mainDuct, "duct", "Collecting Salivary Duct", "normal", [0.62, 0.28, 0.12]);

    const lobuleGeom = createDisplacedOrganLobule(0.18 * reserveFactor, 0.18, 5, 2);
    const aciniCoords: [number, number, number][] = [
      [-0.78, 0.48, 0.16],
      [-0.58, 0.58, -0.05],
      [-0.86, 0.26, -0.06],
      [-0.76, -0.44, -0.14],
      [-0.56, -0.52, 0.08],
      [-0.84, -0.22, 0.12],
    ];
    aciniCoords.forEach((pos, idx) => {
      const acinus = new THREE.Mesh(lobuleGeom, acinusMat);
      acinus.position.set(...pos);
      acinus.rotation.set(idx * 0.7, idx * 1.1, 0);
      root.add(acinus);
      if (idx === 0) {
        register(acinus, "acini", "Secretory Acinar Lobules", severity > 0.5 ? "pathology" : "normal", [-0.72, 0.66, 0.2]);
      } else {
        acinus.userData = { id: "acini", label: "Secretory Acinar Lobules" };
        pickables.push(acinus);
      }
    });

    if (severity > 0.12) {
      const lymphGeom = createDisplacedOrganLobule(0.052 + severity * 0.024, 0.14, 4, 1);
      const lymphMat = new THREE.MeshPhysicalMaterial({
        color: 0xa855f7,
        emissive: 0x7e22ce,
        emissiveIntensity: 0.35,
        roughness: 0.3,
        clearcoat: 0.28,
      });
      const count = Math.max(5, Math.round(severity * 16));
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        const ringR = 0.2 + (i % 2) * 0.06;
        const lymph = new THREE.Mesh(lymphGeom, lymphMat);
        lymph.position.set(-0.1 + (i % 3) * 0.12, 0.08 + Math.sin(ang) * ringR, Math.cos(ang) * ringR);
        root.add(lymph);
        if (i === 0) {
          register(lymph, "infiltrate", "Periductal Lymphocytic Infiltrate", "pathology", [-0.08, -0.34, 0.25]);
        }
      }
    }

    const salivaMat = new THREE.MeshStandardMaterial({ color: 0x5eead4, emissive: 0x14b8a6, emissiveIntensity: 0.55 });
    const flowSpeed = Math.max(0.06, 0.32 * intensity * (1 - severity * 0.72));
    const dropGeom = new THREE.SphereGeometry(0.038, 12, 12);
    for (let i = 0; i < 12; i++) {
      const drop = new THREE.Mesh(dropGeom, salivaMat);
      root.add(drop);
      particles.push({ mesh: drop, phase: i / 12, speed: flowSpeed, mode: "gland-duct" });
    }
  } else if (blueprint === "tumor-architecture") {
    const malignant = severity >= 0.45;
    // Sculpted undulating basement membrane sheet (NO flat BoxGeometry slab)
    const bmGeom = new THREE.PlaneGeometry(2.05, 1.35, 24, 16);
    bmGeom.rotateX(-Math.PI / 2);
    const bmPos = bmGeom.attributes.position;
    for (let i = 0; i < bmPos.count; i++) {
      const vx = bmPos.getX(i);
      const vz = bmPos.getZ(i);
      bmPos.setY(i, Math.sin(vx * 3.1) * Math.cos(vz * 3.4) * 0.045);
    }
    bmGeom.computeVertexNormals();
    const bmPlane = new THREE.Mesh(
      bmGeom,
      new THREE.MeshPhysicalMaterial({
        color: malignant ? 0xf59e0b : 0x38bdf8,
        transparent: true,
        opacity: 0.48,
        roughness: 0.42,
        side: THREE.DoubleSide,
      })
    );
    bmPlane.position.y = -0.22;
    root.add(bmPlane);
    register(bmPlane, "basement", "Basement Membrane Boundary", malignant ? "pathology" : "normal", [0.75, -0.24, 0.35]);

    const vesselPath = createBandTube(
      [[-0.95, -0.52, 0.15], [-0.3, -0.42, 0.05], [0.25, malignant ? -0.1 : -0.45, -0.05], [0.95, -0.52, -0.15]],
      0.036,
      new THREE.MeshPhysicalMaterial({ color: 0xef4444, emissive: 0xb91c1c, emissiveIntensity: malignant ? 0.35 : 0.12, roughness: 0.38, clearcoat: 0.3 })
    );
    root.add(vesselPath);
    register(vesselPath, "vessels", malignant ? "Tumor Angiogenesis" : "Stromal Microvessels", malignant ? "pathology" : "normal", [-0.65, -0.52, 0.25]);

    const mass = new THREE.Mesh(
      createDisplacedOrganLobule(0.4, malignant ? 0.26 : 0.08, malignant ? 6.2 : 3.0, 3),
      new THREE.MeshPhysicalMaterial({
        color: malignant ? 0xe11d48 : 0x3b82f6,
        emissive: malignant ? 0x881337 : 0x1d4ed8,
        emissiveIntensity: 0.24,
        roughness: 0.34,
        clearcoat: 0.32,
      })
    );
    mass.position.set(0, 0.22, 0);
    root.add(mass);
    register(mass, "mass", malignant ? "Infiltrative Carcinoma Mass" : "Circumscribed Benign Adenoma", malignant ? "pathology" : "normal", [0.42, 0.58, 0.18]);

    const capsule = new THREE.Mesh(
      createDisplacedOrganLobule(0.55, 0.05, 3, 2),
      new THREE.MeshPhysicalMaterial({
        color: malignant ? 0xf97316 : 0x10b981,
        transparent: true,
        opacity: malignant ? 0.16 : 0.3,
        wireframe: malignant,
        depthWrite: false,
      })
    );
    capsule.position.set(0, 0.24, 0);
    root.add(capsule);
    register(capsule, "capsule", malignant ? "Breached Fibrous Capsule" : "Intact Fibrous Capsule", malignant ? "pathology" : "normal", [-0.55, 0.56, 0.22]);

    const nutGeom = new THREE.SphereGeometry(0.034, 10, 10);
    const nutMat = new THREE.MeshStandardMaterial({ color: 0xfca5a5, emissive: 0xef4444, emissiveIntensity: 0.4 });
    for (let i = 0; i < 10; i++) {
      const p = new THREE.Mesh(nutGeom, nutMat);
      root.add(p);
      particles.push({ mesh: p, phase: i / 10, speed: 0.24 * intensity, mode: "tumor-vessel" });
    }
  } else if (blueprint === "receptor-membrane") {
    // Undulating phospholipid bilayer + authentic 7-TM GPCR helical bundle
    const headGeom = new THREE.SphereGeometry(0.055, 12, 12);
    const lipidMat = new THREE.MeshPhysicalMaterial({ color: 0xfcd34d, roughness: 0.42, clearcoat: 0.25 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.6 });

    for (let ix = -4; ix <= 4; ix++) {
      for (let iz = -2; iz <= 2; iz++) {
        if (Math.abs(ix) <= 1 && Math.abs(iz) <= 1) continue;
        const x = ix * 0.21;
        const z = iz * 0.21;
        const wave = Math.sin(x * 2.4 + z * 1.8) * 0.035;
        const topHead = new THREE.Mesh(headGeom, lipidMat);
        topHead.position.set(x, 0.2 + wave, z);
        const botHead = new THREE.Mesh(headGeom, lipidMat);
        botHead.position.set(x, -0.2 + wave, z);
        root.add(topHead, botHead);
        root.add(createSegmentCylinder([x, 0.16 + wave, z], [x, -0.16 + wave, z], 0.012, tailMat, 1));
      }
    }

    // 7-Transmembrane Alpha-Helical GPCR Bundle (7 coiled ribbons around central pore)
    const gpcrGroup = new THREE.Group();
    const poreSpread = 0.16 + (intensity - 0.5) * 0.06 * (1 - severity * 0.65);
    const helixColors = [0x3b82f6, 0x2563eb, 0x38bdf8, 0x0ea5e9, 0x60a5fa, 0x1d4ed8, 0x818cf8];
    for (let h = 0; h < 7; h++) {
      const ang = (h / 7) * Math.PI * 2;
      const cx = Math.cos(ang) * poreSpread;
      const cz = Math.sin(ang) * poreSpread;
      const helixPts: [number, number, number][] = [];
      for (let k = 0; k <= 14; k++) {
        const t = k / 14;
        const coilA = ang + t * Math.PI * 5;
        helixPts.push([
          cx + Math.cos(coilA) * 0.042,
          -0.36 + t * 0.72,
          cz + Math.sin(coilA) * 0.042,
        ]);
      }
      const helixMesh = createBandTube(
        helixPts,
        0.028,
        new THREE.MeshPhysicalMaterial({
          color: helixColors[h],
          emissive: 0x1e3a8a,
          emissiveIntensity: 0.2,
          roughness: 0.3,
          clearcoat: 0.35,
        }),
        32,
        10
      );
      gpcrGroup.add(helixMesh);
      if (h === 0) {
        register(helixMesh, "channel", "7-TM Receptor / Ion Pore", "normal", [0, 0.45, 0.25]);
      }
    }
    root.add(gpcrGroup);

    const ionGeom = new THREE.SphereGeometry(0.044, 12, 12);
    const ionMat = new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x059669, emissiveIntensity: 0.5 });
    for (let i = 0; i < 10; i++) {
      const ion = new THREE.Mesh(ionGeom, ionMat);
      root.add(ion);
      particles.push({ mesh: ion, phase: i / 10, speed: 0.34 * intensity, mode: "ion-pore" });
    }
  } else if (blueprint === "vessel-flow" || blueprint === "immune-cascade") {
    const vesselPts: [number, number, number][] = [
      [-1.05, 0.08, 0.08],
      [-0.35, 0.14, 0],
      [0.35, 0.02, -0.06],
      [1.05, 0.1, 0.04],
    ];
    const lumen = createBandTube(
      vesselPts,
      0.34,
      new THREE.MeshPhysicalMaterial({
        color: 0xf87171,
        transparent: true,
        opacity: 0.28,
        roughness: 0.3,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      36,
      24
    );
    root.add(lumen);
    register(lumen, "lumen", "Vascular Endothelial Lumen", "normal", [-0.62, 0.48, 0.15]);

    if (blueprint === "vessel-flow" && severity > 0.08) {
      const plaque = new THREE.Mesh(
        createDisplacedOrganLobule(0.24 * (0.45 + severity), 0.18, 4.5, 2),
        new THREE.MeshPhysicalMaterial({
          color: 0xfbbf24,
          emissive: 0xd97706,
          emissiveIntensity: 0.22,
          roughness: 0.45,
          clearcoat: 0.2,
        })
      );
      plaque.scale.set(1.65, 0.72, 0.95);
      plaque.position.set(0, -0.18, 0);
      root.add(plaque);
      register(plaque, "plaque", `Atheromatous Plaque (${Math.round(severity * 85)}% Stenosis)`, "pathology", [0, -0.25, 0.28]);
    } else if (blueprint === "immune-cascade") {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.42 + severity * 0.2, 0.028, 12, 36),
        new THREE.MeshStandardMaterial({
          color: 0xf59e0b,
          emissive: 0xd97706,
          emissiveIntensity: 0.45,
          transparent: true,
          opacity: 0.72,
        })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0.15, -0.45, 0);
      root.add(ring);
      waveRing = ring;
      register(ring, "cytokines", "Chemokine Extravasation Focus", "pathology", [0.45, -0.42, 0.24]);
    }

    // Authentic Biconcave Discoid Erythrocytes / Immune Leukocytes
    const rbcGeom = createBiconcaveRbcGeometry(0.068);
    const rbcMat = new THREE.MeshPhysicalMaterial({ color: 0xe11d48, roughness: 0.34, clearcoat: 0.35 });
    const wbcGeom = createDisplacedOrganLobule(0.065, 0.22, 6, 1);
    const wbcMat = new THREE.MeshPhysicalMaterial({ color: 0xe0f2fe, emissive: 0x38bdf8, emissiveIntensity: 0.35, roughness: 0.32 });

    for (let i = 0; i < 16; i++) {
      const isWbc = blueprint === "immune-cascade" && i % 3 === 0;
      const cell = new THREE.Mesh(isWbc ? wbcGeom : rbcGeom, isWbc ? wbcMat : rbcMat);
      cell.rotation.set(i * 0.5, i * 0.8, 0.4);
      root.add(cell);
      if (isWbc && anchors.length < 3) {
        register(cell, "leukocytes", "Leukocyte Margination & Diapedesis", "pathology", [0, 0.02, 0.24]);
      }
      particles.push({
        mesh: cell,
        phase: i / 16,
        speed: 0.2 * intensity,
        mode: isWbc && severity > 0.25 ? "diapedesis" : "margination",
      });
    }
  } else if (blueprint === "action-potential-axon") {
    const axon = createBandTube(
      [[-1.15, 0, 0], [-0.4, 0.04, 0.02], [0.4, -0.03, -0.02], [1.15, 0, 0]],
      0.13,
      new THREE.MeshPhysicalMaterial({ color: 0xfef08a, roughness: 0.4, clearcoat: 0.25 })
    );
    root.add(axon);

    const sheathPts: THREE.Vector2[] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const r = 0.14 + Math.sin(t * Math.PI) * 0.11;
      sheathPts.push(new THREE.Vector2(r, (t - 0.5) * 0.48));
    }
    const sheathGeom = new THREE.LatheGeometry(sheathPts, 24);
    sheathGeom.rotateZ(Math.PI / 2);
    const sheathMat = new THREE.MeshPhysicalMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: Math.max(0.28, 0.78 - severity * 0.45),
      roughness: 0.3,
      clearcoat: 0.35,
    });
    for (const sx of [-0.72, 0, 0.72]) {
      const sheath = new THREE.Mesh(sheathGeom, sheathMat);
      sheath.position.set(sx, 0, 0);
      root.add(sheath);
    }

    const wave = new THREE.Mesh(
      new THREE.TorusGeometry(0.27, 0.042, 16, 36),
      new THREE.MeshStandardMaterial({ color: 0xff4c00, emissive: 0xff4c00, emissiveIntensity: 0.68 })
    );
    wave.rotation.y = Math.PI / 2;
    root.add(wave);
    waveRing = wave;
    register(axon, "axon", "Myelinated Axon & Nodes of Ranvier", "normal", [-0.4, 0.35, 0.15]);
    register(wave, "wave", "Saltatory Depolarization Wavefront", "pathology", [0.4, 0.35, 0.15]);
  } else if (blueprint === "3d-surface-field") {
    const expr = fxy || "(x^2 + y^2) * 0.35 - 0.3";
    const segs = 32;
    const geom = new THREE.PlaneGeometry(1.85, 1.85, segs, segs);
    geom.rotateX(-Math.PI / 2);
    const posAttr = geom.attributes.position;
    const colors: number[] = [];
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      const vy = Math.max(-0.7, Math.min(0.95, evalMathExprSafe(expr, { x: vx, y: vz }, 0)));
      posAttr.setY(i, vy);
      const t = Math.max(0, Math.min(1, (vy + 0.4) / 1.1));
      colors.push(0.15 + t * 0.8, 0.35 + (1 - t) * 0.45, 0.9 - t * 0.6);
    }
    geom.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geom.computeVertexNormals();
    const surfaceMesh = new THREE.Mesh(
      geom,
      new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.4, clearcoat: 0.2 })
    );
    root.add(surfaceMesh);
    register(surfaceMesh, "surface", "3D Mathematical Response Surface", "normal", [0, 0.52, 0]);
  } else {
    // Zero-Cube Capillary & Interstitial Tissue Exchange Bed (replaces old BoxGeometry cubes!)
    const capillary = createBandTube(
      [[-0.95, 0.28, -0.1], [-0.3, 0.36, 0.12], [0.35, 0.24, 0.06], [0.95, 0.32, -0.08]],
      0.19,
      new THREE.MeshPhysicalMaterial({
        color: 0x3b82f6,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.18,
        roughness: 0.3,
        clearcoat: 0.3,
        transparent: true,
        opacity: 0.46,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      36,
      24
    );
    root.add(capillary);
    register(capillary, "comp_a", "Vascular / Upstream Compartment", "normal", [-0.55, 0.58, 0.2]);

    // Endothelial fenestration / basement barrier torus rings along capillary
    const barrierMat = new THREE.MeshPhysicalMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.22,
      roughness: 0.38,
    });
    for (const bx of [-0.42, 0.05, 0.48]) {
      const fenestra = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.02, 12, 28), barrierMat);
      fenestra.rotation.y = Math.PI / 2;
      fenestra.position.set(bx, 0.3, 0.04);
      root.add(fenestra);
    }

    // Organic sculpted parenchymal / interstitial cells receiving diffusing solutes
    const tissueMat = new THREE.MeshPhysicalMaterial({
      color: severity > 0.5 ? 0xef4444 : 0x10b981,
      emissive: severity > 0.5 ? 0x7f1d1d : 0x065f46,
      emissiveIntensity: 0.16,
      roughness: 0.36,
      clearcoat: 0.28,
      transparent: true,
      opacity: 0.72,
    });
    const cellGeom = createDisplacedOrganLobule(0.24, 0.18, 4.5, 2);
    const cellPositions: [number, number, number][] = [
      [-0.54, -0.34, 0.16],
      [0.04, -0.4, -0.12],
      [0.58, -0.32, 0.14],
    ];
    cellPositions.forEach((cp, idx) => {
      const cell = new THREE.Mesh(cellGeom, tissueMat);
      cell.position.set(...cp);
      cell.rotation.y = idx * 1.1;
      root.add(cell);
      if (idx === 2) {
        register(cell, "comp_b", "Target Parenchymal Compartment", severity > 0.5 ? "pathology" : "normal", [0.55, -0.25, 0.25]);
      }
    });

    const pGeom = new THREE.SphereGeometry(0.04, 10, 10);
    const pMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.45 });
    for (let i = 0; i < 14; i++) {
      const p = new THREE.Mesh(pGeom, pMat);
      root.add(p);
      particles.push({ mesh: p, phase: i / 14, speed: 0.24 * intensity, mode: "exchange" });
    }
  }

  return {
    root,
    pickables,
    anchors,
    animate: (tSec) => {
      if (waveRing) {
        if (blueprint === "immune-cascade") {
          const s = 1 + Math.sin(tSec * 2.8) * 0.14;
          waveRing.scale.set(s, s, 1);
        } else {
          const u = ((tSec * 0.55) % 1) * 2.1 - 1.05;
          waveRing.position.x = u;
        }
      }
      for (const p of particles) {
        const u = (p.phase + tSec * p.speed) % 1;
        if (p.mode === "gland-duct") {
          const branch = p.phase < 0.5 ? 1 : -1;
          if (u < 0.45) {
            const k = u / 0.45;
            p.mesh.position.set(-0.6 + k * 0.64, branch * (0.38 * (1 - k)) + 0.08, branch * (0.13 * (1 - k)));
          } else {
            const k = (u - 0.45) / 0.55;
            p.mesh.position.set(0.04 + k * 0.92, 0.08 + Math.sin(p.phase * 15) * 0.03, Math.cos(p.phase * 15) * 0.03);
          }
        } else if (p.mode === "tumor-vessel") {
          p.mesh.position.set(-0.9 + u * 1.8, -0.46 + Math.sin(u * Math.PI) * 0.25, Math.cos(p.phase * 12) * 0.06);
        } else if (p.mode === "diapedesis") {
          const drop = Math.max(0, (u - 0.35) / 0.65);
          p.mesh.position.set(-0.45 + u * 0.95, 0.1 - drop * 0.62, Math.sin(p.phase * 10) * 0.14);
        } else if (p.mode === "margination") {
          p.mesh.position.set(-1.0 + u * 2.0, 0.08 + Math.sin(p.phase * 9 + tSec) * 0.09, Math.cos(p.phase * 9) * 0.12);
        } else if (p.mode === "ion-pore") {
          p.mesh.position.set(Math.sin(p.phase * 12) * 0.07, 0.55 - u * 1.1, Math.cos(p.phase * 12) * 0.07);
        } else if (p.mode === "exchange") {
          const drop = Math.max(0, (u - 0.3) / 0.7);
          p.mesh.position.set(-0.8 + u * 1.6, 0.3 - drop * 0.64, Math.sin(p.phase * 14) * 0.12);
        } else {
          p.mesh.position.x = -1.0 + u * 2.0;
        }
      }
    },
    dispose: () => disposeObject3D(root),
  };
}

export function buildSmartConceptObservatory(params: {
  section: LessonSection;
  activeNodeId?: string | null;
  selectedStructId?: string | null;
}): BuiltSceneResult {
  const { section, activeNodeId, selectedStructId } = params;
  const root = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const anchors: BuiltSceneResult["anchors"] = [];
  const particles: Array<{ mesh: THREE.Mesh; a: THREE.Vector3; b: THREE.Vector3; mid: THREE.Vector3; phase: number; speed: number }> = [];

  for (const r of [0.55, 1.05]) {
    const stageRing = new THREE.Mesh(
      new THREE.RingGeometry(r - 0.012, r, 48),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.25, side: THREE.DoubleSide })
    );
    stageRing.rotation.x = -Math.PI / 2;
    stageRing.position.y = -0.58;
    root.add(stageRing);
  }

  const nodes = section.nodes;
  const count = Math.max(1, nodes.length);
  const nodeCoords: THREE.Vector3[] = [];

  nodes.forEach((n, idx) => {
    const angle = count === 1 ? 0 : -Math.PI * 0.65 + (idx / Math.max(1, count - 1)) * (Math.PI * 1.3);
    const radius = count <= 2 ? 0.68 : 0.92;
    const x = count === 1 ? 0 : Math.sin(angle) * radius;
    const z = count === 1 ? 0 : Math.cos(angle) * radius * 0.55 - 0.1;
    const baseY = -0.58;
    const pillarH = 0.42 + (idx % 2 === 0 ? 0.26 : 0.08);
    const y = baseY + pillarH;
    nodeCoords.push(new THREE.Vector3(x, y, z));

    const isActive = activeNodeId === n.id || selectedStructId === n.id;
    const col = isActive
      ? 0xff4c00
      : n.kind === "treatment"
      ? 0x10b981
      : n.tone === "pathology"
      ? 0xf43f5e
      : n.tone === "normal"
      ? 0x38bdf8
      : 0x94a3b8;

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.2, pillarH, 6),
      new THREE.MeshPhysicalMaterial({
        color: 0x161618,
        emissive: col,
        emissiveIntensity: isActive ? 0.35 : 0.12,
        roughness: 0.32,
        metalness: 0.35,
        transparent: true,
        opacity: 0.9,
      })
    );
    pedestal.position.set(x, baseY + pillarH * 0.5, z);
    root.add(pedestal);

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(isActive ? 0.145 : 0.115, 0),
      new THREE.MeshPhysicalMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: isActive ? 0.65 : 0.28,
        roughness: 0.2,
        metalness: 0.25,
        clearcoat: 0.4,
      })
    );
    crystal.position.set(x, y + 0.14, z);
    crystal.userData = { id: n.id, label: n.text };
    root.add(crystal);
    pickables.push(crystal);

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.22, 0.015, 10, 32),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: isActive ? 0.8 : 0.25 })
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.set(x, y + 0.02, z);
    root.add(halo);

    anchors.push({
      id: n.id,
      label: `${idx + 1} · ${n.text}`,
      tone: n.tone,
      worldPos: new THREE.Vector3(x, y + 0.32, z),
    });
  });

  const pulseGeom = new THREE.SphereGeometry(0.036, 10, 10);
  const pulseMat = new THREE.MeshStandardMaterial({ color: 0xff4c00, emissive: 0xff4c00, emissiveIntensity: 0.8 });

  for (let i = 0; i < nodeCoords.length - 1; i++) {
    const a = nodeCoords[i];
    const b = nodeCoords[i + 1];
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    mid.y += 0.28;
    const tube = createBandTube(
      [[a.x, a.y + 0.06, a.z], [mid.x, mid.y, mid.z], [b.x, b.y + 0.06, b.z]],
      0.016,
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.3, transparent: true, opacity: 0.72 })
    );
    root.add(tube);

    const pulse = new THREE.Mesh(pulseGeom, pulseMat);
    root.add(pulse);
    particles.push({
      mesh: pulse,
      a: a.clone().setY(a.y + 0.06),
      b: b.clone().setY(b.y + 0.06),
      mid,
      phase: i * 0.28,
      speed: 0.42,
    });
  }

  return {
    root,
    pickables,
    anchors,
    animate: (tSec) => {
      for (const p of particles) {
        const u = (p.phase + tSec * p.speed) % 1;
        const inv = 1 - u;
        p.mesh.position.set(
          inv * inv * p.a.x + 2 * inv * u * p.mid.x + u * u * p.b.x,
          inv * inv * p.a.y + 2 * inv * u * p.mid.y + u * u * p.b.y,
          inv * inv * p.a.z + 2 * inv * u * p.mid.z + u * u * p.b.z
        );
      }
    },
    dispose: () => disposeObject3D(root),
  };
}
