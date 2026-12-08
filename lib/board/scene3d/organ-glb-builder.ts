"use client";

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { LabLabelPoint, LessonTone } from "@/types/lesson-board";
import { disposeObject3D } from "./studio-lighting";

export interface OrganPartEntry {
  id: string;
  name: string;
  mesh: THREE.Mesh;
  basePos: THREE.Vector3;
  explodeDir: THREE.Vector3;
  center: THREE.Vector3;
  baseColor: THREE.Color;
}

export interface LoadedOrganController {
  root: THREE.Group;
  parts: OrganPartEntry[];
  pickables: THREE.Object3D[];
  anchors: Array<{
    id: string;
    label: string;
    tone: LessonTone;
    worldPos: THREE.Vector3;
  }>;
  setExplode: (amount: number) => void;
  setXrayOpacity: (opacity: number, isolatedId: string | null) => void;
  setClipPlane: (axis: "none" | "x" | "y" | "z", offsetNorm: number) => void;
  setHighlightedPart: (partId: string | null) => void;
  getPartWorldCenter: (partId: string) => THREE.Vector3 | null;
  dispose: () => void;
}

const ANATOMICAL_PALETTE: Array<{ re: RegExp; hex: number; clearcoat: number; roughness: number }> = [
  { re: /(aort|arter|coronary|carotid)/i, hex: 0xdc2626, clearcoat: 0.35, roughness: 0.34 },
  { re: /(vein|vena_cava|jugular|portal|sinus)/i, hex: 0x2563eb, clearcoat: 0.3, roughness: 0.36 },
  { re: /(left_ventricle|right_ventricle|ventricle|myocard)/i, hex: 0xb91c1c, clearcoat: 0.28, roughness: 0.38 },
  { re: /(atrium|auricle|appendage)/i, hex: 0xe11d48, clearcoat: 0.28, roughness: 0.4 },
  { re: /(valve|septum|chordae|papillary)/i, hex: 0xfde68a, clearcoat: 0.22, roughness: 0.44 },
  { re: /(femur|tibia|fibula|pelvis|ilium|ischium|pubi|sternum|manubrium|bone|patella|vertebra)/i, hex: 0xf1e6d2, clearcoat: 0.14, roughness: 0.62 },
  { re: /(meniscus|cartilage|ligament|cruciate|acl|pcl|tendon|enthesis)/i, hex: 0x7dd3fc, clearcoat: 0.25, roughness: 0.4 },
  { re: /(kidney|cortex|renal_cortex)/i, hex: 0x991b1b, clearcoat: 0.32, roughness: 0.36 },
  { re: /(medulla|pyramid|papilla)/i, hex: 0xe11d48, clearcoat: 0.3, roughness: 0.38 },
  { re: /(hilum|renal_pelvis|ureter|bladder)/i, hex: 0xf59e0b, clearcoat: 0.24, roughness: 0.42 },
  { re: /(liver|hepatic)/i, hex: 0x7f1d1d, clearcoat: 0.36, roughness: 0.32 },
  { re: /(gallbladder|bile)/i, hex: 0x15803d, clearcoat: 0.32, roughness: 0.35 },
  { re: /(lung|lobe|pleura)/i, hex: 0xf472b6, clearcoat: 0.2, roughness: 0.5 },
  { re: /(trachea|bronch|larynx|glottis)/i, hex: 0x93c5fd, clearcoat: 0.2, roughness: 0.48 },
  { re: /(cerebell|hippocamp|amygdala|thalam|basal)/i, hex: 0xf59e0b, clearcoat: 0.24, roughness: 0.44 },
  { re: /(brain|cerebr|cortex|gyrus|hemisphere)/i, hex: 0xfba4b5, clearcoat: 0.26, roughness: 0.46 },
  { re: /(spinal|nerve|optic_chiasm|brainstem)/i, hex: 0xfef08a, clearcoat: 0.22, roughness: 0.42 },
  { re: /(pancreas)/i, hex: 0xfbbf24, clearcoat: 0.22, roughness: 0.46 },
  { re: /(spleen)/i, hex: 0x881337, clearcoat: 0.34, roughness: 0.35 },
  { re: /(colon|intestine|duodenum|ileum|jejunum)/i, hex: 0xfda4af, clearcoat: 0.25, roughness: 0.44 },
  { re: /(lymph|thymus|tonsil)/i, hex: 0x34d399, clearcoat: 0.22, roughness: 0.44 },
  { re: /(cornea|lens|iris)/i, hex: 0x38bdf8, clearcoat: 0.65, roughness: 0.16 },
  { re: /(retina|sclera)/i, hex: 0xfde047, clearcoat: 0.25, roughness: 0.4 },
];

export function cleanAnatomicalName(rawName: string, fallback: string): string {
  const stripped = (rawName || fallback)
    .replace(/^(VH_[MF]_|Allen_|SBU_[MF]_|Yao_)/i, "")
    .replace(/([a-z])_L$/i, "$1 (L)")
    .replace(/([a-z])_R$/i, "$1 (R)")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped) return fallback;
  return stripped.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function resolveAnatomicalStyle(
  name: string,
  index: number,
  packId: string
): { color: THREE.Color; clearcoat: number; roughness: number } {
  const combined = `${name} ${packId}`;
  for (const entry of ANATOMICAL_PALETTE) {
    if (entry.re.test(name)) {
      const col = new THREE.Color(entry.hex);
      col.offsetHSL(((index % 5) - 2) * 0.012, 0, ((index % 3) - 1) * 0.03);
      return { color: col, clearcoat: entry.clearcoat, roughness: entry.roughness };
    }
  }
  for (const entry of ANATOMICAL_PALETTE) {
    if (entry.re.test(combined)) {
      const col = new THREE.Color(entry.hex);
      col.offsetHSL(((index % 7) - 3) * 0.018, ((index % 3) - 1) * 0.04, ((index % 4) - 1.5) * 0.04);
      return { color: col, clearcoat: entry.clearcoat, roughness: entry.roughness };
    }
  }
  const fallback = new THREE.Color().setHSL((index * 0.13) % 1, 0.55, 0.56);
  return { color: fallback, clearcoat: 0.22, roughness: 0.45 };
}

const GLB_CACHE_NAME = "ascleon-3d-glb-v1";
const MAX_MEMORY_GLB_ENTRIES = 8;
const memoryGlbCache = new Map<string, ArrayBuffer>();

function getMemoryCachedGlb(url: string): ArrayBuffer | null {
  const hit = memoryGlbCache.get(url);
  if (!hit) return null;
  memoryGlbCache.delete(url);
  memoryGlbCache.set(url, hit);
  return hit.slice(0);
}

function setMemoryCachedGlb(url: string, buffer: ArrayBuffer) {
  if (memoryGlbCache.has(url)) {
    memoryGlbCache.delete(url);
  } else if (memoryGlbCache.size >= MAX_MEMORY_GLB_ENTRIES) {
    const oldestKey = memoryGlbCache.keys().next().value;
    if (oldestKey) memoryGlbCache.delete(oldestKey);
  }
  memoryGlbCache.set(url, buffer.slice(0));
}

async function readBrowserGlbCache(url: string): Promise<ArrayBuffer | null> {
  if (typeof window === "undefined" || !("caches" in window)) return null;
  try {
    const cache = await window.caches.open(GLB_CACHE_NAME);
    const match = await cache.match(url);
    if (!match) return null;
    const buf = await match.arrayBuffer();
    return buf.byteLength > 0 ? buf : null;
  } catch {
    return null;
  }
}

async function writeBrowserGlbCache(url: string, buffer: ArrayBuffer): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) return;
  try {
    const cache = await window.caches.open(GLB_CACHE_NAME);
    await cache.put(
      url,
      new Response(buffer.slice(0), {
        headers: { "Content-Type": "model/gltf-binary" },
      })
    );
  } catch {
    // Ignore quota or private-mode Cache API errors
  }
}

async function fetchGlbArrayBuffer(
  url: string,
  onProgress?: (pct: number) => void
): Promise<ArrayBuffer> {
  const memHit = getMemoryCachedGlb(url);
  if (memHit) {
    onProgress?.(100);
    return memHit;
  }

  const diskHit = await readBrowserGlbCache(url);
  if (diskHit) {
    setMemoryCachedGlb(url, diskHit);
    onProgress?.(100);
    return diskHit;
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch 3D organ (${res.status})`);
  }

  const total = Number(res.headers.get("content-length") || 0);
  if (!res.body) {
    const buf = await res.arrayBuffer();
    setMemoryCachedGlb(url, buf);
    await writeBrowserGlbCache(url, buf);
    onProgress?.(100);
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      received += value.byteLength;
      if (onProgress && total > 0) {
        onProgress(Math.min(98, Math.round((received / total) * 100)));
      }
    }
  }

  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const buffer = merged.buffer;
  setMemoryCachedGlb(url, buffer);
  await writeBrowserGlbCache(url, buffer);
  onProgress?.(100);
  return buffer;
}

export function loadRealOrganGlb(params: {
  url: string;
  packId: string;
  title: string;
  highlightMeshes?: string[];
  explicitLabels?: LabLabelPoint[];
  language?: "en" | "ar" | "mixed";
  onProgress?: (pct: number) => void;
}): Promise<LoadedOrganController> {
  const {
    url,
    packId,
    title,
    highlightMeshes = [],
    explicitLabels = [],
    language = "en",
    onProgress,
  } = params;

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath("/draco/");
  const loader = new GLTFLoader();
  loader.setDRACOLoader(dracoLoader);
  if (typeof loader.setMeshoptDecoder === "function") {
    loader.setMeshoptDecoder(MeshoptDecoder);
  }

  const highlightTargets = highlightMeshes.map((m) =>
    m.toLowerCase().replace(/[^a-z0-9]/g, "")
  );

  return new Promise((resolve, reject) => {
    fetchGlbArrayBuffer(url, onProgress)
      .then((buffer) => {
        loader.parse(
          buffer,
          "",
          (gltf) => {
            dracoLoader.dispose();
            const root = gltf.scene;
            root.updateMatrixWorld(true);

        const rawBox = new THREE.Box3().setFromObject(root);
        const rawCenter = new THREE.Vector3();
        const rawSize = new THREE.Vector3();
        rawBox.getCenter(rawCenter);
        rawBox.getSize(rawSize);

        const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.001);
        const scale = 1.85 / maxDim;
        root.position.set(
          -rawCenter.x * scale,
          -rawCenter.y * scale + 0.06,
          -rawCenter.z * scale
        );
        root.scale.setScalar(scale);
        root.updateMatrixWorld(true);

        const normalizedBox = new THREE.Box3().setFromObject(root);
        const orgCenter = new THREE.Vector3();
        normalizedBox.getCenter(orgCenter);
        const orgHalf = new THREE.Vector3();
        normalizedBox.getSize(orgHalf).multiplyScalar(0.5);

        const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 10);
        let clipActive = false;

        const parts: OrganPartEntry[] = [];
        const pickables: THREE.Object3D[] = [];
        const defaultHighlightIds = new Set<string>();

        let meshIdx = 0;
        root.traverse((child) => {
          if (!(child as THREE.Mesh).isMesh) return;
          const mesh = child as THREE.Mesh;
          const partId = mesh.name || `part-${meshIdx}`;
          const cleanLabel = cleanAnatomicalName(mesh.name, `${title} Part ${meshIdx + 1}`);
          const normalizedKey = partId.toLowerCase().replace(/[^a-z0-9]/g, "");
          const isInitialHighlight =
            Boolean(normalizedKey) &&
            highlightTargets.some(
              (t) => normalizedKey.includes(t) || t.includes(normalizedKey)
            );
          if (isInitialHighlight) defaultHighlightIds.add(partId);

          const style = resolveAnatomicalStyle(partId, meshIdx, packId);
          const physMat = new THREE.MeshPhysicalMaterial({
            color: style.color.clone(),
            roughness: style.roughness,
            metalness: 0.04,
            clearcoat: style.clearcoat,
            clearcoatRoughness: 0.35,
            clippingPlanes: [clipPlane],
            clipShadows: true,
          });
          mesh.material = physMat;

          // Compute world center of this sub-mesh for explode direction and labels
          mesh.updateWorldMatrix(true, false);
          const partBox = new THREE.Box3().setFromObject(mesh);
          const partCenter = new THREE.Vector3();
          partBox.getCenter(partCenter);

          const dirWorld = new THREE.Vector3().subVectors(partCenter, orgCenter);
          if (dirWorld.lengthSq() < 1e-4) {
            const ang = meshIdx * 2.39996;
            dirWorld.set(Math.cos(ang), (meshIdx % 3 - 1) * 0.45, Math.sin(ang));
          }
          dirWorld.normalize();

          // Convert world explode vector into mesh parent's local coordinate space
          const parentInvRot = new THREE.Quaternion();
          if (mesh.parent) {
            mesh.parent.getWorldQuaternion(parentInvRot).invert();
          }
          const parentScale = new THREE.Vector3(1, 1, 1);
          if (mesh.parent) {
            mesh.parent.getWorldScale(parentScale);
          }
          const localDir = dirWorld
            .clone()
            .applyQuaternion(parentInvRot)
            .divide(
              new THREE.Vector3(
                Math.max(1e-4, parentScale.x),
                Math.max(1e-4, parentScale.y),
                Math.max(1e-4, parentScale.z)
              )
            );

          mesh.userData = {
            id: partId,
            label: cleanLabel,
            highlighted: isInitialHighlight,
          };
          pickables.push(mesh);

          parts.push({
            id: partId,
            name: cleanLabel,
            mesh,
            basePos: mesh.position.clone(),
            explodeDir: localDir,
            center: partCenter,
            baseColor: style.color.clone(),
          });
          meshIdx++;
        });

        // Build top distinct sub-mesh anchors (preferring highlighted + largest parts, max 6 pins)
        const rankedParts = [...parts].sort((a, b) => {
          const aHi = defaultHighlightIds.has(a.id) ? 1 : 0;
          const bHi = defaultHighlightIds.has(b.id) ? 1 : 0;
          if (aHi !== bHi) return bHi - aHi;
          const aVol = new THREE.Box3().setFromObject(a.mesh).getSize(new THREE.Vector3()).length();
          const bVol = new THREE.Box3().setFromObject(b.mesh).getSize(new THREE.Vector3()).length();
          return bVol - aVol;
        });

        const anchors: LoadedOrganController["anchors"] = [];
        const usedNames = new Set<string>();
        for (const part of rankedParts) {
          if (anchors.length >= 6) break;
          if (usedNames.has(part.name)) continue;
          usedNames.add(part.name);
          anchors.push({
            id: part.id,
            label: part.name,
            tone: defaultHighlightIds.has(part.id) ? "normal" : "neutral",
            worldPos: part.center.clone(),
          });
        }

        // Preserve any explicit lesson-node labels if no distinct sub-mesh names or as extra pins
        if (explicitLabels.length > 0 && anchors.length < 2) {
          for (const lm of explicitLabels.slice(0, 4)) {
            if (!anchors.some((a) => a.id === lm.id)) {
              anchors.push({
                id: lm.id,
                label: language === "ar" && lm.labelAr ? lm.labelAr : lm.label,
                tone: lm.tone || "neutral",
                worldPos: new THREE.Vector3(...(lm.pos || [0, 0.35, 0.25])),
              });
            }
          }
        }

        let currentExplode = 0;
        let currentOpacity = 1.0;
        let currentIsolatedId: string | null = null;
        let currentHighlightId: string | null = null;

        const refreshMaterials = () => {
          for (const part of parts) {
            const mat = part.mesh.material as THREE.MeshPhysicalMaterial;
            const isSelected = currentHighlightId === part.id;
            const isDefaultHi = defaultHighlightIds.has(part.id);
            const isOtherIsolated =
              currentIsolatedId !== null && currentIsolatedId !== part.id;

            if (isSelected) {
              mat.emissive.setHex(0xff4c00);
              mat.emissiveIntensity = 0.42;
            } else if (isDefaultHi && !currentHighlightId) {
              mat.emissive.setHex(0xff6b2c);
              mat.emissiveIntensity = 0.16;
            } else {
              mat.emissive.setHex(0x000000);
              mat.emissiveIntensity = 0;
            }

            const targetOpacity = isOtherIsolated
              ? 0.08
              : currentIsolatedId === part.id
              ? 1.0
              : isDefaultHi || isSelected
              ? Math.max(0.85, currentOpacity)
              : currentOpacity;

            mat.transparent = targetOpacity < 0.98;
            mat.opacity = targetOpacity;
            mat.depthWrite = targetOpacity >= 0.98;
            mat.side = clipActive ? THREE.DoubleSide : THREE.FrontSide;
            mat.needsUpdate = true;
          }
        };

        refreshMaterials();

        const controller: LoadedOrganController = {
          root,
          parts,
          pickables,
          anchors,
          setExplode: (amount: number) => {
            currentExplode = Math.max(0, Math.min(1, amount));
            const spreadDist = 0.52 * currentExplode;
            for (const part of parts) {
              part.mesh.position
                .copy(part.basePos)
                .addScaledVector(part.explodeDir, spreadDist);
            }
            root.updateMatrixWorld(true);
            for (const anchor of anchors) {
              const part = parts.find((p) => p.id === anchor.id);
              if (part) {
                new THREE.Box3().setFromObject(part.mesh).getCenter(anchor.worldPos);
              }
            }
          },
          setXrayOpacity: (opacity: number, isolatedId: string | null) => {
            currentOpacity = Math.max(0.08, Math.min(1, opacity));
            currentIsolatedId = isolatedId;
            refreshMaterials();
          },
          setClipPlane: (axis: "none" | "x" | "y" | "z", offsetNorm: number) => {
            if (axis === "none") {
              clipActive = false;
              clipPlane.set(new THREE.Vector3(0, -1, 0), 10);
            } else {
              clipActive = true;
              const t = Math.max(-1, Math.min(1, offsetNorm));
              if (axis === "x") {
                clipPlane.normal.set(-1, 0, 0);
                clipPlane.constant = orgCenter.x + t * Math.max(0.4, orgHalf.x * 1.15);
              } else if (axis === "y") {
                clipPlane.normal.set(0, -1, 0);
                clipPlane.constant = orgCenter.y + t * Math.max(0.4, orgHalf.y * 1.15);
              } else {
                clipPlane.normal.set(0, 0, -1);
                clipPlane.constant = orgCenter.z + t * Math.max(0.4, orgHalf.z * 1.15);
              }
            }
            refreshMaterials();
          },
          setHighlightedPart: (partId: string | null) => {
            currentHighlightId = partId;
            refreshMaterials();
          },
          getPartWorldCenter: (partId: string) => {
            const p = parts.find((x) => x.id === partId);
            if (!p) return null;
            const c = new THREE.Vector3();
            new THREE.Box3().setFromObject(p.mesh).getCenter(c);
            return c;
          },
          dispose: () => {
            dracoLoader.dispose();
            disposeObject3D(root);
          },
        };

            resolve(controller);
          },
          (err) => {
            dracoLoader.dispose();
            reject(err instanceof Error ? err : new Error("Failed to parse GLB organ"));
          }
        );
      })
      .catch((err) => {
        dracoLoader.dispose();
        reject(err instanceof Error ? err : new Error("Failed to load GLB organ"));
      });
  });
}
