import * as THREE from "three";
import type { DoctorMood } from "@/types/lecturer";

export interface DoctorCharacterRig {
  root: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  headMesh: THREE.Mesh;
  jaw: THREE.Group;
  lowerLip: THREE.Mesh;
  moustacheGroup: THREE.Group;
  moustacheLeftWing: THREE.Group;
  moustacheRightWing: THREE.Group;
  browLeft: THREE.Mesh;
  browRight: THREE.Mesh;
  eyelidLeft: THREE.Mesh;
  eyelidRight: THREE.Mesh;
  eyeGazeGroup: THREE.Group;
  glassesGroup: THREE.Group;
  grip: THREE.Group;
  rightArm: THREE.Group;
  leftArm: THREE.Group;
  rightForearm: THREE.Group;
  leftForearm: THREE.Group;
  stethoscopeChestpiece: THREE.Group;
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
    textures: THREE.Texture[];
  };
  animState: {
    speechEnv: number;
    blinkTimer: number;
    blinkPhase: number;
    smoothedInput: number;
  };
}

export interface DoctorAnimationParams {
  /** Target in the portrait camera's XY plane (positive Y is up). */
  teachingTarget?: { x: number; y: number } | null;
  timeSec: number;
  dt: number;
  outputRms: number;
  inputRms: number;
  mood: DoctorMood;
  isSpeaking: boolean;
  isListening: boolean;
  isPaused: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function gaussian2(dx: number, dy: number, sx: number, sy: number): number {
  const nx = dx / sx;
  const ny = dy / sy;
  return Math.exp(-(nx * nx + ny * ny));
}

/**
 * Generates a procedural radial hazel-amber iris DataTexture (safe in both WebGL & Node Vitest).
 */
function createIrisDataTexture(size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const half = size * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - half) / half;
      const dy = (y + 0.5 - half) / half;
      const r = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const idx = (y * size + x) * 4;

      if (r < 0.49) {
        // Dark pupil with soft edge
        data[idx] = 14;
        data[idx + 1] = 13;
        data[idx + 2] = 16;
        data[idx + 3] = 255;
      } else if (r <= 0.98) {
        const radialFibers =
          0.5 +
          0.5 *
            Math.sin(angle * 26 + Math.sin(angle * 7) * 1.4 + r * 6.5);
        const collarette = Math.exp(-Math.pow((r - 0.48) / 0.12, 2));
        const limbalDark = smoothstep(0.76, 0.98, r);
        const baseR = 92 + radialFibers * 34 + collarette * 38;
        const baseG = 58 + radialFibers * 24 + collarette * 22;
        const baseB = 34 + radialFibers * 12;
        const shade = 1 - limbalDark * 0.62;
        data[idx] = clamp(Math.round(baseR * shade), 0, 255);
        data[idx + 1] = clamp(Math.round(baseG * shade), 0, 255);
        data[idx + 2] = clamp(Math.round(baseB * shade), 0, 255);
        data[idx + 3] = 255;
      } else {
        // Blend into crisp sclera margin
        data[idx] = 242;
        data[idx + 1] = 244;
        data[idx + 2] = 248;
        data[idx + 3] = 255;
      }
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Lofts a smooth variable-radius organic tube along a 3D spline with vertex color gradients.
 */
function buildSculptedLoftTube(params: {
  curve: THREE.Curve<THREE.Vector3>;
  tubularSegments: number;
  radialSegments: number;
  radiusAt: (t: number, angle: number) => { rx: number; ry: number };
  colorAt?: (t: number, angle: number) => [number, number, number];
  closeCaps?: boolean;
}): THREE.BufferGeometry {
  const { curve, tubularSegments, radialSegments, radiusAt, colorAt, closeCaps = true } = params;
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const ringStride = radialSegments + 1;
  const pt = new THREE.Vector3();
  const vert = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, pt);
    const N = frames.normals[i];
    const B = frames.binormals[i];

    for (let j = 0; j <= radialSegments; j++) {
      const u = j / radialSegments;
      const angle = u * Math.PI * 2;
      const { rx, ry } = radiusAt(t, angle);
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);

      vert
        .copy(pt)
        .addScaledVector(N, ca * rx)
        .addScaledVector(B, sa * ry);

      positions.push(vert.x, vert.y, vert.z);
      uvs.push(u, t);
      if (colorAt) {
        const [r, g, b] = colorAt(t, angle);
        colors.push(r, g, b);
      }
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  if (closeCaps) {
    const startPt = curve.getPointAt(0);
    const startIdx = positions.length / 3;
    positions.push(startPt.x, startPt.y, startPt.z);
    uvs.push(0.5, 0);
    if (colorAt) colors.push(...colorAt(0, 0));
    for (let j = 0; j < radialSegments; j++) {
      indices.push(startIdx, j + 1, j);
    }

    const endPt = curve.getPointAt(1);
    const endIdx = positions.length / 3;
    const base = tubularSegments * ringStride;
    positions.push(endPt.x, endPt.y, endPt.z);
    uvs.push(0.5, 1);
    if (colorAt) colors.push(...colorAt(1, 0));
    for (let j = 0; j < radialSegments; j++) {
      indices.push(endIdx, base + j, base + j + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  if (colorAt) {
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the continuous sculpted head + face + neck BufferGeometry with 4 vertex-morph targets:
 *   0 = jawOpen, 1 = smileWide, 2 = lipRound, 3 = browRaise.
 */
function buildSculptedHeadGeometry(): THREE.BufferGeometry {
  const radialSegs = 72;
  const verticalSegs = 56;
  const ringStride = radialSegs + 1;
  const vertCount = (verticalSegs + 1) * ringStride;

  const basePos = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  const morphJaw = new Float32Array(vertCount * 3);
  const morphSmile = new Float32Array(vertCount * 3);
  const morphRound = new Float32Array(vertCount * 3);
  const morphBrow = new Float32Array(vertCount * 3);

  const jawHingeY = -0.02;
  const jawHingeZ = 0.03;

  for (let iv = 0; iv <= verticalSegs; iv++) {
    const v = iv / verticalSegs; // 0 = base of lower neck, 1 = crown apex

    for (let iu = 0; iu <= radialSegs; iu++) {
      const u = iu / radialSegs;
      // theta = 0 is straight forward (+Z), +PI/2 is left (+X)
      const theta = (u - 0.5) * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const frontMask = smoothstep(-0.15, 0.35, cosT);

      // Map v -> anatomical Y (-0.28 base of neck to +0.43 vertex of skull)
      const yBase = -0.28 + v * 0.71;

      // Cross-sectional radial silhouette from neck -> jawline -> cheeks -> cranium -> dome
      const neckProfile = 0.145 + (1 - smoothstep(0.0, 0.24, v)) * 0.03;
      const jawFlare = smoothstep(0.18, 0.34, v);
      const cheekWidth = Math.exp(-Math.pow((v - 0.5) / 0.22, 2)) * 0.035;
      const domeCap = v > 0.58 ? Math.sqrt(Math.max(0.015, 1 - Math.pow((v - 0.58) / 0.42, 2))) : 1;

      let rx =
        v < 0.22
          ? neckProfile * (1 + (v / 0.22) * 0.12)
          : (0.295 + cheekWidth) * jawFlare * domeCap + neckProfile * (1 - jawFlare);
      let rz =
        v < 0.22
          ? neckProfile * 0.94
          : (0.335 + 0.02 * Math.sin(v * Math.PI)) * jawFlare * domeCap + neckProfile * (1 - jawFlare);

      // Cranial elongation vs tapered anterior jaw/chin
      if (v > 0.54) {
        rx *= 1.03;
        rz *= 1.04;
      } else if (v >= 0.22) {
        const lowerTaper = smoothstep(0.52, 0.24, v);
        rx *= 1 - lowerTaper * 0.22;
      }

      let x = sinT * rx;
      let y = yBase;
      let z = cosT * rz;

      // Subtle posterior neck sweep into occiput
      if (v < 0.24) {
        z -= (1 - smoothstep(0.0, 0.24, v)) * 0.03;
      } else if (v >= 0.22 && cosT < -0.2) {
        // Occipital fullness
        z -= smoothstep(-0.2, -0.9, cosT) * Math.exp(-Math.pow((v - 0.58) / 0.22, 2)) * 0.04;
      }

      // ---------------------------------------------------------------------
      // ANATOMICAL FACIAL SCULPTING (anterior hemisphere)
      // ---------------------------------------------------------------------
      let lipBand = 0;
      let cheekWarmth = 0;
      let socketShadow = 0;

      if (frontMask > 0.001) {
        const angX = theta; // radians roughly matching frontal X
        const faceY = y;

        // 1. Mandible & Chin cleft contour
        const chinPush =
          gaussian2(angX, faceY + 0.185, 0.26, 0.065) * 0.052 * frontMask;
        const jawCornerL =
          gaussian2(angX + 0.62, faceY + 0.135, 0.24, 0.065) * 0.032;
        const jawCornerR =
          gaussian2(angX - 0.62, faceY + 0.135, 0.24, 0.065) * 0.032;
        z += chinPush;
        x += (-jawCornerL + jawCornerR) * frontMask;

        // 2. Zygomatic cheekbones (malar eminences) & buccal hollow
        const malarL = gaussian2(angX + 0.42, faceY - 0.005, 0.22, 0.055);
        const malarR = gaussian2(angX - 0.42, faceY - 0.005, 0.22, 0.055);
        const malar = (malarL + malarR) * frontMask;
        z += malar * 0.019;
        cheekWarmth = clamp(malar * 1.1, 0, 1);

        // Nasolabial soft fold & subtle cheek hollow below malar
        const cheekHollow =
          (gaussian2(angX + 0.36, faceY + 0.085, 0.16, 0.055) +
            gaussian2(angX - 0.36, faceY + 0.085, 0.16, 0.055)) *
          frontMask;
        z -= cheekHollow * 0.018;

        // 3. Nose Bridge, Tip & Nostril Alae
        const noseBridge = gaussian2(angX, faceY - 0.035, 0.11, 0.075) * frontMask;
        const noseTip = gaussian2(angX, faceY + 0.025, 0.115, 0.038) * frontMask;
        const alae =
          (gaussian2(angX + 0.125, faceY + 0.032, 0.068, 0.026) +
            gaussian2(angX - 0.125, faceY + 0.032, 0.068, 0.026)) *
          frontMask;
        const nostrils =
          (gaussian2(angX + 0.075, faceY + 0.044, 0.034, 0.015) +
            gaussian2(angX - 0.075, faceY + 0.044, 0.034, 0.015)) *
          frontMask;
        z += noseBridge * 0.041 + noseTip * 0.067 + alae * 0.032 - nostrils * 0.018;
        y -= noseTip * 0.008;
        cheekWarmth = Math.max(cheekWarmth, noseTip * 0.55);

        // 4. Recessed Orbital Eye Sockets (seats the eyeballs cleanly)
        const leftSocket = gaussian2(angX + 0.37, faceY - 0.062, 0.175, 0.052);
        const rightSocket = gaussian2(angX - 0.37, faceY - 0.062, 0.175, 0.052);
        const sockets = (leftSocket + rightSocket) * frontMask;
        z -= sockets * 0.039;
        socketShadow = clamp(sockets * 0.85, 0, 1);

        // 5. Supraorbital Brow Ridge & Temporal Hollows
        const browRidge =
          (gaussian2(angX + 0.34, faceY - 0.135, 0.19, 0.034) +
            gaussian2(angX - 0.34, faceY - 0.135, 0.19, 0.034)) *
          frontMask;
        z += browRidge * 0.013;

        // 6. Sculpted Mouth: Philtrum, Upper Lip Ridge, Lip Parting Groove, Lower Lip
        const upperLip = gaussian2(angX, faceY + 0.088, 0.195, 0.018) * frontMask;
        const lowerLipShape = gaussian2(angX, faceY + 0.126, 0.175, 0.02) * frontMask;
        const oralParting = gaussian2(angX, faceY + 0.107, 0.21, 0.012) * frontMask;
        const philtrumGroove = gaussian2(angX, faceY + 0.062, 0.045, 0.024) * frontMask;

        z += upperLip * 0.042 + lowerLipShape * 0.044 - oralParting * 0.048 - philtrumGroove * 0.012;
        lipBand = clamp((upperLip + lowerLipShape) * 1.15 - oralParting * 0.5, 0, 1);
        socketShadow = Math.max(socketShadow, oralParting * 0.9);
      }

      const pIdx = iv * ringStride + iu;
      basePos[pIdx * 3] = x;
      basePos[pIdx * 3 + 1] = y;
      basePos[pIdx * 3 + 2] = z;

      uvs[pIdx * 2] = u;
      uvs[pIdx * 2 + 1] = v;

      // Subsurface-inspired Vertex Skin Shading (warm olive skin, rose cheeks, vermilion lips)
      let rC = 0.76;
      let gC = 0.415;
      let bC = 0.265;

      // Slightly warmer neck shadow near collar
      const neckAo = (1 - smoothstep(0.05, 0.25, v)) * 0.08;
      rC -= neckAo;
      gC -= neckAo * 1.05;
      bC -= neckAo * 1.1;

      // Microvascular warmth on cheeks/nose
      rC += cheekWarmth * 0.05;
      gC -= cheekWarmth * 0.025;
      bC -= cheekWarmth * 0.03;

      // Natural vermilion lips
      rC = rC * (1 - lipBand) + 0.77 * lipBand;
      gC = gC * (1 - lipBand) + 0.44 * lipBand;
      bC = bC * (1 - lipBand) + 0.41 * lipBand;

      // Soft ambient occlusion in eye sockets, nostrils & mouth groove
      rC *= 1 - socketShadow * 0.24;
      gC *= 1 - socketShadow * 0.28;
      bC *= 1 - socketShadow * 0.3;

      colors[pIdx * 3] = clamp(rC, 0, 1);
      colors[pIdx * 3 + 1] = clamp(gC, 0, 1);
      colors[pIdx * 3 + 2] = clamp(bC, 0, 1);

      // ---------------------------------------------------------------------
      // MORPH TARGET DELTAS
      // ---------------------------------------------------------------------
      // Target 0: jawOpen — rotates mandible & lower lip smoothly downward cleanly parting mouth
      const lowerJawMask =
        smoothstep(-0.098, -0.135, y) *
        smoothstep(-0.26, -0.175, y) *
        smoothstep(0.0, 0.28, cosT);
      if (lowerJawMask > 0.001) {
        const dropAngle = 0.15 * lowerJawMask;
        const dy = y - jawHingeY;
        const dz = z - jawHingeZ;
        const cosA = Math.cos(dropAngle);
        const sinA = Math.sin(dropAngle);
        const ny = dy * cosA - dz * sinA + jawHingeY;
        const nz = dy * sinA + dz * cosA + jawHingeZ;
        morphJaw[pIdx * 3] = 0;
        morphJaw[pIdx * 3 + 1] = ny - y;
        morphJaw[pIdx * 3 + 2] = nz - z;
      }

      // Target 1: smileWide — pulls mouth corners laterally/up & softly raises cheeks
      if (frontMask > 0.001) {
        const cornerL = gaussian2(theta + 0.2, y + 0.107, 0.14, 0.045) * frontMask;
        const cornerR = gaussian2(theta - 0.2, y + 0.107, 0.14, 0.045) * frontMask;
        const cheekLift =
          (gaussian2(theta + 0.35, y - 0.01, 0.2, 0.05) +
            gaussian2(theta - 0.35, y - 0.01, 0.2, 0.05)) *
          frontMask;
        morphSmile[pIdx * 3] = (-cornerL + cornerR) * 0.022;
        morphSmile[pIdx * 3 + 1] = (cornerL + cornerR) * 0.018 + cheekLift * 0.014;
        morphSmile[pIdx * 3 + 2] = -(cornerL + cornerR) * 0.008 + cheekLift * 0.01;
      }

      // Target 2: lipRound — narrows lip aperture horizontally and protrudes slightly for vowel rounding
      if (frontMask > 0.001) {
        const mouthArea = gaussian2(theta, y + 0.107, 0.23, 0.042) * frontMask;
        morphRound[pIdx * 3] = -Math.sign(x) * Math.min(Math.abs(x), 0.022) * mouthArea;
        morphRound[pIdx * 3 + 1] = (y < -0.107 ? -0.006 : 0.004) * mouthArea;
        morphRound[pIdx * 3 + 2] = mouthArea * 0.022;
      }

      // Target 3: browRaise — elevates supraorbital ridge & mid-forehead
      if (frontMask > 0.001) {
        const browMask =
          (gaussian2(theta + 0.32, y - 0.14, 0.22, 0.055) +
            gaussian2(theta - 0.32, y - 0.14, 0.22, 0.055)) *
          frontMask;
        morphBrow[pIdx * 3] = 0;
        morphBrow[pIdx * 3 + 1] = browMask * 0.022;
        morphBrow[pIdx * 3 + 2] = browMask * 0.004;
      }
    }
  }

  const indices: number[] = [];
  for (let iv = 0; iv < verticalSegs; iv++) {
    for (let iu = 0; iu < radialSegs; iu++) {
      const a = iv * ringStride + iu;
      const b = (iv + 1) * ringStride + iu;
      const c = (iv + 1) * ringStride + (iu + 1);
      const d = iv * ringStride + (iu + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(basePos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.morphTargetsRelative = true;
  geo.morphAttributes.position = [
    new THREE.BufferAttribute(morphJaw, 3),
    new THREE.BufferAttribute(morphSmile, 3),
    new THREE.BufferAttribute(morphRound, 3),
    new THREE.BufferAttribute(morphBrow, 3),
  ];
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a continuous swept-back professor hair volume with natural temple silver streaks.
 */
function buildHairCapGeometry(): THREE.BufferGeometry {
  const radialSegs = 56;
  const verticalSegs = 28;
  const ringStride = radialSegs + 1;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= verticalSegs; iv++) {
    const t = iv / verticalSegs; // 0 = hairline/nape perimeter, 1 = crown apex
    for (let iu = 0; iu <= radialSegs; iu++) {
      const u = iu / radialSegs;
      const theta = (u - 0.5) * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Hairline dips low in back nape and climbs above forehead in front, dipping at temples (sideburns)
      const isTemple = Math.exp(-Math.pow((Math.abs(theta) - Math.PI * 0.48) / 0.26, 2));
      const frontForehead = smoothstep(0.1, 0.85, cosT);
      const backNape = smoothstep(-0.2, -0.85, cosT);

      const perimeterY =
        0.225 * frontForehead +
        0.04 * isTemple +
        -0.06 * backNape +
        0.12 * (1 - frontForehead - isTemple - backNape);
      const y = perimeterY + t * (0.452 - perimeterY);

      // Volume stands proud above cranium with sculpted wave ridges
      const domeRadius = Math.sqrt(Math.max(0.02, 1 - Math.pow(t * 0.94, 2)));
      const pompadourLift = frontForehead * Math.sin(t * Math.PI) * 0.052;
      const waveRidges = Math.sin(theta * 14 + t * 4) * 0.006 * (1 - t * 0.6);

      const rx = (0.312 * domeRadius + waveRidges) * (1 - t * 0.15) + 0.028 * (1 - t);
      const rz =
        (0.352 * domeRadius + pompadourLift + waveRidges) * (1 - t * 0.15) +
        0.024 * (1 - t);

      const x = sinT * rx;
      const z = cosT * rz - 0.015;

      positions.push(x, y, z);

      // Charcoal hair base with distinguished silver-grey temple/sideburn streaks
      const silverAmt = clamp(isTemple * 0.72 + frontForehead * (1 - t) * 0.28, 0, 0.85);
      const strandShade = 0.9 + 0.1 * Math.sin(theta * 24 + t * 5);
      const r = (0.16 * (1 - silverAmt) + 0.74 * silverAmt) * strandShade;
      const g = (0.18 * (1 - silverAmt) + 0.78 * silverAmt) * strandShade;
      const b = (0.23 * (1 - silverAmt) + 0.84 * silverAmt) * strandShade;
      colors.push(r, g, b);
    }
  }

  for (let iv = 0; iv < verticalSegs; iv++) {
    for (let iu = 0; iu < radialSegs; iu++) {
      const a = iv * ringStride + iu;
      const b = (iv + 1) * ringStride + iu;
      const c = (iv + 1) * ringStride + (iu + 1);
      const d = iv * ringStride + (iu + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a tailored lab coat torso mesh with V-front notch and rounded shoulders.
 */
function buildLabCoatTorsoGeometry(): THREE.BufferGeometry {
  const radialSegs = 48;
  const verticalSegs = 24;
  const ringStride = radialSegs + 1;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= verticalSegs; iv++) {
    const v = iv / verticalSegs; // 0 = lower hem (-0.42), 1 = collar shoulder line (+0.45)
    const y = -0.44 + v * 0.89;

    const widthProfile =
      v < 0.72
        ? 0.44 - v * 0.06 + smoothstep(0.45, 0.78, v) * 0.16
        : 0.54 * Math.sqrt(Math.max(0.08, 1 - Math.pow((v - 0.72) / 0.31, 2)));
    const depthProfile =
      v < 0.74
        ? 0.27 + Math.sin(v * Math.PI) * 0.05
        : 0.29 * Math.sqrt(Math.max(0.12, 1 - Math.pow((v - 0.74) / 0.29, 2)));

    for (let iu = 0; iu <= radialSegs; iu++) {
      const u = iu / radialSegs;
      const theta = (u - 0.5) * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Subtle V-neck indent in upper chest front
      const frontCenter = Math.exp(-Math.pow(theta / 0.35, 2));
      const vNeckCut = v > 0.35 ? smoothstep(0.35, 0.96, v) * frontCenter : 0;

      const x = sinT * widthProfile;
      const z = cosT * depthProfile - vNeckCut * 0.065;
      positions.push(x, y, z);

      // Subtle fabric shading inside folds & lower hem
      const shade = 0.94 + 0.06 * smoothstep(0.1, 0.9, v) - vNeckCut * 0.06;
      colors.push(0.97 * shade, 0.98 * shade, 0.99 * shade);
    }
  }

  for (let iv = 0; iv < verticalSegs; iv++) {
    for (let iu = 0; iu < radialSegs; iu++) {
      const a = iv * ringStride + iu;
      const b = (iv + 1) * ringStride + iu;
      const c = (iv + 1) * ringStride + (iu + 1);
      const d = iv * ringStride + (iu + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an anatomically contoured 5-finger articulated professor hand mesh group.
 */
function buildSculptedHand(
  sign: -1 | 1,
  skinMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): THREE.Group {
  const hand = new THREE.Group();

  // Contoured palm
  const palmCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(sign * 0.003, -0.045, 0.015),
    new THREE.Vector3(sign * 0.005, -0.088, 0.024),
  ]);
  const palmGeo = trackGeo(
    buildSculptedLoftTube({
      curve: palmCurve,
      tubularSegments: 10,
      radialSegments: 14,
      radiusAt: (t) => ({
        rx: 0.042 - t * 0.003,
        ry: 0.018 + (1 - t) * 0.004,
      }),
    })
  );
  hand.add(new THREE.Mesh(palmGeo, skinMat));

  // Four natural slightly curled fingers
  const fingerSpecs = [
    { xOff: sign * -0.026, len: 0.068, rad: 0.0092, curl: 0.25 },
    { xOff: sign * -0.009, len: 0.074, rad: 0.0095, curl: 0.28 },
    { xOff: sign * 0.009, len: 0.068, rad: 0.009, curl: 0.32 },
    { xOff: sign * 0.025, len: 0.056, rad: 0.008, curl: 0.36 },
  ];

  for (const f of fingerSpecs) {
    const fCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(f.xOff, -0.082, 0.022),
      new THREE.Vector3(f.xOff, -0.082 - f.len * 0.55, 0.028 + f.curl * 0.03),
      new THREE.Vector3(f.xOff, -0.082 - f.len, 0.015 + f.curl * 0.05),
    ]);
    const fGeo = trackGeo(
      buildSculptedLoftTube({
        curve: fCurve,
        tubularSegments: 8,
        radialSegments: 10,
        radiusAt: (t) => {
          const r = f.rad * (1 - t * 0.28);
          return { rx: r, ry: r * 0.92 };
        },
      })
    );
    hand.add(new THREE.Mesh(fGeo, skinMat));
  }

  // Opposed thumb
  const thumbCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(sign * -0.032, -0.025, 0.018),
    new THREE.Vector3(sign * -0.052, -0.052, 0.036),
    new THREE.Vector3(sign * -0.045, -0.078, 0.05),
  ]);
  const thumbGeo = trackGeo(
    buildSculptedLoftTube({
      curve: thumbCurve,
      tubularSegments: 8,
      radialSegments: 10,
      radiusAt: (t) => {
        const r = 0.0115 * (1 - t * 0.24);
        return { rx: r, ry: r };
      },
    })
  );
  hand.add(new THREE.Mesh(thumbGeo, skinMat));

  return hand;
}

export function buildDoctorAscleonCharacter(): DoctorCharacterRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // Materials
  const headSkinMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.44,
      metalness: 0.02,
      clearcoat: 0.08,
      clearcoatRoughness: 0.62,
      sheen: 0.36,
      sheenRoughness: 0.58,
      sheenColor: new THREE.Color(0xf2a694),
    })
  );
  const handSkinMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe4b38e,
      roughness: 0.46,
      metalness: 0.02,
      sheen: 0.28,
      sheenRoughness: 0.62,
      sheenColor: new THREE.Color(0xf2a694),
    })
  );
  const lipMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc57467,
      roughness: 0.44,
      metalness: 0.02,
    })
  );
  const mouthCavityMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x351015,
    })
  );
  const teethMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf7f4ef,
      roughness: 0.22,
      metalness: 0.04,
    })
  );
  const hairVertexMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.58,
      metalness: 0.08,
    })
  );
  const moustacheVertexMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.08,
      sheen: 0.24,
      sheenRoughness: 0.6,
      sheenColor: new THREE.Color(0x94a3b8),
    })
  );
  const coatVertexMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.68,
      metalness: 0.03,
    })
  );
  const coatSolidMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf6f8fb,
      roughness: 0.68,
      metalness: 0.03,
    })
  );
  const shirtMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.58,
      metalness: 0.05,
    })
  );
  const tieMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xc2410c,
      roughness: 0.36,
      metalness: 0.14,
      sheen: 0.35,
      sheenRoughness: 0.4,
      sheenColor: new THREE.Color(0xff9b6a),
    })
  );
  const orangePinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff4c00,
      emissive: new THREE.Color(0xff4c00),
      emissiveIntensity: 0.28,
      roughness: 0.26,
      metalness: 0.55,
    })
  );
  const stethoscopeTubeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.42,
      metalness: 0.12,
    })
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.18,
      metalness: 0.88,
    })
  );
  const frameGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd4a348,
      roughness: 0.22,
      metalness: 0.85,
    })
  );
  const lensMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.085,
      depthWrite: false,
      roughness: 0.08,
      metalness: 0.05,

    })
  );
  const irisTexture = trackTex(createIrisDataTexture(64));
  const irisMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: irisTexture,
      roughness: 0.22,
      metalness: 0.04,
    })
  );
  const scleraMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      roughness: 0.14,
      metalness: 0.02,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    })
  );
  const catchlightMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
    })
  );

  const root = new THREE.Group();
  root.name = "DrAscleonRoot";

  // ---------------------------------------------------------------------------
  // TORSO: Continuous Tailored Lab Coat + Notched Lapels + Shirt/Tie + Emblem
  // ---------------------------------------------------------------------------
  const torso = new THREE.Group();
  torso.position.set(0, -0.56, 0);
  root.add(torso);

  const coatTorsoGeo = trackGeo(buildLabCoatTorsoGeometry());
  torso.add(new THREE.Mesh(coatTorsoGeo, coatVertexMat));

  // Inner dark shirt placket inside V-front opening
  const shirtPanelCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.08, 0.21),
    new THREE.Vector3(0, 0.28, 0.22),
    new THREE.Vector3(0, 0.44, 0.14),
  ]);
  const shirtPanelGeo = trackGeo(
    buildSculptedLoftTube({
      curve: shirtPanelCurve,
      tubularSegments: 10,
      radialSegments: 14,
      radiusAt: (t) => ({ rx: 0.125 * (1 - t * 0.28), ry: 0.036 }),
    })
  );
  torso.add(new THREE.Mesh(shirtPanelGeo, shirtMat));

  // Continuous sculpted left & right notched coat lapels
  for (const sign of [-1, 1] as const) {
    const lapelCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sign * 0.02, 0.03, 0.292),
      new THREE.Vector3(sign * 0.115, 0.21, 0.268),
      new THREE.Vector3(sign * 0.165, 0.37, 0.215),
      new THREE.Vector3(sign * 0.155, 0.455, 0.05),
    ]);
    const lapelGeo = trackGeo(
      buildSculptedLoftTube({
        curve: lapelCurve,
        tubularSegments: 14,
        radialSegments: 10,
        radiusAt: (t) => ({
          rx: 0.028 + Math.sin(t * Math.PI) * 0.036,
          ry: 0.014,
        }),
      })
    );
    torso.add(new THREE.Mesh(lapelGeo, coatSolidMat));
  }

  // Stand coat collar wrapping cleanly around neck base
  const collarRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.175, 0.036, 12, 28, Math.PI * 1.4)),
    coatSolidMat
  );
  collarRing.rotation.x = Math.PI / 2;
  collarRing.rotation.z = Math.PI * 0.8;
  collarRing.position.set(0, 0.46, -0.02);
  torso.add(collarRing);

  // Sculpted Windsor Tie Knot & Tapered Blade
  const tieKnotGeo = trackGeo(
    buildSculptedLoftTube({
      curve: new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.425, 0.195),
        new THREE.Vector3(0, 0.375, 0.228),
      ]),
      tubularSegments: 6,
      radialSegments: 12,
      radiusAt: (t) => ({ rx: 0.044 - t * 0.016, ry: 0.022 }),
    })
  );
  torso.add(new THREE.Mesh(tieKnotGeo, tieMat));

  const tieBladeGeo = trackGeo(
    buildSculptedLoftTube({
      curve: new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.375, 0.228),
        new THREE.Vector3(0, 0.24, 0.268),
        new THREE.Vector3(0, 0.11, 0.278),
      ]),
      tubularSegments: 10,
      radialSegments: 12,
      radiusAt: (t) => ({
        rx: 0.026 + Math.sin(t * Math.PI * 0.85) * 0.024,
        ry: 0.011,
      }),
    })
  );
  torso.add(new THREE.Mesh(tieBladeGeo, tieMat));

  // Ascleon Orange Emblem Lapel Pin on left chest
  const pinGroup = new THREE.Group();
  pinGroup.position.set(0.205, 0.255, 0.265);
  pinGroup.rotation.y = 0.25;
  const pinDisc = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.034, 0.034, 0.014, 20)),
    orangePinMat
  );
  pinDisc.rotation.x = Math.PI / 2;
  pinGroup.add(pinDisc);
  const pinRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.036, 0.006, 8, 20)),
    frameGoldMat
  );
  pinGroup.add(pinRing);
  torso.add(pinGroup);

  // Coat breast pocket & clipped pen
  const pocket = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.15, 0.14, 0.016)),
    coatSolidMat
  );
  pocket.position.set(0.225, 0.095, 0.278);
  pocket.rotation.y = 0.24;
  torso.add(pocket);

  const pocketPen = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.12, 10)),
    orangePinMat
  );
  pocketPen.position.set(0.255, 0.155, 0.282);
  pocketPen.rotation.z = -0.12;
  torso.add(pocketPen);

  // ---------------------------------------------------------------------------
  // 3D BINAURAL STETHOSCOPE draped over coat shoulders
  // ---------------------------------------------------------------------------
  const stethLeftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.18, 0.45, -0.07),
    new THREE.Vector3(-0.22, 0.49, 0.08),
    new THREE.Vector3(-0.19, 0.27, 0.265),
    new THREE.Vector3(-0.16, 0.02, 0.292),
  ]);
  torso.add(
    new THREE.Mesh(
      trackGeo(new THREE.TubeGeometry(stethLeftCurve, 28, 0.019, 10, false)),
      stethoscopeTubeMat
    )
  );

  const stethRightCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.18, 0.45, -0.07),
    new THREE.Vector3(0.22, 0.49, 0.08),
    new THREE.Vector3(0.19, 0.29, 0.265),
    new THREE.Vector3(0.165, 0.11, 0.285),
  ]);
  torso.add(
    new THREE.Mesh(
      trackGeo(new THREE.TubeGeometry(stethRightCurve, 28, 0.019, 10, false)),
      stethoscopeTubeMat
    )
  );

  const stethBackCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.18, 0.45, -0.07),
    new THREE.Vector3(0, 0.44, -0.18),
    new THREE.Vector3(0.18, 0.45, -0.07),
  ]);
  torso.add(
    new THREE.Mesh(
      trackGeo(new THREE.TubeGeometry(stethBackCurve, 20, 0.019, 10, false)),
      stethoscopeTubeMat
    )
  );

  const stethoscopeChestpiece = new THREE.Group();
  stethoscopeChestpiece.position.set(-0.16, -0.01, 0.3);
  const bellBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.052, 0.044, 0.022, 24)),
    chromeMat
  );
  bellBase.rotation.x = Math.PI / 2;
  stethoscopeChestpiece.add(bellBase);
  const bellRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.05, 0.007, 8, 24)),
    stethoscopeTubeMat
  );
  bellRim.position.z = 0.011;
  stethoscopeChestpiece.add(bellRim);
  torso.add(stethoscopeChestpiece);

  // ---------------------------------------------------------------------------
  // CONNECTED ARTICULATED ARMS (Shoulder -> Coat Sleeve -> Elbow -> Forearm -> Hand)
  // ---------------------------------------------------------------------------
  // All fingers and the wand share one pivot, attached to the cuff below.
  const grip = new THREE.Group();
  grip.name = "PointerGrip";
  const sphere = trackGeo(new THREE.SphereGeometry(1, 20, 14));
  const palm = new THREE.Mesh(sphere, handSkinMat);
  palm.scale.set(0.066, 0.076, 0.052);
  palm.position.z = -0.02;
  grip.add(palm);
  for (let i = 0; i < 4; i++) {
    const finger = new THREE.Mesh(sphere, handSkinMat);
    finger.scale.set(0.046 - i * 0.003, 0.019, 0.026);
    finger.position.set(0.014, 0.048 - i * 0.031, 0.026);
    grip.add(finger);
  }
  const thumb = new THREE.Mesh(sphere, handSkinMat);
  thumb.scale.set(0.024, 0.043, 0.025);
  thumb.position.set(-0.027, 0.018, 0.039);
  thumb.rotation.z = -0.48;
  grip.add(thumb);
  const rod = (bottom: number, top: number, r: number, mat: THREE.Material) => {
    const part = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(r, r, top - bottom, 16)), mat);
    part.position.y = (bottom + top) / 2;
    grip.add(part);
  };
  rod(-0.116, 0.106, 0.021, shirtMat);
  rod(-0.12, -0.103, 0.023, frameGoldMat);
  rod(0.095, 0.121, 0.022, frameGoldMat);
  rod(0.12, 0.442, 0.012, stethoscopeTubeMat);
  rod(0.397, 0.425, 0.014, frameGoldMat);
  const tip = new THREE.Mesh(sphere, orangePinMat);
  tip.name = "PointerTip";
  tip.scale.setScalar(0.031);
  tip.position.y = 0.45;
  grip.add(tip);

  const buildArmRig = (sign: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(sign * 0.45, 0.34, 0.0);

    const upperCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.02, 0),
      new THREE.Vector3(sign * 0.05, -0.12, 0.01),
      new THREE.Vector3(sign * 0.08, -0.26, 0.02),
    ]);
    const upperGeo = trackGeo(
      buildSculptedLoftTube({
        curve: upperCurve,
        tubularSegments: 12,
        radialSegments: 14,
        radiusAt: (t) => {
          const r = 0.115 - t * 0.024;
          return { rx: r, ry: r * 0.94 };
        },
      })
    );
    arm.add(new THREE.Mesh(upperGeo, coatSolidMat));

    const forearm = new THREE.Group();
    forearm.position.set(sign * 0.08, -0.26, 0.02);
    arm.add(forearm);

    const forearmCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(sign * -0.02, -0.1, 0.09),
      new THREE.Vector3(sign * -0.04, -0.18, 0.2),
    ]);
    const forearmGeo = trackGeo(
      buildSculptedLoftTube({
        curve: forearmCurve,
        tubularSegments: 12,
        radialSegments: 14,
        radiusAt: (t) => {
          const r = 0.088 - t * 0.016;
          return { rx: r, ry: r * 0.94 };
        },
      })
    );
    forearm.add(new THREE.Mesh(forearmGeo, coatSolidMat));

    // Wrist shirt cuff peeking cleanly out of coat sleeve
    const wristAnchor = new THREE.Group();
    wristAnchor.position.set(sign * -0.04, -0.18, 0.2);
    wristAnchor.rotation.x = -Math.PI * 0.32;
    forearm.add(wristAnchor);

    const cuff = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.056, 0.058, 0.028, 16)),
      shirtMat
    );
    wristAnchor.add(cuff);

    const shoulder = new THREE.Mesh(sphere, coatSolidMat);
    shoulder.scale.set(0.116, 0.11, 0.11);
    arm.add(shoulder);
    const elbow = new THREE.Mesh(sphere, coatSolidMat);
    elbow.scale.setScalar(0.091);
    forearm.add(elbow);
    const hand = sign === 1 ? grip : buildSculptedHand(sign, handSkinMat, trackGeo);
    hand.position.set(0, sign === 1 ? -0.063 : -0.012, 0);
    hand.rotation.y = sign * 0.35;
    wristAnchor.add(hand);

    torso.add(arm);
    return { arm, forearm };
  };

  const rightArmBuilt = buildArmRig(1);
  const leftArmBuilt = buildArmRig(-1);

  // ---------------------------------------------------------------------------
  // SCULPTED HEAD MESH (with Morph Targets), HAIR, EARS, EYES & GREAT MOUSTACHE
  // ---------------------------------------------------------------------------
  const head = new THREE.Group();
  head.position.set(0, 0.17, 0.01);
  root.add(head);

  const headGeo = trackGeo(buildSculptedHeadGeometry());
  const headMesh = new THREE.Mesh(headGeo, headSkinMat);
  headMesh.name = "SculptedHeadMesh";
  headMesh.morphTargetInfluences = [0, 0, 0, 0];
  head.add(headMesh);

  // Sculpted anatomical Ears
  for (const sign of [-1, 1] as const) {
    const earOuter = new THREE.Mesh(
      trackGeo(
        buildSculptedLoftTube({
          curve: new THREE.CatmullRomCurve3([
            new THREE.Vector3(0, 0.068, 0.005),
            new THREE.Vector3(sign * 0.018, 0.038, -0.022),
            new THREE.Vector3(sign * 0.016, -0.018, -0.016),
            new THREE.Vector3(0, -0.058, 0.01),
          ]),
          tubularSegments: 12,
          radialSegments: 10,
          radiusAt: (t) => ({
            rx: 0.021 + Math.sin(t * Math.PI) * 0.009,
            ry: 0.014,
          }),
        })
      ),
      handSkinMat
    );
    earOuter.position.set(sign * 0.294, 0.02, -0.01);
    head.add(earOuter);
  }

  // Swept Silver-Fox Hair Volume (continuous mesh hugging cranium & temples)
  const hairMesh = new THREE.Mesh(trackGeo(buildHairCapGeometry()), hairVertexMat);
  head.add(hairMesh);

  // ---------------------------------------------------------------------------
  // EYES (Procedural Hazel Iris + Limbal Ring + Cornea + Eyelids) & SPECTACLES
  // ---------------------------------------------------------------------------
  const eyeGazeGroup = new THREE.Group();
  eyeGazeGroup.position.set(0, 0.062, 0.302);
  head.add(eyeGazeGroup);

  const makeEye = (x: number) => {
    const eyeSocket = new THREE.Group();
    eyeSocket.position.set(x, 0, 0);

    const eyeball = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.044, 24, 20)),
      scleraMat
    );
    eyeball.scale.set(1.04, 0.96, 0.94);
    eyeSocket.add(eyeball);

    // Iris textured cap facing forward
    const irisCap = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(0.029, 32)),
      irisMat
    );
    irisCap.name = "HazelIris";
    irisCap.position.set(0, 0, 0.0415);
    eyeSocket.add(irisCap);

    const catchlight = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.0045, 8, 8)),
      catchlightMat
    );
    catchlight.position.set(0.0085, 0.0085, 0.044);
    eyeSocket.add(catchlight);

    const eyelid = new THREE.Mesh(
      trackGeo(
        new THREE.SphereGeometry(0.0465, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.54)
      ),
      handSkinMat
    );
    eyelid.scale.set(1.06, 0.98, 0.98);
    eyelid.rotation.x = -Math.PI * 0.48; // open resting angle
    eyeSocket.add(eyelid);

    eyeGazeGroup.add(eyeSocket);
    return eyelid;
  };

  const eyelidLeft = makeEye(-0.112);
  const eyelidRight = makeEye(0.112);

  // Tapered Senior Professor Eyebrows sculpted along curved splines
  const makeBrow = (sign: -1 | 1) => {
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sign * 0.045, 0.15, 0.38),
      new THREE.Vector3(sign * 0.112, 0.166, 0.377),
      new THREE.Vector3(sign * 0.175, 0.143, 0.312),
    ]);
    const browGeo = trackGeo(
      buildSculptedLoftTube({
        curve: browCurve,
        tubularSegments: 12,
        radialSegments: 10,
        radiusAt: (t) => ({
          rx: 0.015 * (1 - t * 0.42),
          ry: 0.009 * (1 - t * 0.35),
        }),
        colorAt: (t) => {
          const s = 0.052 + t * 0.09;
          return [s, s + 0.02, s + 0.05];
        },
      })
    );
    const mesh = new THREE.Mesh(browGeo, hairVertexMat);
    head.add(mesh);
    return mesh;
  };
  const browLeft = makeBrow(-1);
  const browRight = makeBrow(1);

  // Sleek Gold-Titanium Professor Spectacles
  const glassesGroup = new THREE.Group();
  glassesGroup.position.set(0, 0.058, 0.386);
  head.add(glassesGroup);

  const rimGeo = trackGeo(new THREE.TorusGeometry(0.064, 0.0068, 10, 32));
  const lensGeo = trackGeo(new THREE.CircleGeometry(0.061, 24));

  for (const sign of [-1, 1] as const) {
    const rim = new THREE.Mesh(rimGeo, frameGoldMat);
    rim.position.set(sign * 0.112, 0, 0);
    rim.scale.set(1.16, 0.88, 1);
    glassesGroup.add(rim);

    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.set(sign * 0.112, 0, -0.002);
    lens.scale.set(1.13, 0.85, 1);
    glassesGroup.add(lens);

    const templeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sign * 0.186, 0.008, -0.004),
      new THREE.Vector3(sign * 0.298, 0.006, -0.22),
      new THREE.Vector3(sign * 0.296, -0.025, -0.34),
    ]);
    glassesGroup.add(
      new THREE.Mesh(
        trackGeo(new THREE.TubeGeometry(templeCurve, 14, 0.0048, 8, false)),
        frameGoldMat
      )
    );
  }

  const bridgeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.042, 0.012, 0.002),
    new THREE.Vector3(0, 0.024, 0.014),
    new THREE.Vector3(0.042, 0.012, 0.002),
  ]);
  glassesGroup.add(
    new THREE.Mesh(
      trackGeo(new THREE.TubeGeometry(bridgeCurve, 10, 0.0052, 8, false)),
      frameGoldMat
    )
  );

  // ---------------------------------------------------------------------------
  // LANDMARK SCULPTED GREAT MOUSTACHE (Handlebar Signature, Vertex-Colored)
  // ---------------------------------------------------------------------------
  const moustacheGroup = new THREE.Group();
  moustacheGroup.name = "GreatMoustache";
  moustacheGroup.position.set(0, -0.072, 0.35);
  head.add(moustacheGroup);

  const centerMustacheGeo = trackGeo(
    buildSculptedLoftTube({
      curve: new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.045, -0.006, -0.002),
        new THREE.Vector3(0, 0.004, 0.016),
        new THREE.Vector3(0.045, -0.006, -0.002),
      ]),
      tubularSegments: 14,
      radialSegments: 14,
      radiusAt: (t, ang) => {
        const ridge = 1 + 0.08 * Math.sin(ang * 8);
        const swell = Math.sin(t * Math.PI);
        return { rx: (0.018 + swell * 0.016) * ridge, ry: (0.016 + swell * 0.01) * ridge };
      },
      colorAt: (_t, ang) => {
        const s = 0.15 + 0.06 * Math.sin(ang * 5);
        return [s, s + 0.01, s + 0.03];
      },
    })
  );
  moustacheGroup.add(new THREE.Mesh(centerMustacheGeo, moustacheVertexMat));

  const makeSculptedMoustacheWing = (sign: -1 | 1): THREE.Group => {
    const wing = new THREE.Group();
    wing.position.set(sign * 0.015, 0.0, 0.006);

    const wingCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.004, 0.008),
      new THREE.Vector3(sign * 0.055, 0.0, 0.006),
      new THREE.Vector3(sign * 0.115, -0.022, -0.018),
      new THREE.Vector3(sign * 0.165, -0.006, -0.052),
      new THREE.Vector3(sign * 0.19, 0.024, -0.074),
    ]);

    const wingGeo = trackGeo(
      buildSculptedLoftTube({
        curve: wingCurve,
        tubularSegments: 24,
        radialSegments: 14,
        radiusAt: (t, ang) => {
          // Lush sculpted fullness tapering sharply to an upturned handlebar tip
          const hairStrands = 1 + 0.08 * Math.sin(ang * 9 + t * 8);
          const taper =
            t < 0.28
              ? 0.026 + t * 0.03
              : 0.034 * Math.pow(1 - (t - 0.28) / 0.72, 1.35) + 0.003;
          return { rx: taper * hairStrands, ry: taper * 0.76 * hairStrands };
        },
        colorAt: (t, ang) => {
          const streak = smoothstep(0.2, 0.75, t) * (0.4 + 0.4 * Math.sin(ang * 4));
          const base = 0.15 + streak * 0.42;
          return [base, base + 0.015, base + 0.038];
        },
      })
    );

    wing.add(new THREE.Mesh(wingGeo, moustacheVertexMat));
    return wing;
  };

  const moustacheLeftWing = makeSculptedMoustacheWing(-1);
  const moustacheRightWing = makeSculptedMoustacheWing(1);
  moustacheGroup.add(moustacheLeftWing);
  moustacheGroup.add(moustacheRightWing);

  // ---------------------------------------------------------------------------
  // INTERNAL ORAL CAVITY, DENTAL ARCHES & ARTICULATED JAW ANCHOR (No protruding spheres!)
  // ---------------------------------------------------------------------------
  const mouthCavity = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.068, 14, 12)),
    mouthCavityMat
  );
  mouthCavity.scale.set(1.15, 0.72, 0.65);
  mouthCavity.position.set(0, -0.107, 0.236);
  head.add(mouthCavity);

  const upperTeeth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.092, 0.016, 0.026)),
    teethMat
  );
  upperTeeth.position.set(0, -0.095, 0.262);
  head.add(upperTeeth);

  const jaw = new THREE.Group();
  jaw.name = "ArticulatedJaw";
  jaw.position.set(0, -0.02, 0.03);
  head.add(jaw);

  const lowerTeeth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.086, 0.014, 0.024)),
    teethMat
  );
  lowerTeeth.position.set(0, -0.098, 0.228);
  jaw.add(lowerTeeth);

  const lowerLip = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.008, 0.048, 6, 10)),
    lipMat
  );
  lowerLip.rotation.z = Math.PI / 2;
  lowerLip.position.set(0, -0.106, 0.245);
  jaw.add(lowerLip);

  return {
    root,
    torso,
    head,
    headMesh,
    jaw,
    lowerLip,
    moustacheGroup,
    moustacheLeftWing,
    moustacheRightWing,
    browLeft,
    browRight,
    eyelidLeft,
    eyelidRight,
    eyeGazeGroup,
    glassesGroup,
    grip,
    rightArm: rightArmBuilt.arm,
    leftArm: leftArmBuilt.arm,
    rightForearm: rightArmBuilt.forearm,
    leftForearm: leftArmBuilt.forearm,
    stethoscopeChestpiece,
    disposables: { geometries, materials, textures },
    animState: {
      speechEnv: 0,
      blinkTimer: 2.2,
      blinkPhase: 0,
      smoothedInput: 0,
    },
  };
}

export function updateDoctorCharacterAnimation(
  rig: DoctorCharacterRig,
  params: DoctorAnimationParams
): void {
  const { timeSec, dt, outputRms, inputRms, mood, isSpeaking, isListening, isPaused } = params;
  const safeDt = Math.min(0.1, Math.max(0.001, dt || 0.016));

  // 1. Speech Envelope -> Organic Morph Target Lip-Sync + Jaw Pivot + Handlebar Flex
  const targetSpeech =
    !isPaused && isSpeaking && outputRms > 0.005
      ? Math.min(1, Math.pow(outputRms * 5.4, 0.76))
      : 0;

  const lerpRate = targetSpeech > rig.animState.speechEnv ? 18 : 11;
  rig.animState.speechEnv +=
    (targetSpeech - rig.animState.speechEnv) * Math.min(1, safeDt * lerpRate);

  const syllableWave =
    0.58 + 0.42 * Math.sin(timeSec * 16.5 + Math.cos(timeSec * 6.3) * 0.8);
  const mouthOpen = rig.animState.speechEnv * syllableWave;

  const roundVowel =
    rig.animState.speechEnv *
    Math.max(0, Math.sin(timeSec * 7.8 + 0.9)) *
    0.58;
  const warmSmile =
    mood === "explaining" || mood === "storytelling"
      ? 0.24 + rig.animState.speechEnv * 0.14
      : mood === "emphasizing"
        ? 0.16
        : 0.1;
  const browTargetInfluence =
    mood === "questioning"
      ? 0.72
      : mood === "emphasizing"
        ? 0.46
        : mood === "thinking"
          ? 0.34
          : mouthOpen * 0.24;

  const influences = rig.headMesh.morphTargetInfluences;
  if (influences && influences.length >= 4) {
    influences[0] = clamp(mouthOpen * 0.95, 0, 1);
    influences[1] = clamp(warmSmile, 0, 1);
    influences[2] = clamp(roundVowel, 0, 1);
    influences[3] += (browTargetInfluence - influences[3]) * Math.min(1, safeDt * 7);
  }

  rig.jaw.rotation.x = mouthOpen * 0.22;
  rig.lowerLip.position.y = -0.106 - mouthOpen * 0.008;

  // Moustache gently lifts & handlebar wings flare on emphasis/speech
  rig.moustacheGroup.position.y = -0.072 + mouthOpen * 0.011;
  const wingFlare = mouthOpen * 0.085 + (mood === "emphasizing" ? 0.032 : 0);
  rig.moustacheLeftWing.rotation.z = -wingFlare;
  rig.moustacheRightWing.rotation.z = wingFlare;

  // 2. Smooth InputRMS for active listening feedback
  rig.animState.smoothedInput +=
    (Math.min(1, inputRms * 6) - rig.animState.smoothedInput) * Math.min(1, safeDt * 10);

  // 3. Natural Breathing & Posture
  const breath = Math.sin(timeSec * 1.55);
  rig.torso.position.y = -0.56 + breath * 0.007;
  rig.torso.rotation.x = breath * 0.011 + (isListening ? 0.042 : 0);

  // 4. Mood-Driven Head, Shoulder & Forearm Choreography
  let targetHeadYaw = Math.sin(timeSec * 0.55) * 0.06;
  let targetHeadPitch = Math.sin(timeSec * 0.85) * 0.025 + rig.animState.speechEnv * -0.022;
  let targetHeadRoll = Math.sin(timeSec * 0.42) * 0.024;

  let targetRightArmX = -0.04 + mouthOpen * -0.12;
  let targetRightArmZ = 0.04;
  let targetRightForearmX = -0.15 + mouthOpen * -0.16;
  let targetLeftArmX = -0.03 + mouthOpen * -0.07;
  const targetLeftArmZ = -0.04;
  let targetLeftForearmX = -0.12 + mouthOpen * -0.1;

  if (isPaused) {
    targetHeadYaw = 0;
    targetHeadPitch = 0.03;
    targetHeadRoll = 0;
  } else if (isListening) {
    targetHeadPitch = 0.055 + Math.sin(timeSec * 3.1) * 0.032 * rig.animState.smoothedInput;
    targetHeadYaw = 0.05;
    targetHeadRoll = 0.055;
  } else if (mood === "drawing") {
    targetHeadYaw = 0.22;
    targetHeadPitch = -0.04;
    targetRightArmX = -0.3 + Math.sin(timeSec * 3.2) * 0.07;
    targetRightArmZ = 0.2;
    targetRightForearmX = -0.32 + Math.cos(timeSec * 3.6) * 0.08;
  } else if (mood === "thinking") {
    targetHeadYaw = -0.14;
    targetHeadPitch = -0.08;
    targetHeadRoll = 0.06;
    targetRightArmX = -0.34;
    targetRightArmZ = -0.1;
    targetRightForearmX = -0.45;
  } else if (mood === "questioning") {
    targetHeadYaw = 0.08;
    targetHeadPitch = -0.035;
    targetHeadRoll = -0.07;
    targetLeftArmX = -0.2;
    targetLeftForearmX = -0.28;
  } else if (mood === "emphasizing") {
    targetHeadPitch = mouthOpen * 0.05;
    targetRightArmX = -0.22;
    targetRightForearmX = -0.26;
    targetLeftArmX = -0.18;
    targetLeftForearmX = -0.24;
  }

  const target = !isPaused && !isListening ? params.teachingTarget : null;
  const pointing = !isPaused && !isListening && (target || mood === "drawing" || mood === "emphasizing");
  if (pointing) {
    const height = clamp(target?.y ?? 0.24, -0.7, 0.65);
    targetHeadYaw = 0.21;
    targetHeadPitch = -height * 0.15;
    targetRightArmX = -0.75 - height * 0.24;
    targetRightArmZ = 0.23;
    targetRightForearmX = -1.2 - height * 0.3 - Math.sin(timeSec * 3) * 0.08;
  } else {
    targetRightArmX = -0.42;
    targetRightArmZ = 0;
    targetRightForearmX = -0.86;
  }

  const poseLerp = Math.min(1, safeDt * 6);
  rig.head.rotation.y += (targetHeadYaw - rig.head.rotation.y) * poseLerp;
  rig.head.rotation.x += (targetHeadPitch - rig.head.rotation.x) * poseLerp;
  rig.head.rotation.z += (targetHeadRoll - rig.head.rotation.z) * poseLerp;

  rig.rightArm.rotation.x += (targetRightArmX - rig.rightArm.rotation.x) * poseLerp;
  rig.rightArm.rotation.z += (targetRightArmZ - rig.rightArm.rotation.z) * poseLerp;
  rig.rightForearm.rotation.x += (targetRightForearmX - rig.rightForearm.rotation.x) * poseLerp;
  rig.leftArm.rotation.x += (targetLeftArmX - rig.leftArm.rotation.x) * poseLerp;
  rig.leftArm.rotation.z += (targetLeftArmZ - rig.leftArm.rotation.z) * poseLerp;
  rig.leftForearm.rotation.x += (targetLeftForearmX - rig.leftForearm.rotation.x) * poseLerp;

  // Cancel the articulated parents' rotations so the pointer tracks the board,
  // rather than swinging away from it as the shoulder and elbow flex.
  const wrist = rig.grip.parent!;
  const origin = rig.grip.getWorldPosition(new THREE.Vector3());
  const pitch = target
    ? Math.atan2(target.y - origin.y, target.x - origin.x)
    : pointing ? 0.64 + Math.sin(timeSec * 2.1) * 0.14 : 1.46;
  const aim = wrist.getWorldQuaternion(new THREE.Quaternion()).invert();
  aim.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), pitch - Math.PI / 2));
  rig.grip.quaternion.slerp(aim, Math.min(1, safeDt * 15));

  // 5. Eyebrow Mesh Sync
  const browLift =
    mood === "questioning"
      ? 0.016
      : mood === "emphasizing"
        ? 0.011
        : mood === "thinking"
          ? 0.008
          : mouthOpen * 0.006;
  rig.browLeft.position.y = browLift;
  rig.browRight.position.y = mood === "questioning" ? browLift * 1.4 : browLift;

  // 6. Natural Periodic Eye Blinking (~every 3.4s)
  rig.animState.blinkTimer -= safeDt;
  if (rig.animState.blinkTimer <= 0 && rig.animState.blinkPhase === 0) {
    rig.animState.blinkPhase = 1;
    rig.animState.blinkTimer = 2.8 + (Math.sin(timeSec * 7.3) + 1) * 0.9;
  }
  let eyelidPitch = -Math.PI * 0.48;
  if (rig.animState.blinkPhase > 0) {
    rig.animState.blinkPhase -= safeDt * 7.5;
    if (rig.animState.blinkPhase <= 0) {
      rig.animState.blinkPhase = 0;
    } else {
      const closedAmt = Math.sin(rig.animState.blinkPhase * Math.PI);
      eyelidPitch = -Math.PI * 0.48 + closedAmt * (Math.PI * 0.96);
    }
  }
  rig.eyelidLeft.rotation.x = eyelidPitch;
  rig.eyelidRight.rotation.x = eyelidPitch;

  // Subtle eye gaze micro-saccades
  rig.eyeGazeGroup.position.x =
    mood === "thinking" ? -0.009 : Math.sin(timeSec * 0.7) * 0.004;
  rig.eyeGazeGroup.position.y =
    mood === "thinking" ? 0.072 : 0.062 + Math.cos(timeSec * 1.1) * 0.0025;
}

export function disposeDoctorCharacter(rig: DoctorCharacterRig): void {
  for (const geo of rig.disposables.geometries) {
    geo.dispose();
  }
  for (const mat of rig.disposables.materials) {
    mat.dispose();
  }
  for (const tex of rig.disposables.textures) {
    tex.dispose();
  }
}