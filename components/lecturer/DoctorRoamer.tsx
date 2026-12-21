"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { configureStudioRenderer, createStudioEnvironment } from "@/lib/board/scene3d/studio-lighting";
import {
  idlePose,
  isSegmentDone,
  moodEnergy,
  nearestPerch,
  planEdgeTour,
  planLeap,
  pointAnchor,
  sampleSegment,
  selectorAnchor,
  type RoamAnchor,
  type RoamPose,
  type RoamSegment,
} from "@/lib/lecturer/doctor-roamer";
import type { LiveVoiceStatus } from "@/hooks/useLiveVoice";
import type { DoctorGestureKind, DoctorMood, LecturerStageMode } from "@/types/lecturer";

const MODEL_URL = "/models/dr-ascleon.glb";
const MODEL_HEIGHT = 0.98;
const MODEL_FEET_OFFSET = 0.49;
const NODE_SELECTOR = ".react-flow__node";
const PERCH_U = 0.84;

interface DoctorRoamerProps {
  mode: LecturerStageMode;
  mood: DoctorMood;
  status: LiveVoiceStatus;
  isPaused: boolean;
  targetNodeId: string | null;
  gesture?: DoctorGestureKind;
  pointerFraction?: number;
  hasThoughtBubble?: boolean;
  getAudioLevels: () => { inputRms: number; outputRms: number; mouthOpen?: number };
}

interface RigBones {
  head?: THREE.Object3D;
  neck?: THREE.Object3D;
  spine?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  rightForeArm?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  leftForeArm?: THREE.Object3D;
  leftHand?: THREE.Object3D;
}

interface MorphBinding {
  mesh: THREE.Mesh;
  index: number;
  name: string;
}

function normalizeBoneName(raw: string): string {
  return raw.toLowerCase().replace(/^mixamorig:?/, "").replace(/[^a-z0-9]/g, "");
}

function createTeacherPointerStick(): {
  group: THREE.Group;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
} {
  const group = new THREE.Group();
  group.name = "ascleon-teacher-stick";

  const shaftGeo = new THREE.CylinderGeometry(0.008, 0.015, 0.62, 12);
  shaftGeo.translate(0, 0.31, 0);
  const shaftMat = new THREE.MeshStandardMaterial({
    color: 0x5c3a21,
    roughness: 0.45,
    metalness: 0.08,
  });
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);

  const gripGeo = new THREE.CylinderGeometry(0.0165, 0.0165, 0.12, 12);
  gripGeo.translate(0, 0.06, 0);
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.72,
    metalness: 0.1,
  });
  const grip = new THREE.Mesh(gripGeo, gripMat);

  const tipGeo = new THREE.ConeGeometry(0.014, 0.055, 12);
  tipGeo.translate(0, 0.645, 0);
  const tipMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xf97316,
    emissiveIntensity: 0.35,
    roughness: 0.28,
    metalness: 0.65,
  });
  const tip = new THREE.Mesh(tipGeo, tipMat);

  group.add(shaft, grip, tip);
  group.visible = false;
  return {
    group,
    geometries: [shaftGeo, gripGeo, tipGeo],
    materials: [shaftMat, gripMat, tipMat],
  };
}

interface RoamState {
  x: number;
  y: number;
  vx: number;
  size: number;
  pose: RoamPose;
  queue: RoamSegment[];
  rest: RoamAnchor;
  restNodeSelector: string | null;
  restU: number;
  wantKey: string;
  catchSelector: string | null;
  held: boolean;
  grabDX: number;
  grabDY: number;
  landedAt: number;
}

function createShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, "rgba(0,0,0,0.55)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function DoctorRoamer({
  mode,
  mood,
  status,
  isPaused,
  targetNodeId,
  gesture = "podium_talk",
  pointerFraction = 0,
  hasThoughtBubble = false,
  getAudioLevels,
}: DoctorRoamerProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const hitRef = useRef<HTMLDivElement | null>(null);
  const beamSvgRef = useRef<SVGSVGElement | null>(null);
  const beamLineRef = useRef<SVGLineElement | null>(null);
  const beamOriginRef = useRef<SVGCircleElement | null>(null);
  const beamDotRef = useRef<SVGCircleElement | null>(null);
  const liveRef = useRef({
    mode,
    mood,
    status,
    isPaused,
    targetNodeId,
    gesture,
    pointerFraction,
    hasThoughtBubble,
    getAudioLevels,
  });

  useEffect(() => {
    liveRef.current = {
      mode,
      mood,
      status,
      isPaused,
      targetNodeId,
      gesture,
      pointerFraction,
      hasThoughtBubble,
      getAudioLevels,
    };
  }, [
    mode,
    mood,
    status,
    isPaused,
    targetNodeId,
    gesture,
    pointerFraction,
    hasThoughtBubble,
    getAudioLevels,
  ]);

  useEffect(() => {
    const overlay = overlayRef.current;
    const hit = hitRef.current;
    const host = overlay?.parentElement;
    if (!overlay || !hit || !host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      return;
    }
    configureStudioRenderer(renderer);
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;";
    overlay.appendChild(renderer.domElement);

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const scene = new THREE.Scene();
    const envTex = createStudioEnvironment(renderer);
    scene.environment = envTex;
    scene.add(new THREE.HemisphereLight(0xfffbeb, 0x334155, 1.1));
    const key = new THREE.DirectionalLight(0xfff7ed, 1.9);
    key.position.set(-1.2, 2.2, 3);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xe0f2fe, 0.9);
    rim.position.set(2, 1.2, -2);
    scene.add(rim);

    const camera = new THREE.OrthographicCamera(0, 1, 1, 0, -4000, 4000);
    const pivot = new THREE.Group();
    pivot.rotation.order = "ZYX";
    pivot.visible = false;
    scene.add(pivot);

    const shadowTex = createShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    scene.add(shadow);

    let width = 1;
    let height = 1;
    let model: THREE.Object3D | null = null;
    let disposed = false;
    const modelGeometries = new Set<THREE.BufferGeometry>();
    const modelMaterials = new Set<THREE.Material>();
    const modelTextures = new Set<THREE.Texture>();
    const rigBones: RigBones = {};
    const restRotations = new Map<THREE.Object3D, THREE.Euler>();
    const mouthMorphs: MorphBinding[] = [];
    const smileMorphs: MorphBinding[] = [];
    const funnelMorphs: MorphBinding[] = [];
    let hasRigBones = false;
    let smoothMouthOpen = 0;

    const pointerStick = createTeacherPointerStick();
    pointerStick.geometries.forEach((g) => modelGeometries.add(g));
    pointerStick.materials.forEach((m) => modelMaterials.add(m));
    const stickFallbackMount = new THREE.Group();
    stickFallbackMount.position.set(0.24, 0.56, 0.14);
    stickFallbackMount.add(pointerStick.group);
    pivot.add(stickFallbackMount);

    new GLTFLoader().load(
      MODEL_URL,
      (gltf) => {
        const loaded = gltf.scene;
        const geoms = new Set<THREE.BufferGeometry>();
        const mats = new Set<THREE.Material>();
        const texs = new Set<THREE.Texture>();
        loaded.traverse((obj) => {
          const bName = normalizeBoneName(obj.name || "");
          if ((obj as THREE.Bone).isBone || (bName && obj.type === "Object3D")) {
            if (bName === "head" && !rigBones.head) rigBones.head = obj;
            else if (bName === "neck" && !rigBones.neck) rigBones.neck = obj;
            else if ((bName === "spine" || bName === "spine1" || bName === "spine2") && !rigBones.spine)
              rigBones.spine = obj;
            else if (bName === "rightarm" && !rigBones.rightArm) rigBones.rightArm = obj;
            else if (bName === "rightforearm" && !rigBones.rightForeArm) rigBones.rightForeArm = obj;
            else if (bName === "righthand" && !rigBones.rightHand) rigBones.rightHand = obj;
            else if (bName === "leftarm" && !rigBones.leftArm) rigBones.leftArm = obj;
            else if (bName === "leftforearm" && !rigBones.leftForeArm) rigBones.leftForeArm = obj;
            else if (bName === "lefthand" && !rigBones.leftHand) rigBones.leftHand = obj;
          }

          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          geoms.add(mesh.geometry);
          const meshMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of meshMats) {
            mats.add(m);
            for (const v of Object.values(m)) {
              if (v && (v as THREE.Texture).isTexture) texs.add(v as THREE.Texture);
            }
          }

          if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
            for (const [rawName, index] of Object.entries(mesh.morphTargetDictionary)) {
              const lower = rawName.toLowerCase();
              if (
                lower === "jawopen" ||
                lower === "mouthopen" ||
                lower === "viseme_aa" ||
                lower === "viseme_oh"
              ) {
                mouthMorphs.push({ mesh, index, name: rawName });
              } else if (lower.includes("mouthsmile") || lower === "smile") {
                smileMorphs.push({ mesh, index, name: rawName });
              } else if (lower.includes("mouthfunnel") || lower === "viseme_ou") {
                funnelMorphs.push({ mesh, index, name: rawName });
              }
            }
          }
        });
        if (disposed) {
          geoms.forEach((g) => g.dispose());
          mats.forEach((m) => m.dispose());
          texs.forEach((t) => t.dispose());
          return;
        }
        Object.values(rigBones).forEach((bone) => {
          if (bone) restRotations.set(bone, bone.rotation.clone());
        });
        hasRigBones = Boolean(
          rigBones.head || rigBones.rightArm || rigBones.leftArm || rigBones.spine
        );

        geoms.forEach((g) => modelGeometries.add(g));
        mats.forEach((m) => modelMaterials.add(m));
        texs.forEach((t) => modelTextures.add(t));
        model = loaded;
        const box = new THREE.Box3().setFromObject(model);
        const sizeY = box.max.y - box.min.y || MODEL_HEIGHT;
        const k = MODEL_HEIGHT / sizeY;
        model.scale.setScalar(k);
        model.position.set(0, MODEL_FEET_OFFSET - (box.max.y + box.min.y) * 0.5 * k, 0);
        pivot.add(model);

        const stickHand = rigBones.leftHand || rigBones.rightHand;
        if (stickHand) {
          stickHand.add(pointerStick.group);
          pointerStick.group.position.set(0, 0.02, 0);
          pointerStick.group.scale.setScalar(1 / Math.max(0.05, k));
        }
        pivot.visible = true;
      },
      undefined,
      (err) => {
        console.error("[DoctorRoamer] Failed to load Dr. Ascleon model:", err);
      }
    );

    const hostRect = () => host.getBoundingClientRect();
    const frameRects = new Map<string, { left: number; top: number; width: number; height: number } | null>();

    const rectOf = (selector: string) => {
      if (frameRects.has(selector)) return frameRects.get(selector) ?? null;
      const el = host.querySelector(selector);
      let rect: { left: number; top: number; width: number; height: number } | null = null;
      if (el) {
        const r = el.getBoundingClientRect();
        const h = hostRect();
        rect = { left: r.left - h.left, top: r.top - h.top, width: r.width, height: r.height };
      }
      frameRects.set(selector, rect);
      return rect;
    };

    const resolve = (a: RoamAnchor) => {
      if (a.kind === "point") return { x: a.x, y: a.y };
      const r = rectOf(a.selector);
      if (!r) return null;
      return { x: r.left + r.width * a.u, y: r.top + r.height * a.v };
    };

    const stagePoint = () => {
      const hasBubble = liveRef.current.hasThoughtBubble;
      const xFactor = hasBubble && width >= 640 ? 0.34 : 0.5;
      return { x: width * xFactor, y: height * 0.84 };
    };

    const s: RoamState = {
      x: 80,
      y: 200,
      vx: 0,
      size: 150,
      pose: { x: 80, y: 200, roll: 0, yaw: 0, squash: 1, lift: 0, moving: false },
      queue: [],
      rest: pointAnchor(80, 200),
      restNodeSelector: null,
      restU: PERCH_U,
      wantKey: "",
      catchSelector: null,
      held: false,
      grabDX: 0,
      grabDY: 0,
      landedAt: -10,
    };

    const sizeForMode = () =>
      liveRef.current.mode === "doctor_focus"
        ? Math.max(200, Math.min(height * 0.62, width * (liveRef.current.hasThoughtBubble ? 0.52 : 0.85), 480))
        : width < 640
          ? 118
          : 150;

    const sendTo = (dest: RoamAnchor, now: number, snap = false) => {
      const target = resolve(dest);
      if (!target) return false;
      const distance = Math.hypot(target.x - s.x, target.y - s.y);
      if (reduceMotion || snap) {
        s.queue = [];
        s.x = target.x;
        s.y = target.y;
      } else {
        s.queue = [planLeap(pointAnchor(s.x, s.y), dest, now, distance)];
      }
      s.rest = dest;
      return true;
    };

    const pulseCard = (selector: string) => {
      const inner = host.querySelector(selector)?.firstElementChild as HTMLElement | null;
      inner?.animate(
        [
          { transform: "scale(1) rotate(0deg)" },
          { transform: "scale(0.972) rotate(-0.4deg)", offset: 0.3 },
          { transform: "scale(1.008) rotate(0.2deg)", offset: 0.65 },
          { transform: "scale(1) rotate(0deg)" },
        ],
        { duration: 380, easing: "ease-out" }
      );
    };

    const currentWantKey = () => {
      const live = liveRef.current;
      return live.mode === "doctor_focus" ? "stage" : live.targetNodeId ? `node:${live.targetNodeId}` : "free";
    };

    const planTarget = (now: number) => {
      const live = liveRef.current;
      const wantKey = currentWantKey();
      if (wantKey === s.wantKey) return;
      const isInitialPlacement = s.wantKey === "";
      if (wantKey === "stage") {
        const p = stagePoint();
        sendTo(pointAnchor(p.x, p.y), now, isInitialPlacement);
        s.restNodeSelector = null;
        s.wantKey = wantKey;
      } else if (wantKey.startsWith("node:")) {
        const selector = `${NODE_SELECTOR}[data-id="${live.targetNodeId!.replace(/"/g, '\\"')}"]`;
        if (!rectOf(selector)) return;
        s.restU = PERCH_U;
        if (sendTo(selectorAnchor(selector, s.restU, 0), now, isInitialPlacement)) {
          s.restNodeSelector = selector;
          s.catchSelector = isInitialPlacement ? null : selector;
          s.wantKey = wantKey;
        }
      } else {
        s.wantKey = wantKey;
      }
    };

    const clampToView = (p: { x: number; y: number }) => {
      const halfW = Math.min(s.size * 0.46, width * 0.48);
      return {
        x: Math.max(halfW, Math.min(width - halfW, p.x)),
        y: Math.max(s.size * 0.95, Math.min(height + 6, p.y)),
      };
    };

    const onPointerDown = (e: PointerEvent) => {
      s.held = true;
      s.queue = [];
      const h = hostRect();
      s.grabDX = s.x - (e.clientX - h.left);
      s.grabDY = s.y - (e.clientY - h.top);
      hit.setPointerCapture(e.pointerId);
      hit.style.cursor = "grabbing";
      e.preventDefault();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!s.held) return;
      const h = hostRect();
      const nx = e.clientX - h.left + s.grabDX;
      const ny = e.clientY - h.top + s.grabDY;
      s.vx = nx - s.x;
      s.x = nx;
      s.y = ny;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!s.held) return;
      s.held = false;
      hit.style.cursor = "grab";
      if (hit.hasPointerCapture(e.pointerId)) hit.releasePointerCapture(e.pointerId);
      const now = performance.now() / 1000;
      frameRects.clear();
      const rects: { selector: string; rect: { left: number; top: number; width: number; height: number } }[] = [];
      host.querySelectorAll(NODE_SELECTOR).forEach((el) => {
        const id = el.getAttribute("data-id");
        if (!id) return;
        const selector = `${NODE_SELECTOR}[data-id="${id.replace(/"/g, '\\"')}"]`;
        const rect = rectOf(selector);
        if (rect) rects.push({ selector, rect });
      });
      const perch = nearestPerch({ x: s.x, y: s.y }, rects, 240);
      s.vx = 0;
      if (liveRef.current.mode === "doctor_focus") {
        const p = stagePoint();
        s.restNodeSelector = null;
        sendTo(pointAnchor(p.x, p.y), now);
      } else if (perch) {
        s.restU = perch.u;
        s.restNodeSelector = perch.selector;
        sendTo(selectorAnchor(perch.selector, perch.u, 0), now);
        s.catchSelector = null;
      } else {
        s.restNodeSelector = null;
        s.rest = pointAnchor(s.x, s.y);
      }
      s.wantKey = currentWantKey();
    };
    hit.addEventListener("pointerdown", onPointerDown);
    hit.addEventListener("pointermove", onPointerMove);
    hit.addEventListener("pointerup", onPointerUp);
    hit.addEventListener("pointercancel", onPointerUp);

    const resize = () => {
      const r = hostRect();
      width = Math.max(1, r.width);
      height = Math.max(1, r.height);
      renderer.setSize(width, height, false);
      camera.left = 0;
      camera.right = width;
      camera.top = height;
      camera.bottom = 0;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    const startMs = performance.now();
    let rafId = 0;
    let prevFaceYaw = 0;

    const animate = (nowMs: number) => {
      rafId = window.requestAnimationFrame(animate);
      if (document.hidden || width < 16 || height < 16) return;
      const now = nowMs / 1000;
      const timeSec = (nowMs - startMs) / 1000;
      frameRects.clear();
      const live = liveRef.current;

      s.size += (sizeForMode() - s.size) * 0.12;

      if (!s.held) {
        planTarget(now);
        if (
          !reduceMotion &&
          live.gesture === "climb_exhibit" &&
          live.mode !== "doctor_focus" &&
          s.queue.length === 0 &&
          s.restNodeSelector &&
          s.catchSelector === null &&
          s.wantKey &&
          s.wantKey !== (s as RoamState & { lastClimbKey?: string }).lastClimbKey
        ) {
          (s as RoamState & { lastClimbKey?: string }).lastClimbKey = s.wantKey;
          s.queue = planEdgeTour(s.restNodeSelector, 1, now, s.restU);
        }
      }

      let pose: RoamPose | null = null;
      if (s.held) {
        const swing = Math.max(-0.5, Math.min(0.5, s.vx * 0.012));
        s.vx *= 0.85;
        pose = { x: s.x, y: s.y, roll: -swing, yaw: 0, squash: 1.05, lift: 80, moving: true };
      } else if (s.queue.length > 0) {
        const seg = s.queue[0];
        if (now >= seg.startAt) {
          pose = sampleSegment(seg, now, resolve);
          if (isSegmentDone(seg, now)) {
            s.queue.shift();
            s.landedAt = now;
            if (seg.move === "leap" && s.catchSelector) {
              pulseCard(s.catchSelector);
              s.catchSelector = null;
            }
          }
        }
      }

      const liveLevels = live.status === "speaking" && !live.isPaused
        ? live.getAudioLevels()
        : { inputRms: 0, outputRms: 0, mouthOpen: 0 };
      const targetMouth = Math.max(
        0,
        Math.min(1, liveLevels.mouthOpen ?? liveLevels.outputRms * 1.4)
      );
      smoothMouthOpen += (targetMouth - smoothMouthOpen) * 0.32;

      if (!pose) {
        const base = s.rest.kind === "point" && s.wantKey === "stage" ? { ...stagePoint() } : resolve(s.rest);
        const bx = base ? base.x : s.x;
        const by = base ? base.y : s.y;
        const speaking = live.status === "speaking" && !live.isPaused;
        const outputLevel = speaking ? liveLevels.outputRms : 0;
        const talk = idlePose({
          timeSec,
          speaking,
          level: outputLevel,
          energy: moodEnergy(live.mood),
          paused: live.isPaused,
        });
        const sinceLand = now - s.landedAt;
        const settle = sinceLand < 0.5 ? Math.exp(-sinceLand * 9) * Math.cos(sinceLand * 22) * 0.09 : 0;
        const moodRoll =
          live.isPaused
            ? 0
            : live.mood === "drawing"
              ? -0.05
              : live.mood === "questioning"
                ? 0.04
                : 0;
        const faceYaw =
          live.mode === "doctor_focus"
            ? 0
            : live.mood === "questioning"
              ? 0
              : live.mood === "drawing"
                ? -0.22
                : -0.32;
        prevFaceYaw += (faceYaw - prevFaceYaw) * 0.08;
        pose = {
          x: bx,
          y: by - talk.lift,
          roll: (speaking ? talk.roll : Math.sin(timeSec * 0.9) * 0.012) + moodRoll,
          yaw: (speaking ? talk.yaw : Math.sin(timeSec * 0.55) * 0.06) + prevFaceYaw,
          squash: talk.squash - settle,
          lift: talk.lift,
          moving: false,
        };
      }

      if (!s.held) {
        const c = clampToView({ x: pose.x, y: pose.y });
        pose = { ...pose, x: c.x, y: c.y };
        s.x = pose.x;
        s.y = pose.y + (s.queue.length === 0 ? pose.lift : 0);
      }
      s.pose = pose;

      const px = pose.x;
      const py = height - pose.y;
      const scale = s.size / MODEL_HEIGHT;
      const sq = Math.max(0.6, pose.squash);
      pivot.position.set(px, py, 0);
      pivot.rotation.set(0, pose.yaw, pose.roll);
      pivot.scale.set(scale / Math.sqrt(sq), scale * sq, scale);

      const groundY = height - (pose.y + pose.lift);
      shadow.position.set(px, groundY + s.size * 0.01, -1);
      shadow.scale.set(s.size * 0.5, s.size * 0.12, 1);
      shadowMat.opacity = s.held ? 0 : Math.max(0, 0.9 - pose.lift / 220);

      hit.style.width = `${s.size * 0.55}px`;
      hit.style.height = `${s.size}px`;
      hit.style.transform = `translate(${px - s.size * 0.275}px, ${pose.y - s.size}px)`;

      // Offline-rigged contract: drive ARKit/Oculus visemes + Mixamo upper-body bones when present
      for (const b of mouthMorphs) {
        if (b.mesh.morphTargetInfluences) {
          b.mesh.morphTargetInfluences[b.index] = smoothMouthOpen;
        }
      }
      for (const b of funnelMorphs) {
        if (b.mesh.morphTargetInfluences) {
          b.mesh.morphTargetInfluences[b.index] = smoothMouthOpen * 0.25 * (0.5 + 0.5 * Math.sin(timeSec * 9));
        }
      }
      for (const b of smileMorphs) {
        if (b.mesh.morphTargetInfluences) {
          const warmSmile = live.gesture === "celebrate" || live.gesture === "podium_talk" ? 0.32 : 0.14;
          b.mesh.morphTargetInfluences[b.index] = warmSmile;
        }
      }

      if (hasRigBones) {
        const speakWave = live.status === "speaking" && !live.isPaused
          ? Math.sin(timeSec * 5.2) * (0.12 + smoothMouthOpen * 0.22)
          : 0;
        const breathe = Math.sin(timeSec * 1.9) * 0.03;

        const applyOffset = (bone: THREE.Object3D | undefined, dx: number, dy: number, dz: number) => {
          if (!bone) return;
          const rest = restRotations.get(bone);
          if (!rest) return;
          bone.rotation.x += (rest.x + dx - bone.rotation.x) * 0.16;
          bone.rotation.y += (rest.y + dy - bone.rotation.y) * 0.16;
          bone.rotation.z += (rest.z + dz - bone.rotation.z) * 0.16;
        };

        applyOffset(rigBones.spine, breathe, 0, speakWave * 0.08);
        applyOffset(
          rigBones.head,
          live.gesture === "thinking_bubble" ? -0.14 : speakWave * 0.18,
          live.mode === "doctor_focus" ? Math.sin(timeSec * 0.8) * 0.06 : -0.18,
          live.gesture === "ask_student" ? 0.09 : 0
        );

        if (live.gesture === "point_board" || live.gesture === "perch_card" || live.gesture === "climb_exhibit") {
          applyOffset(rigBones.leftArm, -0.42 + speakWave * 0.1, -0.18, 0.18);
          applyOffset(rigBones.leftForeArm, -0.25 + Math.sin(timeSec * 3.1) * 0.1, 0, 0);
          applyOffset(rigBones.rightArm, -0.05, 0, -0.04);
        } else if (live.gesture === "thinking_bubble") {
          applyOffset(rigBones.leftArm, -0.55, -0.25, 0.2);
          applyOffset(rigBones.leftForeArm, -0.45, 0, 0);
          applyOffset(rigBones.rightArm, -0.04, 0, -0.04);
        } else if (live.gesture === "ask_student") {
          applyOffset(rigBones.leftArm, -0.32 + speakWave * 0.18, -0.16, 0.18);
          applyOffset(rigBones.rightArm, -0.12 - speakWave * 0.12, 0.08, -0.08);
        } else {
          applyOffset(rigBones.leftArm, -0.18 + speakWave * 0.24, -0.08, 0.1);
          applyOffset(rigBones.leftForeArm, -0.22 + speakWave * 0.16, 0, 0);
          applyOffset(rigBones.rightArm, -0.06 - speakWave * 0.1, 0.05, -0.05);
          applyOffset(rigBones.rightForeArm, -0.08 - speakWave * 0.08, 0, 0);
        }
      }

      const showStick =
        !live.isPaused &&
        live.mode !== "doctor_focus" &&
        (live.gesture === "point_board" ||
          live.gesture === "perch_card" ||
          live.gesture === "climb_exhibit");
      pointerStick.group.visible = showStick;

      const beamSvg = beamSvgRef.current;
      const beamLine = beamLineRef.current;
      const beamOrigin = beamOriginRef.current;
      const beamDot = beamDotRef.current;
      if (beamSvg && beamLine && beamOrigin && beamDot) {
        const showPointer =
          showStick &&
          live.status === "speaking" &&
          Boolean(live.targetNodeId);

        const targetSelector = live.targetNodeId
          ? `${NODE_SELECTOR}[data-id="${live.targetNodeId.replace(/"/g, '\\"')}"]`
          : "";
        const targetRect = showPointer && targetSelector ? rectOf(targetSelector) : null;

        if (showPointer && targetRect) {
          const frac = Math.max(0, Math.min(1, live.pointerFraction));
          const sweepU = 0.22 + 0.56 * Math.sin(frac * Math.PI);
          const sweepV = 0.26 + 0.48 * frac;
          const originX = px + s.size * 0.16;
          const originY = pose.y - s.size * 0.56;
          const tx = targetRect.left + targetRect.width * sweepU;
          const ty = targetRect.top + targetRect.height * sweepV;

          if (showStick && !rigBones.leftHand && !rigBones.rightHand) {
            const dx = tx - originX;
            const dy = originY - ty;
            const angle = Math.atan2(dx, Math.max(20, dy));
            stickFallbackMount.rotation.z = Math.max(-1.35, Math.min(1.35, -angle));
          }

          beamLine.setAttribute("x1", originX.toFixed(1));
          beamLine.setAttribute("y1", originY.toFixed(1));
          beamLine.setAttribute("x2", tx.toFixed(1));
          beamLine.setAttribute("y2", ty.toFixed(1));
          beamOrigin.setAttribute("cx", originX.toFixed(1));
          beamOrigin.setAttribute("cy", originY.toFixed(1));
          beamDot.setAttribute("cx", tx.toFixed(1));
          beamDot.setAttribute("cy", ty.toFixed(1));
          beamSvg.style.opacity = "1";
        } else {
          beamSvg.style.opacity = "0";
        }
      }

      renderer.render(scene, camera);
    };
    rafId = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      hit.removeEventListener("pointerdown", onPointerDown);
      hit.removeEventListener("pointermove", onPointerMove);
      hit.removeEventListener("pointerup", onPointerUp);
      hit.removeEventListener("pointercancel", onPointerUp);
      modelGeometries.forEach((g) => g.dispose());
      modelMaterials.forEach((m) => m.dispose());
      modelTextures.forEach((t) => t.dispose());
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === overlay) overlay.removeChild(renderer.domElement);
    };
  }, []);

  return (
    <div ref={overlayRef} className="pointer-events-none absolute inset-0 z-[25] overflow-hidden" aria-hidden>
      <svg
        ref={beamSvgRef}
        className="pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-200"
        style={{ opacity: 0 }}
      >
        <line
          ref={beamLineRef}
          stroke="#F97316"
          strokeWidth="2.2"
          strokeDasharray="6 4"
          strokeOpacity="0.72"
        />
        <circle ref={beamOriginRef} r="4" fill="#F97316" fillOpacity="0.85" />
        <circle
          ref={beamDotRef}
          r="6"
          fill="#F97316"
          fillOpacity="0.9"
          stroke="#FFFFFF"
          strokeWidth="2"
        />
      </svg>
      <div
        ref={hitRef}
        className="pointer-events-auto absolute left-0 top-0 touch-none"
        style={{ cursor: "grab", width: 0, height: 0 }}
      />
    </div>
  );
}
