"use client";

import * as THREE from "three";
import { getElementBySymbol, getElementByZ } from "@/lib/board/elements-data";
import type { Molecule3DResponse } from "@/app/api/whiteboard/molecule-3d/route";
import type { Protein3DResponse } from "@/app/api/whiteboard/protein-3d/route";
import type { LessonTone } from "@/types/lesson-board";
import { createBandTube, createSegmentCylinder, disposeObject3D } from "./studio-lighting";

export interface BuiltSceneResult {
  root: THREE.Group;
  pickables: THREE.Object3D[];
  anchors: Array<{
    id: string;
    label: string;
    tone: LessonTone;
    worldPos: THREE.Vector3;
  }>;
  animate: (tSec: number) => void;
  setExplode?: (amount: number) => void;
  setXrayOpacity?: (opacity: number, isolatedId: string | null) => void;
  setClipPlane?: (axis: "none" | "x" | "y" | "z", offsetNorm: number) => void;
  dispose: () => void;
}

function createPinchedOrbitalLobe(radius: number, length: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const segs = 22;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t * length;
    const profile = Math.sin(t * Math.PI) * Math.pow(t, 0.55) * radius;
    pts.push(new THREE.Vector2(Math.max(0.002, profile), y));
  }
  return new THREE.LatheGeometry(pts, 28);
}

/**
 * Builds a real interactive 3D Periodic Element visualization for ANY element (Z=1..118)
 * with Bohr electron shells, sculpted 3D spherical-harmonic s/p/d orbitals, or unit-cell Crystal Lattice.
 */
export function buildElement3D(params: {
  atomicNumber: number;
  symbol?: string;
  mode: "bohr" | "orbitals" | "lattice";
}): BuiltSceneResult {
  const spec =
    getElementByZ(params.atomicNumber) ||
    (params.symbol ? getElementBySymbol(params.symbol) : undefined) ||
    getElementByZ(6)!;

  const root = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const anchors: BuiltSceneResult["anchors"] = [];
  const animatedElectrons: Array<{
    mesh: THREE.Mesh;
    ringRadius: number;
    phase: number;
    speed: number;
    quat: THREE.Quaternion;
  }> = [];

  if (params.mode === "lattice") {
    const latticeGroup = new THREE.Group();
    const atomRadius = 0.145;
    const half = 0.55;
    const atomCoords: [number, number, number][] = [
      [-half, -half, -half],
      [half, -half, -half],
      [-half, half, -half],
      [half, half, -half],
      [-half, -half, half],
      [half, -half, half],
      [-half, half, half],
      [half, half, half],
    ];

    if (spec.latticeType === "bcc") {
      atomCoords.push([0, 0, 0]);
    } else if (spec.latticeType === "fcc" || spec.latticeType === "diamond") {
      atomCoords.push(
        [0, 0, -half],
        [0, 0, half],
        [0, -half, 0],
        [0, half, 0],
        [-half, 0, 0],
        [half, 0, 0]
      );
      if (spec.latticeType === "diamond") {
        const q = half * 0.5;
        atomCoords.push([-q, -q, -q], [q, q, -q], [q, -q, q], [-q, q, q]);
      }
    } else {
      // hcp / molecular hexagonal motif
      atomCoords.push([0, half, 0], [0, -half, 0], [0, 0, 0]);
    }

    const metalMat = new THREE.MeshPhysicalMaterial({
      color: spec.cpkHex === 0xffffff ? 0xe2e8f0 : spec.cpkHex,
      roughness: 0.24,
      metalness: spec.category.includes("metal") ? 0.65 : 0.18,
      clearcoat: 0.35,
    });

    const nodeVecs = atomCoords.map((c) => new THREE.Vector3(...c));
    nodeVecs.forEach((v, idx) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(atomRadius, 24, 24), metalMat);
      m.position.copy(v);
      m.userData = {
        id: `lattice-site-${idx}`,
        label: `${spec.name} Lattice Atom (${spec.latticeType.toUpperCase()})`,
      };
      latticeGroup.add(m);
      pickables.push(m);
    });

    // Wireframe unit-cell bounding prism + nearest-neighbor coordination bonds
    const boxEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(half * 2, half * 2, half * 2));
    const frameLines = new THREE.LineSegments(
      boxEdges,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.42 })
    );
    latticeGroup.add(frameLines);

    const bondMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.4,
      metalness: 0.3,
    });
    const maxBondDist = spec.latticeType === "diamond" ? half * 1.15 : half * 1.65;
    for (let i = 0; i < nodeVecs.length; i++) {
      for (let j = i + 1; j < nodeVecs.length; j++) {
        const d = nodeVecs[i].distanceTo(nodeVecs[j]);
        if (d > 0.1 && d <= maxBondDist) {
          latticeGroup.add(
            createSegmentCylinder(
              [nodeVecs[i].x, nodeVecs[i].y, nodeVecs[i].z],
              [nodeVecs[j].x, nodeVecs[j].y, nodeVecs[j].z],
              0.024,
              bondMat
            )
          );
        }
      }
    }

    root.add(latticeGroup);
    anchors.push({
      id: "lattice",
      label: `${spec.latticeType.toUpperCase()} Unit Cell`,
      tone: "normal",
      worldPos: new THREE.Vector3(0.55, 0.55, 0.55),
    });
    anchors.push({
      id: "element",
      label: `${spec.symbol} · ${spec.mass} u`,
      tone: "neutral",
      worldPos: new THREE.Vector3(-0.55, -0.45, 0.55),
    });

    return {
      root,
      pickables,
      anchors,
      animate: (tSec) => {
        latticeGroup.rotation.y = tSec * 0.28;
      },
      dispose: () => disposeObject3D(root),
    };
  }

  // Packed Proton + Neutron Nucleus (Bohr & Orbitals both start with real nucleus)
  const nucGroup = new THREE.Group();
  const protonMat = new THREE.MeshPhysicalMaterial({
    color: 0xdc2626,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.25,
    roughness: 0.3,
    clearcoat: 0.35,
  });
  const neutronMat = new THREE.MeshPhysicalMaterial({
    color: 0x94a3b8,
    roughness: 0.38,
    metalness: 0.25,
  });

  const nucleonCount = Math.min(54, Math.max(1, spec.z * 2));
  const nucleonRad = nucleonCount > 18 ? 0.042 : 0.056;
  const clusterRadius = nucleonCount === 1 ? 0 : 0.04 + Math.cbrt(nucleonCount) * 0.042;
  const nucGeom = new THREE.SphereGeometry(nucleonRad, 14, 14);
  for (let i = 0; i < nucleonCount; i++) {
    const isProton = i % 2 === 0;
    const phi = Math.acos(1 - (2 * (i + 0.5)) / nucleonCount);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const r = nucleonCount === 1 ? 0 : clusterRadius * Math.cbrt((i + 1) / nucleonCount);
    const m = new THREE.Mesh(nucGeom, isProton ? protonMat : neutronMat);
    m.position.set(
      r * Math.sin(phi) * Math.cos(theta),
      r * Math.sin(phi) * Math.sin(theta),
      r * Math.cos(phi)
    );
    m.userData = {
      id: "nucleus",
      label: `${spec.name} Nucleus (${spec.z} p⁺, ${Math.max(0, Math.round(spec.mass) - spec.z)} n⁰)`,
    };
    nucGroup.add(m);
    if (i < 6) pickables.push(m);
  }
  root.add(nucGroup);

  anchors.push({
    id: "nucleus",
    label: `Nucleus (${spec.z}p⁺ / ${Math.max(0, Math.round(spec.mass) - spec.z)}n⁰)`,
    tone: "pathology",
    worldPos: new THREE.Vector3(0, 0.14, 0.14),
  });

  if (params.mode === "orbitals") {
    const orbGroup = new THREE.Group();
    const sShell = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 32, 24),
      new THREE.MeshPhysicalMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.22,
        roughness: 0.2,
        depthWrite: false,
      })
    );
    sShell.userData = { id: "orbital-s", label: `1s/2s Core Shell (${spec.electronConfig})` };
    orbGroup.add(sShell);
    pickables.push(sShell);

    if (spec.z >= 5) {
      const lobeGeom = createPinchedOrbitalLobe(0.22, 0.78);
      const posPhaseMat = new THREE.MeshPhysicalMaterial({
        color: 0x3b82f6,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0.52,
        roughness: 0.25,
        clearcoat: 0.4,
        depthWrite: false,
      });
      const negPhaseMat = new THREE.MeshPhysicalMaterial({
        color: 0xf97316,
        emissive: 0xc2410c,
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0.52,
        roughness: 0.25,
        clearcoat: 0.4,
        depthWrite: false,
      });

      const addPair = (axis: "x" | "y" | "z", label: string) => {
        const up = new THREE.Mesh(lobeGeom, posPhaseMat);
        const dn = new THREE.Mesh(lobeGeom, negPhaseMat);
        dn.rotation.x = Math.PI;
        const pair = new THREE.Group();
        pair.add(up, dn);
        if (axis === "x") pair.rotation.z = -Math.PI / 2;
        else if (axis === "z") pair.rotation.x = Math.PI / 2;
        pair.userData = { id: `orbital-p-${axis}`, label };
        up.userData = pair.userData;
        dn.userData = pair.userData;
        pickables.push(up);
        orbGroup.add(pair);
      };

      addPair("y", "2p_z Orbital (+ / − Wave Phase)");
      if (spec.z >= 6) addPair("x", "2p_x / 2p_y Valence Lobes");
      if (spec.z >= 7) addPair("z", "3-Axis p Subshell");
    }

    if (spec.z >= 21) {
      const dRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.46, 0.065, 16, 48),
        new THREE.MeshPhysicalMaterial({
          color: 0xa855f7,
          emissive: 0x7e22ce,
          emissiveIntensity: 0.28,
          transparent: true,
          opacity: 0.48,
          depthWrite: false,
        })
      );
      dRing.rotation.x = Math.PI / 2;
      dRing.userData = { id: "orbital-d", label: `d-Subshell Torus (${spec.electronConfig})` };
      orbGroup.add(dRing);
      pickables.push(dRing);
    }

    root.add(orbGroup);
    anchors.push({
      id: "orbital",
      label: `Config: ${spec.electronConfig}`,
      tone: "normal",
      worldPos: new THREE.Vector3(0.68, 0.48, 0.15),
    });

    return {
      root,
      pickables,
      anchors,
      animate: (tSec) => {
        orbGroup.rotation.y = tSec * 0.34;
        orbGroup.rotation.x = Math.sin(tSec * 0.45) * 0.14;
      },
      dispose: () => disposeObject3D(root),
    };
  }

  // Bohr Electron Shells Mode
  const bohrGroup = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.45,
  });
  const electronMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.75,
    roughness: 0.2,
  });
  const valenceMat = new THREE.MeshStandardMaterial({
    color: 0xff4c00,
    emissive: 0xff4c00,
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });

  const eGeom = new THREE.SphereGeometry(0.036, 12, 12);
  const numShells = spec.shells.length;
  spec.shells.forEach((count, sIdx) => {
    const r = 0.28 + ((sIdx + 1) / Math.max(1, numShells)) * 0.68;
    const euler = new THREE.Euler(
      0.38 + sIdx * 0.28,
      sIdx * 0.42,
      (sIdx % 2 === 0 ? 1 : -1) * 0.24
    );
    const quat = new THREE.Quaternion().setFromEuler(euler);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.008, 10, 64), ringMat);
    ring.quaternion.copy(quat);
    bohrGroup.add(ring);

    const isValence = sIdx === numShells - 1;
    for (let ei = 0; ei < count; ei++) {
      const em = new THREE.Mesh(eGeom, isValence ? valenceMat : electronMat);
      em.userData = {
        id: isValence ? "valence" : `shell-${sIdx + 1}`,
        label: isValence
          ? `Valence Shell (${count} e⁻)`
          : `Shell n=${sIdx + 1} (${count} e⁻)`,
      };
      if (ei === 0) pickables.push(em);
      bohrGroup.add(em);
      animatedElectrons.push({
        mesh: em,
        ringRadius: r,
        phase: (ei / count) * Math.PI * 2,
        speed: (isValence ? 1 : -1) * (1.25 / (1 + sIdx * 0.45)),
        quat,
      });
    }
  });

  root.add(bohrGroup);
  anchors.push({
    id: "valence",
    label: `Valence: ${spec.shells[spec.shells.length - 1]}e⁻ · ${spec.electronConfig}`,
    tone: "normal",
    worldPos: new THREE.Vector3(0.74, 0.52, 0.15),
  });

  return {
    root,
    pickables,
    anchors,
    animate: (tSec) => {
      const tmp = new THREE.Vector3();
      for (const el of animatedElectrons) {
        const ang = el.phase + tSec * el.speed;
        tmp.set(Math.cos(ang) * el.ringRadius, Math.sin(ang) * el.ringRadius, 0);
        tmp.applyQuaternion(el.quat);
        el.mesh.position.copy(tmp);
      }
      nucGroup.rotation.y = tSec * 0.45;
    },
    dispose: () => disposeObject3D(root),
  };
}

/**
 * Builds an interactive PubChem 3D Conformer molecule supporting Ball-and-Stick, Space-Filling (VdW), and Wireframe.
 */
export function buildMolecule3D(params: {
  mol: Molecule3DResponse;
  style: "ball-and-stick" | "space-filling" | "wireframe";
}): BuiltSceneResult {
  const { mol, style } = params;
  const root = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const anchors: BuiltSceneResult["anchors"] = [];

  let maxSpan = 1;
  for (const a of mol.atoms) {
    maxSpan = Math.max(maxSpan, Math.abs(a.x), Math.abs(a.y), Math.abs(a.z));
  }
  const scale = 0.92 / maxSpan;
  const posByAid = new Map<number, [number, number, number]>();

  const molGroup = new THREE.Group();
  const atomMatCache = new Map<string, THREE.MeshPhysicalMaterial>();

  for (const atom of mol.atoms) {
    const p: [number, number, number] = [
      atom.x * scale,
      atom.y * scale + 0.04,
      atom.z * scale,
    ];
    posByAid.set(atom.aid, p);

    const spec = getElementBySymbol(atom.element);
    const color = spec?.cpkHex ?? 0x94a3b8;
    const baseCov = spec ? spec.covalentRadius * 0.145 : 0.115;
    const radius =
      style === "space-filling"
        ? Math.max(0.14, (spec?.vdwRadius ?? 1.65) * 0.175)
        : style === "wireframe"
        ? 0.042
        : Math.max(0.068, Math.min(0.18, baseCov));

    let mat = atomMatCache.get(atom.element);
    if (!mat) {
      mat = new THREE.MeshPhysicalMaterial({
        color: color === 0xffffff ? 0xf8fafc : color,
        roughness: 0.24,
        metalness: spec?.category.includes("metal") ? 0.45 : 0.12,
        clearcoat: 0.35,
      });
      atomMatCache.set(atom.element, mat);
    }

    const sphere = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 20), mat);
    sphere.position.set(...p);
    sphere.userData = {
      id: `atom-${atom.aid}`,
      label: spec
        ? `${spec.name} (${spec.symbol}) #${atom.aid} · ${spec.mass} u`
        : `${atom.element} #${atom.aid}`,
    };
    molGroup.add(sphere);
    pickables.push(sphere);
  }

  if (style !== "space-filling") {
    const bondMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.38,
      metalness: 0.28,
    });
    const isWire = style === "wireframe";
    for (const bond of mol.bonds || []) {
      const a = posByAid.get(bond.aid1);
      const b = posByAid.get(bond.aid2);
      if (!a || !b) continue;
      const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const perp = new THREE.Vector3(-dir.z, 0, dir.x);
      if (perp.lengthSq() < 1e-5) perp.set(0, 1, 0);
      perp.normalize().multiplyScalar(0.032);
      const offsets =
        bond.order >= 3 ? [-1, 0, 1] : bond.order === 2 ? [-0.65, 0.65] : [0];
      const bondRad = isWire ? 0.018 : bond.order >= 2 ? 0.023 : 0.036;
      for (const k of offsets) {
        const pa: [number, number, number] = [
          a[0] + perp.x * k,
          a[1] + perp.y * k,
          a[2] + perp.z * k,
        ];
        const pb: [number, number, number] = [
          b[0] + perp.x * k,
          b[1] + perp.y * k,
          b[2] + perp.z * k,
        ];
        molGroup.add(createSegmentCylinder(pa, pb, bondRad, bondMat, 1));
      }
    }
  }

  root.add(molGroup);
  return {
    root,
    pickables,
    anchors,
    animate: (tSec) => {
      molGroup.rotation.y = tSec * 0.3;
    },
    dispose: () => disposeObject3D(root),
  };
}

const CHAIN_COLORS = [0x38bdf8, 0xf97316, 0x34d399, 0xa855f7, 0xf43f5e, 0xeab308];

/**
 * Builds a real RCSB PDB 3D protein/nucleic-acid ribbon + heteroatom ligand model.
 */
export function buildProtein3D(params: {
  protein: Protein3DResponse;
  colorMode: "structure" | "chain";
}): BuiltSceneResult {
  const { protein, colorMode } = params;
  const root = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const anchors: BuiltSceneResult["anchors"] = [];

  let maxSpan = 1;
  for (const ch of protein.chains) {
    for (const pt of ch.points) {
      maxSpan = Math.max(maxSpan, Math.abs(pt.x), Math.abs(pt.y), Math.abs(pt.z));
    }
  }
  for (const lig of protein.ligands) {
    maxSpan = Math.max(maxSpan, Math.abs(lig.x), Math.abs(lig.y), Math.abs(lig.z));
  }
  const scale = 1.05 / maxSpan;

  const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 10);
  let clipActive = false;

  const ssMaterials = {
    H: new THREE.MeshPhysicalMaterial({
      color: 0xf43f5e,
      roughness: 0.32,
      clearcoat: 0.35,
      clippingPlanes: [clipPlane],
    }),
    S: new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      roughness: 0.32,
      clearcoat: 0.35,
      clippingPlanes: [clipPlane],
    }),
    C: new THREE.MeshPhysicalMaterial({
      color: 0xcbd5e1,
      roughness: 0.44,
      clearcoat: 0.2,
      clippingPlanes: [clipPlane],
    }),
  };

  const chainEntries: Array<{
    id: string;
    group: THREE.Group;
    explodeDir: THREE.Vector3;
    materials: THREE.MeshPhysicalMaterial[];
  }> = [];

  const allMaterials: THREE.MeshPhysicalMaterial[] = [];

  protein.chains.forEach((chain, cIdx) => {
    const chGroup = new THREE.Group();
    const chainHex = CHAIN_COLORS[cIdx % CHAIN_COLORS.length];
    const chainMat = new THREE.MeshPhysicalMaterial({
      color: chainHex,
      roughness: 0.34,
      clearcoat: 0.32,
      clippingPlanes: [clipPlane],
    });
    const localMats: THREE.MeshPhysicalMaterial[] = [chainMat];
    allMaterials.push(chainMat);

    // Split points into continuous runs matching secondary structure for clean ribbon width & color
    let runStart = 0;
    const chCenter = new THREE.Vector3();
    for (const p of chain.points) {
      chCenter.add(new THREE.Vector3(p.x * scale, p.y * scale, p.z * scale));
    }
    if (chain.points.length > 0) chCenter.divideScalar(chain.points.length);

    while (runStart < chain.points.length - 1) {
      const ss = chain.points[runStart].ss;
      let runEnd = runStart + 1;
      while (runEnd < chain.points.length && chain.points[runEnd].ss === ss) {
        runEnd++;
      }
      const slice = chain.points.slice(
        Math.max(0, runStart),
        Math.min(chain.points.length, runEnd + 1)
      );
      if (slice.length >= 2) {
        const coords = slice.map(
          (p) => [p.x * scale, p.y * scale, p.z * scale] as [number, number, number]
        );
        const radius = ss === "H" ? 0.044 : ss === "S" ? 0.036 : 0.022;
        const mat =
          colorMode === "chain"
            ? chainMat
            : ssMaterials[ss].clone();
        if (colorMode !== "chain") {
          allMaterials.push(mat);
          localMats.push(mat);
        }
        const tube = createBandTube(coords, radius, mat, Math.min(80, coords.length * 3), 10);
        tube.userData = {
          id: `chain-${chain.id}`,
          label: `Chain ${chain.id} (${ss === "H" ? "Alpha Helix" : ss === "S" ? "Beta Sheet" : "Loop Coil"})`,
        };
        chGroup.add(tube);
        if (runStart === 0) pickables.push(tube);
      }
      runStart = runEnd;
    }

    const dir = chCenter.clone();
    if (dir.lengthSq() < 1e-4) {
      const a = cIdx * 2.1;
      dir.set(Math.cos(a), 0, Math.sin(a));
    }
    dir.normalize();

    root.add(chGroup);
    chainEntries.push({ id: `chain-${chain.id}`, group: chGroup, explodeDir: dir, materials: localMats });

    if (anchors.length < 4) {
      anchors.push({
        id: `chain-${chain.id}`,
        label: `Subunit Chain ${chain.id}`,
        tone: "normal",
        worldPos: chCenter.clone(),
      });
    }
  });

  // Render bound ligands / prosthetic groups (e.g. Heme + Fe inside Hemoglobin!)
  if (protein.ligands.length > 0) {
    const ligGroup = new THREE.Group();
    const firstLigCenter = new THREE.Vector3(
      protein.ligands[0].x * scale,
      protein.ligands[0].y * scale,
      protein.ligands[0].z * scale
    );
    const seenRes = new Set<string>();
    const ligGeom = new THREE.SphereGeometry(0.034, 12, 12);

    for (const lig of protein.ligands) {
      const spec = getElementBySymbol(lig.element);
      const isMetal = spec?.category.includes("metal") || lig.element === "Fe";
      const ligMat = new THREE.MeshPhysicalMaterial({
        color: isMetal ? 0xff4c00 : spec?.cpkHex ?? 0xfbbf24,
        emissive: isMetal ? 0xff4c00 : 0xd97706,
        emissiveIntensity: isMetal ? 0.55 : 0.22,
        roughness: 0.22,
        clearcoat: 0.4,
        clippingPlanes: [clipPlane],
      });
      allMaterials.push(ligMat);
      const m = new THREE.Mesh(ligGeom, ligMat);
      m.position.set(lig.x * scale, lig.y * scale, lig.z * scale);
      if (isMetal) m.scale.setScalar(1.65);
      m.userData = {
        id: `ligand-${lig.resName}`,
        label: `Ligand ${lig.resName} (${lig.element})`,
      };
      ligGroup.add(m);
      if (!seenRes.has(lig.resName)) {
        seenRes.add(lig.resName);
        pickables.push(m);
      }
    }
    root.add(ligGroup);
    anchors.push({
      id: "ligand",
      label: `Bound Ligand (${Array.from(seenRes).slice(0, 2).join(", ")})`,
      tone: "pathology",
      worldPos: firstLigCenter,
    });
  }

  return {
    root,
    pickables,
    anchors,
    animate: (tSec) => {
      root.rotation.y = tSec * 0.16;
    },
    setExplode: (amount: number) => {
      const d = 0.48 * Math.max(0, Math.min(1, amount));
      for (const ce of chainEntries) {
        ce.group.position.copy(ce.explodeDir).multiplyScalar(d);
      }
    },
    setXrayOpacity: (opacity: number, isolatedId: string | null) => {
      const op = Math.max(0.1, Math.min(1, opacity));
      for (const ce of chainEntries) {
        const isoOther = isolatedId !== null && isolatedId !== ce.id;
        const targetOp = isoOther ? 0.1 : isolatedId === ce.id ? 1 : op;
        for (const m of ce.materials) {
          m.transparent = targetOp < 0.98;
          m.opacity = targetOp;
          m.depthWrite = targetOp >= 0.98;
          m.side = clipActive ? THREE.DoubleSide : THREE.FrontSide;
          m.needsUpdate = true;
        }
      }
    },
    setClipPlane: (axis: "none" | "x" | "y" | "z", offsetNorm: number) => {
      if (axis === "none") {
        clipActive = false;
        clipPlane.set(new THREE.Vector3(0, -1, 0), 10);
      } else {
        clipActive = true;
        const c = offsetNorm * 0.95;
        if (axis === "x") clipPlane.set(new THREE.Vector3(-1, 0, 0), c);
        else if (axis === "y") clipPlane.set(new THREE.Vector3(0, -1, 0), c);
        else clipPlane.set(new THREE.Vector3(0, 0, -1), c);
      }
      for (const m of allMaterials) {
        m.side = clipActive ? THREE.DoubleSide : THREE.FrontSide;
        m.needsUpdate = true;
      }
    },
    dispose: () => disposeObject3D(root),
  };
}
