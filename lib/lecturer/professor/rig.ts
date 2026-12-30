export const PROFESSOR_RIG_V2_URL = "/models/dr-ascleon-professor-v2.glb";
export const PROFESSOR_RIG_LEGACY_URL = "/models/dr-ascleon.glb";

export const POINTER_STICK_CALIBRATION = Object.freeze({
  gripLength: 0.12,
  shaftLength: 0.62,
  tipOffsetY: 0.76,
  radiusGrip: 0.018,
  radiusShaft: 0.011,
  tipRadius: 0.018,
  tipHeight: 0.068,
});

export interface JointRotationClamp {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export type RigJointKey =
  | "neck"
  | "head"
  | "leftShoulder"
  | "leftArm"
  | "leftForeArm"
  | "leftHand"
  | "rightShoulder"
  | "rightArm"
  | "rightForeArm"
  | "rightHand"
  | "bookHinge"
  | "bookPageFlip";

export const PROFESSOR_JOINT_LIMITS: Readonly<Record<RigJointKey, JointRotationClamp>> =
  Object.freeze({
    neck: { minX: -0.22, maxX: 0.25, minY: -0.35, maxY: 0.35, minZ: -0.18, maxZ: 0.18 },
    head: { minX: -0.32, maxX: 0.32, minY: -0.58, maxY: 0.58, minZ: -0.26, maxZ: 0.26 },
    leftShoulder: { minX: -0.25, maxX: 0.25, minY: -0.2, maxY: 0.2, minZ: -0.2, maxZ: 0.35 },
    leftArm: { minX: -1.15, maxX: 0.9, minY: -0.55, maxY: 0.65, minZ: -0.65, maxZ: 1.2 },
    leftForeArm: { minX: -1.25, maxX: 0.2, minY: -0.35, maxY: 0.35, minZ: -0.95, maxZ: 0.95 },
    leftHand: { minX: -0.5, maxX: 0.5, minY: -0.35, maxY: 0.35, minZ: -0.55, maxZ: 0.55 },
    rightShoulder: { minX: -0.2, maxX: 0.2, minY: -0.18, maxY: 0.18, minZ: -0.25, maxZ: 0.2 },
    rightArm: { minX: -0.55, maxX: 0.45, minY: -0.3, maxY: 0.3, minZ: -0.45, maxZ: 0.35 },
    rightForeArm: { minX: -0.75, maxX: 0.2, minY: -0.25, maxY: 0.25, minZ: -0.3, maxZ: 0.3 },
    rightHand: { minX: -0.32, maxX: 0.32, minY: -0.22, maxY: 0.22, minZ: -0.22, maxZ: 0.22 },
    bookHinge: { minX: -0.25, maxX: 0.45, minY: -0.35, maxY: 0.45, minZ: -0.35, maxZ: 0.45 },
    bookPageFlip: { minX: -0.3, maxX: 0.45, minY: -0.45, maxY: 0.45, minZ: -0.4, maxZ: 0.45 },
  });

function clampVal(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(min, Math.min(max, v));
}

export function clampJointEuler(
  joint: RigJointKey,
  euler: { x: number; y: number; z: number }
): { x: number; y: number; z: number } {
  const lim = PROFESSOR_JOINT_LIMITS[joint];
  return {
    x: clampVal(euler.x, lim.minX, lim.maxX),
    y: clampVal(euler.y, lim.minY, lim.maxY),
    z: clampVal(euler.z, lim.minZ, lim.maxZ),
  };
}

export interface RigCapabilityAudit {
  meshCount: number;
  vertexCount: number;
  skinJointCount: number;
  animationCount: number;
  morphTargets: string[];
  hasPointerSocket: boolean;
  hasBookGripSocket: boolean;
  hasEyeGazeAnchor: boolean;
  hasArticulatedBookHinge: boolean;
  hasSculptedEyelidMorphs: boolean;
  faceBleedVerts: number;
  maxWeightSumError: number;
  dccBlockedItems: string[];
  extrasProvenance?: Record<string, unknown>;
}

interface GlbAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
}

interface GlbBufferView {
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}

export interface ParsedGlbJson {
  asset?: { version?: string; extras?: Record<string, unknown> };
  nodes?: Array<{ name?: string; children?: number[]; translation?: number[] }>;
  meshes?: Array<{
    name?: string;
    extras?: { targetNames?: string[] };
    primitives?: Array<{
      attributes?: Record<string, number>;
      targets?: Array<Record<string, number>>;
    }>;
  }>;
  skins?: Array<{ joints?: number[] }>;
  animations?: unknown[];
  accessors?: GlbAccessor[];
  bufferViews?: GlbBufferView[];
}

const COMPONENT_COUNTS: Record<string, number> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
};

function readAccessorTuples(
  view: DataView,
  binByteOffset: number,
  accessor: GlbAccessor,
  bufferView: GlbBufferView
): number[][] {
  const comps = COMPONENT_COUNTS[accessor.type] ?? 1;
  const base = binByteOffset + (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const compSize =
    accessor.componentType === 5126
      ? 4
      : accessor.componentType === 5123
        ? 2
        : accessor.componentType === 5121
          ? 1
          : 4;
  const stride = bufferView.byteStride ?? comps * compSize;
  const out: number[][] = new Array(accessor.count);
  for (let i = 0; i < accessor.count; i++) {
    const off = base + i * stride;
    const row: number[] = new Array(comps);
    for (let c = 0; c < comps; c++) {
      if (accessor.componentType === 5126) {
        row[c] = view.getFloat32(off + c * 4, true);
      } else if (accessor.componentType === 5123) {
        row[c] = view.getUint16(off + c * 2, true);
      } else if (accessor.componentType === 5121) {
        row[c] = view.getUint8(off + c);
      } else {
        row[c] = view.getFloat32(off + c * 4, true);
      }
    }
    out[i] = row;
  }
  return out;
}

const ARM_HAND_JOINT_NAMES = new Set([
  "LeftShoulder",
  "LeftArm",
  "LeftForeArm",
  "LeftHand",
  "PointerSocket",
  "RightShoulder",
  "RightArm",
  "RightForeArm",
  "RightHand",
  "BookHinge",
  "BookPageFlip",
]);
const EYELID_MORPH_RE = /blink|eyelid|eyeclose|eye_close/i;

export function auditRigCapabilities(
  parsed: ParsedGlbJson,
  binary?: { view: DataView; binByteOffset: number }
): RigCapabilityAudit {
  const nodes = parsed.nodes ?? [];
  const nodeNames = new Set(nodes.map((n) => n.name || ""));
  const meshes = parsed.meshes ?? [];
  const prim = meshes[0]?.primitives?.[0];
  const accessors = parsed.accessors ?? [];
  const bufferViews = parsed.bufferViews ?? [];

  const targetNames: string[] = [];
  if (Array.isArray(meshes[0]?.extras?.targetNames)) {
    for (const nm of meshes[0]!.extras!.targetNames!) {
      if (typeof nm === "string") targetNames.push(nm);
    }
  }

  const posIdx = prim?.attributes?.POSITION;
  const jointsIdx = prim?.attributes?.JOINTS_0;
  const weightsIdx = prim?.attributes?.WEIGHTS_0;
  const vertexCount = typeof posIdx === "number" ? (accessors[posIdx]?.count ?? 0) : 0;

  const skinJointNodes = parsed.skins?.[0]?.joints ?? [];
  const armHandSkinIndices = new Set<number>();
  for (let si = 0; si < skinJointNodes.length; si += 1) {
    const nm = nodes[skinJointNodes[si]]?.name || "";
    if (ARM_HAND_JOINT_NAMES.has(nm)) armHandSkinIndices.add(si);
  }

  let faceBleedVerts = 0;
  let maxWeightSumError = 0;

  if (
    binary &&
    typeof posIdx === "number" &&
    typeof jointsIdx === "number" &&
    typeof weightsIdx === "number"
  ) {
    const posAcc = accessors[posIdx];
    const jntAcc = accessors[jointsIdx];
    const wgtAcc = accessors[weightsIdx];
    const posBv = posAcc?.bufferView !== undefined ? bufferViews[posAcc.bufferView] : undefined;
    const jntBv = jntAcc?.bufferView !== undefined ? bufferViews[jntAcc.bufferView] : undefined;
    const wgtBv = wgtAcc?.bufferView !== undefined ? bufferViews[wgtAcc.bufferView] : undefined;

    if (posAcc && jntAcc && wgtAcc && posBv && jntBv && wgtBv) {
      const positions = readAccessorTuples(binary.view, binary.binByteOffset, posAcc, posBv);
      const joints = readAccessorTuples(binary.view, binary.binByteOffset, jntAcc, jntBv);
      const weights = readAccessorTuples(binary.view, binary.binByteOffset, wgtAcc, wgtBv);

      for (let i = 0; i < positions.length; i++) {
        const [px, py, pz] = positions[i];
        const jRow = joints[i];
        const wRow = weights[i];
        const sum = wRow[0] + wRow[1] + wRow[2] + wRow[3];
        const err = Math.abs(sum - 1);
        if (err > maxWeightSumError) maxWeightSumError = err;

        if (py > 0.68 && Math.abs(px) < 0.22 && pz < 0.065) {
          let hasArmBleed = false;
          for (let k = 0; k < 4; k++) {
            if (armHandSkinIndices.has(jRow[k]) && wRow[k] > 0.01) {
              hasArmBleed = true;
              break;
            }
          }
          if (hasArmBleed) faceBleedVerts += 1;
        }
      }
    }
  }

  const hasArticulatedBookHinge = nodeNames.has("BookHinge") || nodeNames.has("BookPageFlip");
  const hasSculptedEyelidMorphs = targetNames.some((nm) => EYELID_MORPH_RE.test(nm));
  const extrasProvenance = parsed.asset?.extras?.ascleonRigV2 as
    | Record<string, unknown>
    | undefined;

  const dccBlockedItems: string[] = [];
  if (!hasArticulatedBookHinge) dccBlockedItems.push("fused_book_mesh_separation");
  if (!hasSculptedEyelidMorphs) dccBlockedItems.push("sculpted_eyelid_and_eyeball_morphs");

  return {
    meshCount: meshes.length,
    vertexCount,
    skinJointCount: parsed.skins?.[0]?.joints?.length ?? 0,
    animationCount: parsed.animations?.length ?? 0,
    morphTargets: targetNames,
    hasPointerSocket: nodeNames.has("PointerSocket"),
    hasBookGripSocket: nodeNames.has("BookGripSocket"),
    hasEyeGazeAnchor: nodeNames.has("EyeGazeAnchor"),
    hasArticulatedBookHinge,
    hasSculptedEyelidMorphs,
    faceBleedVerts,
    maxWeightSumError,
    dccBlockedItems,
    extrasProvenance,
  };
}

export function inspectGlbRigBinary(input: Uint8Array | ArrayBuffer): RigCapabilityAudit {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20) {
    throw new Error("GLB buffer too short");
  }
  const magic = view.getUint32(0, true);
  if (magic !== 0x46546c67) {
    throw new Error("Invalid GLB magic header");
  }
  const jsonChunkLen = view.getUint32(12, true);
  const jsonChunkType = view.getUint32(16, true);
  if (jsonChunkType !== 0x4e4f534a) {
    throw new Error("Expected JSON chunk at offset 12");
  }
  const jsonBytes = bytes.subarray(20, 20 + jsonChunkLen);
  const jsonText = new TextDecoder("utf-8").decode(jsonBytes);
  const parsed = JSON.parse(jsonText) as ParsedGlbJson;

  const binHeaderOffset = 20 + jsonChunkLen;
  if (binHeaderOffset + 8 <= bytes.byteLength) {
    const binType = view.getUint32(binHeaderOffset + 4, true);
    if (binType === 0x004e4942) {
      return auditRigCapabilities(parsed, {
        view,
        binByteOffset: binHeaderOffset + 8,
      });
    }
  }
  return auditRigCapabilities(parsed);
}
