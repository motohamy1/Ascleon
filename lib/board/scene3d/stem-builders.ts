"use client";

import * as THREE from "three";
import type { LabSceneDescriptor } from "@/types/lesson-board";
import type { BuiltSceneResult } from "./chemistry-builder";
import { createBandTube, createSegmentCylinder, disposeObject3D } from "./studio-lighting";

function addOutlines(mesh: THREE.Mesh, color = 0xe2e8f0) {
  const edges = new THREE.EdgesGeometry(mesh.geometry);
  const lines = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.72 })
  );
  mesh.add(lines);
}

/**
 * Interactive 3D Solids with live hinged 3D->2D Net Unfolding (unfold 0..1)
 * and exact surface area / volume computation.
 */
export function buildGeometry3D(params: {
  shape: Extract<LabSceneDescriptor, { tier: "geometry-3d" }>["shape"];
  unfold: number;
}): BuiltSceneResult {
  const { shape, unfold } = params;
  const root = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const anchors: BuiltSceneResult["anchors"] = [];
  const u = Math.max(0, Math.min(1, unfold));

  const faceMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.14,
    roughness: 0.28,
    clearcoat: 0.35,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });
  const accentFaceMat = new THREE.MeshPhysicalMaterial({
    color: 0xff4c00,
    emissive: 0xc2410c,
    emissiveIntensity: 0.16,
    roughness: 0.28,
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
  });

  if (shape === "cube") {
    const s = 0.72;
    const h = s / 2;
    const faceGeom = new THREE.PlaneGeometry(s, s);
    faceGeom.rotateX(-Math.PI / 2);

    // Base face stays horizontal at y = -h
    const base = new THREE.Mesh(faceGeom, accentFaceMat);
    base.position.set(0, -h, 0);
    addOutlines(base);
    base.userData = { id: "base", label: `Base Square (${s.toFixed(1)} × ${s.toFixed(1)})` };
    root.add(base);
    pickables.push(base);

    const angle = (Math.PI / 2) * (1 - u);
    const addHingeFace = (
      id: string,
      label: string,
      hingePos: [number, number, number],
      hingeAxis: "x" | "z",
      sign: 1 | -1,
      faceCenterOffset: [number, number, number],
      parent: THREE.Object3D
    ) => {
      const pivot = new THREE.Group();
      pivot.position.set(...hingePos);
      pivot.rotation[hingeAxis] = sign * angle;
      const mesh = new THREE.Mesh(faceGeom, faceMat);
      mesh.position.set(...faceCenterOffset);
      addOutlines(mesh);
      mesh.userData = { id, label };
      pivot.add(mesh);
      parent.add(pivot);
      pickables.push(mesh);
      return pivot;
    };

    const frontPivot = addHingeFace("front", "Front Face", [0, -h, h], "x", -1, [0, 0, h], root);
    addHingeFace("top", "Top Face", [0, 0, s], "x", -1, [0, 0, h], frontPivot);
    addHingeFace("back", "Back Face", [0, -h, -h], "x", 1, [0, 0, -h], root);
    addHingeFace("left", "Left Face", [-h, -h, 0], "z", -1, [-h, 0, 0], root);
    addHingeFace("right", "Right Face", [h, -h, 0], "z", 1, [h, 0, 0], root);

    anchors.push({
      id: "cube-net",
      label: `6 Faces · SA = 6a² · Net ${Math.round(u * 100)}%`,
      tone: "normal",
      worldPos: new THREE.Vector3(0, 0.55 - u * 0.45, 0),
    });
  } else if (shape === "pyramid") {
    const s = 0.85;
    const h = s / 2;
    const triH = 0.88;
    const apexAngle = Math.acos(Math.min(0.99, h / triH)); // ~61° when folded up

    const baseGeom = new THREE.PlaneGeometry(s, s);
    baseGeom.rotateX(-Math.PI / 2);
    const base = new THREE.Mesh(baseGeom, accentFaceMat);
    base.position.set(0, -0.32, 0);
    addOutlines(base);
    base.userData = { id: "base", label: "Square Base (a²)" };
    root.add(base);
    pickables.push(base);

    const triShape = new THREE.Shape();
    triShape.moveTo(-h, 0);
    triShape.lineTo(h, 0);
    triShape.lineTo(0, triH);
    triShape.closePath();
    const triGeom = new THREE.ShapeGeometry(triShape);
    triGeom.rotateX(Math.PI / 2); // lays flat in +Z direction along Y=0

    const foldTilt = (Math.PI - apexAngle) * (1 - u);
    const sides: Array<{
      id: string;
      pos: [number, number, number];
      rotY: number;
    }> = [
      { id: "front", pos: [0, -0.32, h], rotY: 0 },
      { id: "right", pos: [h, -0.32, 0], rotY: Math.PI / 2 },
      { id: "back", pos: [0, -0.32, -h], rotY: Math.PI },
      { id: "left", pos: [-h, -0.32, 0], rotY: -Math.PI / 2 },
    ];
    sides.forEach((sd) => {
      const orient = new THREE.Group();
      orient.position.set(...sd.pos);
      orient.rotation.y = sd.rotY;
      const hinge = new THREE.Group();
      hinge.rotation.x = -foldTilt;
      const tri = new THREE.Mesh(triGeom, faceMat);
      addOutlines(tri);
      tri.userData = { id: sd.id, label: `Lateral Triangle (${sd.id})` };
      hinge.add(tri);
      orient.add(hinge);
      root.add(orient);
      pickables.push(tri);
    });

    anchors.push({
      id: "pyramid-net",
      label: `1 Base + 4 Triangles · V = ⅓a²h`,
      tone: "normal",
      worldPos: new THREE.Vector3(0, 0.56 - u * 0.45, 0),
    });
  } else if (shape === "prism" || shape === "octahedron") {
    const geom =
      shape === "octahedron"
        ? new THREE.OctahedronGeometry(0.65, 0)
        : new THREE.CylinderGeometry(0.55, 0.55, 0.95, 3);
    const mesh = new THREE.Mesh(geom, faceMat);
    mesh.scale.setScalar(1 + u * 0.15);
    addOutlines(mesh);
    mesh.userData = { id: shape, label: `${shape.toUpperCase()} Solid` };
    root.add(mesh);
    pickables.push(mesh);
    anchors.push({
      id: shape,
      label: `${shape.toUpperCase()} Vertices & Faces`,
      tone: "normal",
      worldPos: new THREE.Vector3(0, 0.55, 0),
    });
  } else {
    const geom =
      shape === "cylinder"
        ? new THREE.CylinderGeometry(0.45, 0.45, 0.98, 36)
        : shape === "cone"
        ? new THREE.ConeGeometry(0.52, 1.05, 36)
        : new THREE.DodecahedronGeometry(0.62, 0);
    const mesh = new THREE.Mesh(geom, faceMat);
    addOutlines(mesh);
    mesh.userData = { id: shape, label: `${shape.toUpperCase()} Solid` };
    root.add(mesh);
    pickables.push(mesh);
    anchors.push({
      id: shape,
      label:
        shape === "cylinder"
          ? "V = πr²h · SA = 2πr(r+h)"
          : shape === "cone"
          ? "V = ⅓πr²h · Lateral πrl"
          : "12 Regular Pentagonal Faces",
      tone: "normal",
      worldPos: new THREE.Vector3(0, 0.58, 0),
    });
  }

  return {
    root,
    pickables,
    anchors,
    animate: () => {},
    dispose: () => disposeObject3D(root),
  };
}

function createArrow3D(
  origin: [number, number, number],
  dirVec: THREE.Vector3,
  length: number,
  color: number
): THREE.Group {
  const g = new THREE.Group();
  const dir = dirVec.clone().normalize();
  const len = Math.max(0.12, length);
  const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, roughness: 0.3 });
  const shaftLen = Math.max(0.05, len - 0.11);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, shaftLen, 12), mat);
  shaft.position.set(0, shaftLen / 2, 0);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.11, 14), mat);
  tip.position.set(0, shaftLen + 0.055, 0);
  g.add(shaft, tip);
  g.position.set(...origin);
  g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  return g;
}

/**
 * Interactive 3D Physics Laboratories (inclined plane, pendulum, spring oscillator, projectile, lever, gradient descent, forces).
 */
export function buildPhysics3D(params: {
  preset: Extract<LabSceneDescriptor, { tier: "physics-3d" }>["preset"];
  values: Record<string, number>;
}): BuiltSceneResult {
  const { preset, values } = params;
  const root = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const anchors: BuiltSceneResult["anchors"] = [];
  let animateFn: (tSec: number) => void = () => {};

  if (preset === "incline") {
    const thetaDeg = values.angle ?? 30;
    const mu = values.mu ?? 0.2;
    const theta = (thetaDeg * Math.PI) / 180;
    const gAcc = 9.81 * Math.max(0, Math.sin(theta) - mu * Math.cos(theta));

    const rampLen = 1.95;
    const ramp = new THREE.Mesh(
      new THREE.BoxGeometry(rampLen, 0.06, 0.72),
      new THREE.MeshPhysicalMaterial({ color: 0x334155, roughness: 0.45, clearcoat: 0.2 })
    );
    ramp.rotation.z = theta;
    ramp.position.set(0, -0.08, 0);
    root.add(ramp);

    const block = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.22, 0.32),
      new THREE.MeshPhysicalMaterial({ color: 0xff4c00, roughness: 0.3, clearcoat: 0.35 })
    );
    block.rotation.z = theta;
    block.userData = { id: "block", label: `Sliding Mass (a = ${gAcc.toFixed(2)} m/s²)` };
    root.add(block);
    pickables.push(block);

    // Real 3D Free-Body Force Vectors: Gravity mg, Normal N, Friction f
    const nVec = new THREE.Vector3(-Math.sin(theta), Math.cos(theta), 0);
    const fVec = new THREE.Vector3(Math.cos(theta), Math.sin(theta), 0);
    const vecGroup = new THREE.Group();
    vecGroup.add(createArrow3D([0, 0, 0], new THREE.Vector3(0, -1, 0), 0.56, 0xef4444));
    vecGroup.add(createArrow3D([0, 0, 0], nVec, 0.52 * Math.cos(theta), 0x38bdf8));
    if (mu > 0.01) {
      vecGroup.add(createArrow3D([0, 0, 0], fVec, 0.42 * mu, 0xf59e0b));
    }
    root.add(vecGroup);

    anchors.push(
      { id: "normal", label: `N = mg cos(${Math.round(thetaDeg)}°)`, tone: "normal", worldPos: new THREE.Vector3(-0.35, 0.52, 0) },
      { id: "gravity", label: `mg · a = ${gAcc.toFixed(2)} m/s²`, tone: "pathology", worldPos: new THREE.Vector3(0.35, -0.52, 0) }
    );

    animateFn = (tSec) => {
      const cycle = ((tSec * (0.28 + gAcc * 0.045)) % 1) - 0.5;
      const dist = gAcc > 0.05 ? -cycle * 1.15 : 0;
      const bx = Math.cos(theta) * dist - Math.sin(theta) * 0.14;
      const by = Math.sin(theta) * dist + Math.cos(theta) * 0.14 - 0.08;
      block.position.set(bx, by, 0);
      vecGroup.position.set(bx, by, 0);
    };
  } else if (preset === "pendulum") {
    const length = values.length ?? 1.1;
    const ampDeg = values.angle ?? 28;
    const ampRad = (ampDeg * Math.PI) / 180;
    const omega = Math.sqrt(9.81 / Math.max(0.3, length));

    const pivotBar = createSegmentCylinder([-0.45, 0.72, 0], [0.45, 0.72, 0], 0.032, new THREE.MeshStandardMaterial({ color: 0x64748b }));
    root.add(pivotBar);

    const arm = new THREE.Group();
    arm.position.set(0, 0.72, 0);
    const visLen = 0.6 + (length - 0.4) * 0.42;
    const rod = createSegmentCylinder([0, 0, 0], [0, -visLen, 0], 0.014, new THREE.MeshStandardMaterial({ color: 0x94a3b8 }), 1);
    const bob = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 24, 24),
      new THREE.MeshPhysicalMaterial({ color: 0xff4c00, roughness: 0.22, metalness: 0.35, clearcoat: 0.4 })
    );
    bob.position.set(0, -visLen, 0);
    bob.userData = { id: "bob", label: `Pendulum Period T = ${(2 * Math.PI / omega).toFixed(2)}s` };
    arm.add(rod, bob);
    root.add(arm);
    pickables.push(bob);

    anchors.push({
      id: "bob",
      label: `T = 2π√(L/g) = ${(2 * Math.PI / omega).toFixed(2)} s`,
      tone: "normal",
      worldPos: new THREE.Vector3(0.45, -0.1, 0),
    });

    animateFn = (tSec) => {
      arm.rotation.z = ampRad * Math.cos(omega * tSec);
    };
  } else if (preset === "spring") {
    const kVal = values.k ?? 20;
    const massVal = values.mass ?? 1.5;
    const omega = Math.sqrt(kVal / Math.max(0.2, massVal));

    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.38, 0.05, 24),
      new THREE.MeshStandardMaterial({ color: 0x475569 })
    );
    cap.position.y = 0.85;
    root.add(cap);

    const coilPoints: [number, number, number][] = [];
    for (let i = 0; i <= 72; i++) {
      const t = i / 72;
      const a = t * Math.PI * 12;
      coilPoints.push([Math.cos(a) * 0.14, -t * 1.0, Math.sin(a) * 0.14]);
    }
    const springMesh = createBandTube(
      coilPoints,
      0.018,
      new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, roughness: 0.25, metalness: 0.55 }),
      72,
      8
    );
    springMesh.position.y = 0.82;
    root.add(springMesh);

    const massCube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.24, 24),
      new THREE.MeshPhysicalMaterial({ color: 0xff4c00, roughness: 0.28, clearcoat: 0.35 })
    );
    massCube.userData = { id: "mass", label: `Hooke Oscillator ω = ${omega.toFixed(2)} rad/s` };
    root.add(massCube);
    pickables.push(massCube);

    anchors.push({
      id: "spring",
      label: `F = -kx · f = ${(omega / (2 * Math.PI)).toFixed(2)} Hz`,
      tone: "normal",
      worldPos: new THREE.Vector3(0.45, 0.15, 0),
    });

    animateFn = (tSec) => {
      const stretch = 1.0 + 0.34 * Math.sin(omega * tSec);
      springMesh.scale.set(1, stretch, 1);
      massCube.position.y = 0.82 - stretch * 1.0 - 0.12;
    };
  } else if (preset === "projectile") {
    const v0 = values.velocity ?? 12;
    const angDeg = values.angle ?? 48;
    const rad = (angDeg * Math.PI) / 180;
    const vx = v0 * Math.cos(rad);
    const vy = v0 * Math.sin(rad);
    const tFlight = (2 * vy) / 9.81;
    const range = vx * tFlight;
    const scale = 1.85 / Math.max(6, range);

    const pathPts: [number, number, number][] = [];
    for (let i = 0; i <= 36; i++) {
      const t = (i / 36) * tFlight;
      pathPts.push([-0.9 + vx * t * scale, -0.55 + (vy * t - 0.5 * 9.81 * t * t) * scale, 0]);
    }
    const arc = createBandTube(
      pathPts,
      0.015,
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.4 }),
      48,
      8
    );
    root.add(arc);

    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 20, 20),
      new THREE.MeshPhysicalMaterial({ color: 0xff4c00, emissive: 0xff4c00, emissiveIntensity: 0.35 })
    );
    ball.userData = { id: "proj", label: `Range = ${range.toFixed(1)} m` };
    root.add(ball);
    pickables.push(ball);

    anchors.push({
      id: "range",
      label: `Range ${range.toFixed(1)}m · Max H ${((vy * vy) / (2 * 9.81)).toFixed(1)}m`,
      tone: "normal",
      worldPos: new THREE.Vector3(0, 0.55, 0),
    });

    animateFn = (tSec) => {
      const t = ((tSec * 0.75) % Math.max(0.2, tFlight));
      ball.position.set(-0.9 + vx * t * scale, -0.55 + (vy * t - 0.5 * 9.81 * t * t) * scale, 0);
    };
  } else if (preset === "gradient-descent") {
    const lr = values.lr ?? 0.25;
    const segs = 28;
    const geom = new THREE.PlaneGeometry(1.85, 1.85, segs, segs);
    geom.rotateX(-Math.PI / 2);
    const posAttr = geom.attributes.position;
    const colors: number[] = [];
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      const vy = (vx * vx * 0.58 + vz * vz * 0.42) - 0.32;
      posAttr.setY(i, vy);
      const t = Math.max(0, Math.min(1, (vy + 0.35) / 1.1));
      colors.push(0.15 + t * 0.85, 0.35 + (1 - t) * 0.48, 0.92 - t * 0.7);
    }
    geom.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geom.computeVertexNormals();
    const bowl = new THREE.Mesh(
      geom,
      new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.38, clearcoat: 0.25 })
    );
    root.add(bowl);

    const walker = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 20, 20),
      new THREE.MeshStandardMaterial({ color: 0xff4c00, emissive: 0xff4c00, emissiveIntensity: 0.65 })
    );
    walker.userData = { id: "gd-ball", label: `Parameter State θ (η = ${lr.toFixed(2)})` };
    root.add(walker);
    pickables.push(walker);

    anchors.push({
      id: "minima",
      label: `Global Minimum · η = ${lr.toFixed(2)}`,
      tone: "normal",
      worldPos: new THREE.Vector3(0, -0.25, 0),
    });

    animateFn = (tSec) => {
      const cycle = (tSec * (0.28 + lr * 0.55)) % 1;
      const decay = Math.exp(-cycle * 3.8);
      const x = 0.78 * decay * Math.cos(cycle * Math.PI * 1.5);
      const z = 0.68 * decay * Math.sin(cycle * Math.PI * 1.5);
      const y = (x * x * 0.58 + z * z * 0.42) - 0.24;
      walker.position.set(x, y, z);
    };
  } else {
    // Lever / Forces balanced beam rig
    const leftMass = values.leftMass ?? 2.0;
    const rightMass = values.rightMass ?? 2.0;
    const tilt = Math.max(-0.35, Math.min(0.35, (leftMass - rightMass) * 0.08));

    const fulcrum = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.42, 3),
      new THREE.MeshPhysicalMaterial({ color: 0x64748b, roughness: 0.4 })
    );
    fulcrum.position.set(0, -0.35, 0);
    root.add(fulcrum);

    const beamGroup = new THREE.Group();
    beamGroup.position.set(0, -0.14, 0);
    beamGroup.rotation.z = tilt;
    const beam = createSegmentCylinder([-0.92, 0, 0], [0.92, 0, 0], 0.036, new THREE.MeshStandardMaterial({ color: 0xe2e8f0 }), 1);
    const wLeft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11 + leftMass * 0.02, 0.11 + leftMass * 0.02, 0.22, 20),
      new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, roughness: 0.3 })
    );
    wLeft.position.set(-0.72, 0.14, 0);
    wLeft.userData = { id: "left", label: `Left Load (${leftMass.toFixed(1)} kg)` };
    const wRight = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11 + rightMass * 0.02, 0.11 + rightMass * 0.02, 0.22, 20),
      new THREE.MeshPhysicalMaterial({ color: 0xff4c00, roughness: 0.3 })
    );
    wRight.position.set(0.72, 0.14, 0);
    wRight.userData = { id: "right", label: `Right Load (${rightMass.toFixed(1)} kg)` };
    beamGroup.add(beam, wLeft, wRight);
    root.add(beamGroup);
    pickables.push(wLeft, wRight);

    anchors.push({
      id: "torque",
      label: `τ_net = ${((leftMass - rightMass) * 9.81 * 0.72).toFixed(1)} N·m`,
      tone: Math.abs(leftMass - rightMass) < 0.2 ? "normal" : "pathology",
      worldPos: new THREE.Vector3(0, 0.38, 0),
    });
  }

  return {
    root,
    pickables,
    anchors,
    animate: animateFn,
    dispose: () => disposeObject3D(root),
  };
}
