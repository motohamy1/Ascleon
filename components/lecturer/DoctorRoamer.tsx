"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { configureStudioRenderer, createStudioEnvironment } from "@/lib/board/scene3d/studio-lighting";
import {
  isSegmentDone,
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
import { computeProfessorMouthDrive, type ProfessorPerformanceState } from "@/lib/lecturer/professor/performance";
import {
  POINTER_STICK_CALIBRATION,
  PROFESSOR_RIG_LEGACY_URL,
  PROFESSOR_RIG_V2_URL,
  clampJointEuler,
} from "@/lib/lecturer/professor/rig";
import {
  POINTER_ACCURACY_MARGIN_PX,
  solveConstrainedPointerReach,
  type ReachStance,
} from "@/lib/lecturer/professor/reach";
import { resolveTeachTargetInHost } from "@/lib/lecturer/professor/targets";
import type { LiveVoiceStatus } from "@/hooks/useLiveVoice";
import type { DoctorGestureKind, DoctorMood, LecturerStageMode } from "@/types/lecturer";

const MODEL_HEIGHT = 0.98;
const MODEL_FEET_OFFSET = 0.49;
const NODE_SELECTOR = ".react-flow__node";
const PERCH_U = 0.84;
const TELEMETRY_INTERVAL_MS = 160;

export interface DoctorPointerTelemetry {
  mode: "physical_pointer" | "anchored_fallback" | "legacy";
  stance: ReachStance | "roam";
  targetId: string | null;
  stickTip: { x: number; y: number };
  targetPoint: { x: number; y: number } | null;
  accuracyErrorPx: number;
  avatarHeightPx: number;
  rigUrl: string;
  reason?: string;
  webglLost: boolean;
}

interface DoctorRoamerProps {
  mode: LecturerStageMode;
  mood: DoctorMood;
  status: LiveVoiceStatus;
  isPaused: boolean;
  isMuted?: boolean;
  targetNodeId: string | null;
  gesture?: DoctorGestureKind;
  pointerFraction?: number;
  hasThoughtBubble?: boolean;
  professorMode?: boolean;
  useRigV2?: boolean;
  activeMarkId?: string | null;
  precisionGesturesAllowed?: boolean;
  performanceState?: ProfessorPerformanceState | null;
  safeAreaInsets?: { top?: number; right?: number; bottom?: number; left?: number };
  onPointerTelemetry?: (telemetry: DoctorPointerTelemetry) => void;
  onFallbackTargetHighlight?: (markId: string | null) => void;
  getAudioLevels: () => {
    inputRms: number;
    outputRms: number;
    mouthOpen?: number;
    f1Low?: number;
    f2Mid?: number;
    sibilantHigh?: number;
  };
}

interface RigBones {
  head?: THREE.Object3D;
  neck?: THREE.Object3D;
  spine?: THREE.Object3D;
  leftShoulder?: THREE.Object3D;
  rightShoulder?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  rightForeArm?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  leftForeArm?: THREE.Object3D;
  leftHand?: THREE.Object3D;
  pointerSocket?: THREE.Object3D;
  bookGripSocket?: THREE.Object3D;
  eyeGazeAnchor?: THREE.Object3D;
  bookHinge?: THREE.Object3D;
  bookPageFlip?: THREE.Object3D;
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
  tipMarker: THREE.Object3D;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
} {
  const group = new THREE.Group();
  group.name = "ascleon-teacher-stick";

  const { gripLength, shaftLength, tipOffsetY, radiusGrip, radiusShaft, tipRadius, tipHeight } =
    POINTER_STICK_CALIBRATION;

  const gripGeo = new THREE.CylinderGeometry(radiusGrip, radiusGrip, gripLength, 12);
  gripGeo.translate(0, gripLength * 0.5, 0);
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.7,
    metalness: 0.12,
  });
  const grip = new THREE.Mesh(gripGeo, gripMat);

  const shaftGeo = new THREE.CylinderGeometry(radiusShaft, radiusGrip * 0.9, shaftLength, 12);
  shaftGeo.translate(0, gripLength + shaftLength * 0.5 - 0.01, 0);
  const shaftMat = new THREE.MeshStandardMaterial({
    color: 0x6b4423,
    roughness: 0.42,
    metalness: 0.1,
  });
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);

  const tipGeo = new THREE.ConeGeometry(tipRadius, tipHeight, 12);
  tipGeo.translate(0, tipOffsetY - tipHeight * 0.5, 0);
  const tipMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xf97316,
    emissiveIntensity: 0.45,
    roughness: 0.25,
    metalness: 0.65,
  });
  const tip = new THREE.Mesh(tipGeo, tipMat);

  const tipMarker = new THREE.Object3D();
  tipMarker.name = "ascleon-stick-tip-marker";
  tipMarker.position.set(0, tipOffsetY, 0);

  group.add(grip, shaft, tip, tipMarker);
  group.visible = true;
  return {
    group,
    tipMarker,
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
  manualHold: boolean;
  lastActiveMarkId: string | null;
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
  isMuted = false,
  targetNodeId,
  gesture = "podium_talk",
  pointerFraction = 0,
  hasThoughtBubble = false,
  professorMode = false,
  useRigV2 = false,
  activeMarkId = null,
  precisionGesturesAllowed = false,
  performanceState = null,
  safeAreaInsets,
  onPointerTelemetry,
  onFallbackTargetHighlight,
  getAudioLevels,
}: DoctorRoamerProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const hitRef = useRef<HTMLDivElement | null>(null);
  const [webglFallback, setWebglFallback] = useState(false);

  const liveRef = useRef({
    mode,
    mood,
    status,
    isPaused,
    isMuted,
    targetNodeId,
    gesture,
    pointerFraction,
    hasThoughtBubble,
    professorMode,
    useRigV2,
    activeMarkId,
    precisionGesturesAllowed,
    performanceState,
    safeAreaInsets,
    onPointerTelemetry,
    onFallbackTargetHighlight,
    getAudioLevels,
  });

  useEffect(() => {
    liveRef.current = {
      mode,
      mood,
      status,
      isPaused,
      isMuted,
      targetNodeId,
      gesture,
      pointerFraction,
      hasThoughtBubble,
      professorMode,
      useRigV2,
      activeMarkId,
      precisionGesturesAllowed,
      performanceState,
      safeAreaInsets,
      onPointerTelemetry,
      onFallbackTargetHighlight,
      getAudioLevels,
    };
  }, [
    mode,
    mood,
    status,
    isPaused,
    isMuted,
    targetNodeId,
    gesture,
    pointerFraction,
    hasThoughtBubble,
    professorMode,
    useRigV2,
    activeMarkId,
    precisionGesturesAllowed,
    performanceState,
    safeAreaInsets,
    onPointerTelemetry,
    onFallbackTargetHighlight,
    getAudioLevels,
  ]);

  const modelUrl = useRigV2 ? PROFESSOR_RIG_V2_URL : PROFESSOR_RIG_LEGACY_URL;

  useEffect(() => {
    const overlay = overlayRef.current;
    const hit = hitRef.current;
    const host = overlay?.parentElement;
    if (!overlay || !hit || !host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        premultipliedAlpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      const rafFallback = window.requestAnimationFrame(() => setWebglFallback(true));
      return () => window.cancelAnimationFrame(rafFallback);
    }

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFallback(true);
    };
    const onContextRestored = () => {
      setWebglFallback(false);
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

    configureStudioRenderer(renderer);
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;display:block;";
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
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    });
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
    const blinkMorphs: MorphBinding[] = [];
    let hasRigBones = false;
    let smoothMouthOpen = 0;
    let lastTelemetryMs = 0;
    let lastFallbackHighlight: string | null = null;
    let lastPageFlipToken = -1;
    let pageFlipAnimUntil = 0;
    let lastGazeKey = "";
    let blinkCount = 0;
    let blinkStartMs = -1;
    let nextBlinkAtMs = performance.now() + 3400;
    let lastFrameMs = performance.now();
    const tmpTipWorld = new THREE.Vector3();
    const tmpJointWorld = new THREE.Vector3();
    const tmpWorldQuat = new THREE.Quaternion();
    const tmpLocalAxis = new THREE.Vector3();
    const wrapAngleRad = (a: number) => {
      let x = a;
      while (x > Math.PI) x -= Math.PI * 2;
      while (x < -Math.PI) x += Math.PI * 2;
      return x;
    };
    const ccdOffsets: Record<"leftArm" | "leftForeArm" | "leftHand", { x: number; y: number; z: number }> = {
      leftArm: { x: 0, y: 0, z: 0 },
      leftForeArm: { x: 0, y: 0, z: 0 },
      leftHand: { x: 0, y: 0, z: 0 },
    };

    const pointerStick = createTeacherPointerStick();
    pointerStick.geometries.forEach((g) => modelGeometries.add(g));
    pointerStick.materials.forEach((m) => modelMaterials.add(m));
    const stickFallbackMount = new THREE.Group();
    stickFallbackMount.position.set(0.24, 0.56, 0.14);
    stickFallbackMount.add(pointerStick.group);
    pivot.add(stickFallbackMount);

    new GLTFLoader().load(
      modelUrl,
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
            else if (
              (bName === "spine" || bName === "spine1" || bName === "spine2") &&
              !rigBones.spine
            )
              rigBones.spine = obj;
            else if (bName === "leftshoulder" && !rigBones.leftShoulder) rigBones.leftShoulder = obj;
            else if (bName === "rightshoulder" && !rigBones.rightShoulder)
              rigBones.rightShoulder = obj;
            else if (bName === "rightarm" && !rigBones.rightArm) rigBones.rightArm = obj;
            else if (bName === "rightforearm" && !rigBones.rightForeArm)
              rigBones.rightForeArm = obj;
            else if (bName === "righthand" && !rigBones.rightHand) rigBones.rightHand = obj;
            else if (bName === "leftarm" && !rigBones.leftArm) rigBones.leftArm = obj;
            else if (bName === "leftforearm" && !rigBones.leftForeArm) rigBones.leftForeArm = obj;
            else if (bName === "lefthand" && !rigBones.leftHand) rigBones.leftHand = obj;
            else if (bName === "pointersocket" && !rigBones.pointerSocket)
              rigBones.pointerSocket = obj;
            else if (bName === "bookgripsocket" && !rigBones.bookGripSocket)
              rigBones.bookGripSocket = obj;
            else if (bName === "eyegazeanchor" && !rigBones.eyeGazeAnchor)
              rigBones.eyeGazeAnchor = obj;
            else if (bName === "bookhinge" && !rigBones.bookHinge)
              rigBones.bookHinge = obj;
            else if (bName === "bookpageflip" && !rigBones.bookPageFlip)
              rigBones.bookPageFlip = obj;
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
              } else if (
                lower === "eyeblinkleft" ||
                lower === "eyeblinkright" ||
                lower === "eyeblink"
              ) {
                blinkMorphs.push({ mesh, index, name: rawName });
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

        const stickHand = rigBones.pointerSocket || rigBones.leftHand || rigBones.rightHand;
        if (stickHand) {
          stickHand.add(pointerStick.group);
          if (rigBones.pointerSocket) {
            pointerStick.group.position.set(0, 0, 0);
            pointerStick.group.rotation.set(0, 0, 0);
          } else {
            pointerStick.group.position.set(0.025, 0.04, 0.03);
            pointerStick.group.rotation.set(0.32, 0, -0.45);
          }
          pointerStick.group.scale.setScalar(0.95 / Math.max(0.05, k));
        } else {
          stickFallbackMount.position.set(0.28, 0.54, 0.14);
          pointerStick.group.rotation.set(0.18, 0, -0.48);
        }
        pivot.visible = true;
      },
      undefined,
      (err) => {
        console.error("[DoctorRoamer] Failed to load Dr. Ascleon model:", err);
        if (!disposed) setWebglFallback(true);
      }
    );

    const hostRect = () => host.getBoundingClientRect();
    const frameRects = new Map<
      string,
      { left: number; top: number; width: number; height: number } | null
    >();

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
      manualHold: false,
      lastActiveMarkId: null,
    };

    const sizeForMode = () =>
      liveRef.current.mode === "doctor_focus"
        ? Math.max(
            200,
            Math.min(
              height * 0.62,
              width * (liveRef.current.hasThoughtBubble ? 0.52 : 0.85),
              480
            )
          )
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
      return live.mode === "doctor_focus"
        ? "stage"
        : live.targetNodeId
          ? `node:${live.targetNodeId}`
          : "free";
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
      const insets = liveRef.current.safeAreaInsets;
      const padLeft = Math.min(s.size * 0.46, width * 0.48) + (insets?.left ?? 0);
      const padRight = liveRef.current.professorMode
        ? Math.min(s.size * 0.62, width * 0.44) + (insets?.right ?? 0)
        : Math.min(s.size * 0.46, width * 0.48);
      const padBottom = liveRef.current.professorMode ? (insets?.bottom ?? 0) : 0;
      return {
        x: Math.max(padLeft, Math.min(width - padRight, p.x)),
        y: Math.max(s.size * 0.95, Math.min(height - padBottom + 6, p.y)),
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
      const rects: {
        selector: string;
        rect: { left: number; top: number; width: number; height: number };
      }[] = [];
      host.querySelectorAll(NODE_SELECTOR).forEach((el) => {
        const id = el.getAttribute("data-id");
        if (!id) return;
        const selector = `${NODE_SELECTOR}[data-id="${id.replace(/"/g, '\\"')}"]`;
        const rect = rectOf(selector);
        if (rect) rects.push({ selector, rect });
      });
      const perch = nearestPerch({ x: s.x, y: s.y }, rects, 240);
      s.vx = 0;
      if (liveRef.current.professorMode) {
        s.restNodeSelector = null;
        s.rest = pointAnchor(s.x, s.y);
        s.manualHold = true;
        s.lastActiveMarkId = liveRef.current.activeMarkId ?? null;
      } else if (liveRef.current.mode === "doctor_focus") {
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
    let lastWakeAtMs = performance.now();
    let lastIdleDrawAtMs = 0;
    let prevWakeSignature = "";

    const animate = (nowMs: number) => {
      rafId = window.requestAnimationFrame(animate);
      if (document.hidden || width < 16 || height < 16) return;
      const liveNow = liveRef.current;
      const wakeSig = `${liveNow.status}|${liveNow.isPaused}|${liveNow.activeMarkId || ""}|${liveNow.targetNodeId || ""}|${liveNow.gesture || ""}|${s.held ? 1 : 0}`;
      if (
        liveNow.status === "speaking" ||
        liveNow.status === "connecting" ||
        liveNow.status === "reconnecting" ||
        s.held ||
        s.queue.length > 0 ||
        wakeSig !== prevWakeSignature
      ) {
        prevWakeSignature = wakeSig;
        lastWakeAtMs = nowMs;
      } else if (nowMs - lastWakeAtMs > 12_000) {
        // Low-power idle breathing (~4 fps) after 12s silence/stillness (Knowunity sleepAfterMs pattern)
        if (nowMs - lastIdleDrawAtMs < 250) return;
        lastIdleDrawAtMs = nowMs;
      }
      const now = nowMs / 1000;
      const dtSec = Math.max(0.001, Math.min(0.1, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;
      const timeSec = (nowMs - startMs) / 1000;
      frameRects.clear();
      const live = liveRef.current;

      const isProf = Boolean(live.professorMode);
      const perf = live.performanceState ?? null;

      let reach: ReturnType<typeof solveConstrainedPointerReach> | null = null;
      let resolvedTarget: ReturnType<typeof resolveTeachTargetInHost> = null;

      if (isProf) {
        if ((live.activeMarkId ?? null) !== s.lastActiveMarkId) {
          s.manualHold = false;
          s.lastActiveMarkId = live.activeMarkId ?? null;
        }
        resolvedTarget = resolveTeachTargetInHost(host, live.activeMarkId || live.targetNodeId, {
          pointerFraction: live.pointerFraction,
        });
        reach = solveConstrainedPointerReach({
          hostWidth: Math.max(200, width - (live.safeAreaInsets?.right ?? 0)),
          hostHeight: height - (live.safeAreaInsets?.bottom ?? 0),
          targetPoint: resolvedTarget?.point ?? null,
          targetRect: resolvedTarget?.rect ?? null,
          precisionGesturesAllowed: Boolean(live.precisionGesturesAllowed),
        });
        const targetSize = reach.avatarHeightPx;
        s.size += (targetSize - s.size) * (reduceMotion ? 1 : 0.16);
      } else {
        s.size += (sizeForMode() - s.size) * 0.12;
      }

      if (!s.held && !isProf) {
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
      } else if (isProf && reach) {
        const nextX = s.manualHold
          ? s.x
          : s.x + (reach.anchorX - s.x) * (reduceMotion ? 1 : 0.14);
        const nextY = s.manualHold
          ? s.y
          : s.y + (reach.anchorY - s.y) * (reduceMotion ? 1 : 0.14);
        const faceYaw =
          reach.stance === "right_edge" || reach.stance === "lower_right"
            ? (perf?.headBiasY ?? -0.18)
            : Math.abs(perf?.headBiasY ?? 0.18);
        prevFaceYaw += (faceYaw - prevFaceYaw) * 0.1;
        pose = {
          x: nextX,
          y: nextY,
          roll: 0,
          yaw: prevFaceYaw,
          squash: 1,
          lift: 0,
          moving: false,
        };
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

      const professorSpeakingNow = live.status === "speaking" && !live.isPaused;
      const rawLevels = professorSpeakingNow
        ? live.getAudioLevels()
        : { inputRms: 0, outputRms: 0, mouthOpen: 0, f1Low: 0, f2Mid: 0, sibilantHigh: 0 };

      let funnelAmount = 0;
      let smileBias = 0.12;
      if (isProf) {
        const drive = computeProfessorMouthDrive({
          prevOpen: smoothMouthOpen,
          dtSec,
          levels: rawLevels,
          professorIsSpeaking: professorSpeakingNow,
          studentIsSpeaking: live.status === "listening" && (rawLevels.inputRms ?? 0) > 0.03,
          isPaused: live.isPaused,
          isMuted: Boolean(live.isMuted),
          isInterrupted: perf?.intent === "listen_student",
        });
        smoothMouthOpen = drive.mouthOpen;
        funnelAmount = drive.funnelAmount;
        smileBias = drive.smileBias;
      } else {
        const f1Low = rawLevels.f1Low ?? rawLevels.mouthOpen ?? rawLevels.outputRms * 1.4;
        const f2Mid = rawLevels.f2Mid ?? rawLevels.outputRms * 1.2;
        const sibilantHigh = rawLevels.sibilantHigh ?? 0;
        const targetMouth = Math.max(
          0,
          Math.min(1, (rawLevels.mouthOpen ?? f1Low) - sibilantHigh * 0.25)
        );
        smoothMouthOpen += (targetMouth - smoothMouthOpen) * 0.36;
        const roundness = Math.max(0, Math.min(1, f1Low - f2Mid * 0.45));
        funnelAmount = smoothMouthOpen * 0.42 * roundness;
        const baseSmile =
          live.gesture === "celebrate" || live.gesture === "podium_talk" ? 0.26 : 0.12;
        smileBias = Math.max(0, Math.min(0.45, baseSmile + f2Mid * 0.22));
      }

      if (!pose) {
        const base =
          s.rest.kind === "point" && s.wantKey === "stage" ? { ...stagePoint() } : resolve(s.rest);
        const bx = base ? base.x : s.x;
        const by = base ? base.y : s.y;
        const faceYaw =
          live.mode === "doctor_focus"
            ? 0
            : live.mood === "questioning"
              ? 0
              : live.mood === "drawing"
                ? -0.14
                : -0.18;
        prevFaceYaw += (faceYaw - prevFaceYaw) * 0.08;
        pose = {
          x: bx,
          y: by,
          roll: 0,
          yaw: prevFaceYaw,
          squash: 1,
          lift: 0,
          moving: false,
        };
      }

      if (!s.held) {
        const c = clampToView({ x: pose.x, y: pose.y });
        pose = { ...pose, x: c.x, y: c.y };
        s.x = pose.x;
        s.y = pose.y;
      }
      s.pose = pose;

      const px = pose.x;
      const py = height - pose.y;
      const scale = s.size / MODEL_HEIGHT;
      pivot.position.set(px, py, 0);
      pivot.rotation.set(0, pose.yaw, 0);
      pivot.scale.set(scale, scale, scale);

      const groundY = height - pose.y;
      shadow.position.set(px, groundY + s.size * 0.01, -1);
      shadow.scale.set(s.size * 0.5, s.size * 0.12, 1);
      shadowMat.opacity = s.held ? 0 : 0.65;

      hit.style.width = `${s.size * 0.55}px`;
      hit.style.height = `${s.size}px`;
      hit.style.transform = `translate(${px - s.size * 0.275}px, ${pose.y - s.size}px)`;

      // Morph-target facial lip-sync
      for (const b of mouthMorphs) {
        if (b.mesh.morphTargetInfluences) {
          b.mesh.morphTargetInfluences[b.index] = smoothMouthOpen;
        }
      }
      for (const b of funnelMorphs) {
        if (b.mesh.morphTargetInfluences) {
          b.mesh.morphTargetInfluences[b.index] = funnelAmount;
        }
      }
      for (const b of smileMorphs) {
        if (b.mesh.morphTargetInfluences) {
          b.mesh.morphTargetInfluences[b.index] = smileBias;
        }
      }

      // Natural non-metronomic sculpted eyelid blink (on gaze/intent transitions + irregular intervals)
      let blinkAmount = 0;
      if (!reduceMotion && blinkMorphs.length > 0) {
        const gazeKey = perf ? `${perf.intent}:${perf.gazeTarget}` : live.mood;
        if (gazeKey !== lastGazeKey) {
          lastGazeKey = gazeKey;
          if (blinkStartMs < 0 && nowMs - nextBlinkAtMs > -2600) {
            blinkStartMs = nowMs;
            blinkCount += 1;
            nextBlinkAtMs = nowMs + 3200 + ((blinkCount * 1370) % 2300);
          }
        }
        if (blinkStartMs < 0 && nowMs >= nextBlinkAtMs) {
          blinkStartMs = nowMs;
          blinkCount += 1;
          nextBlinkAtMs = nowMs + 3200 + ((blinkCount * 1370) % 2300);
        }
        if (blinkStartMs >= 0) {
          const elapsedBlink = nowMs - blinkStartMs;
          if (elapsedBlink >= 160) {
            blinkStartMs = -1;
          } else {
            blinkAmount = Math.sin((elapsedBlink / 160) * Math.PI);
          }
        }
      }
      for (const b of blinkMorphs) {
        if (b.mesh.morphTargetInfluences) {
          b.mesh.morphTargetInfluences[b.index] = blinkAmount;
        }
      }

      if (hasRigBones) {
        const speechEmphasis = professorSpeakingNow ? smoothMouthOpen : 0;
        const headNod = professorSpeakingNow
          ? Math.sin(timeSec * 3.8) * (0.04 + speechEmphasis * 0.1)
          : Math.sin(timeSec * 1.1) * 0.015;
        const shoulderLift = Math.sin(timeSec * 1.7) * 0.018 + speechEmphasis * 0.04;

        const applyOffset = (
          bone: THREE.Object3D | undefined,
          dx: number,
          dy: number,
          dz: number,
          limitKey?: Parameters<typeof clampJointEuler>[0]
        ) => {
          if (!bone) return;
          const rest = restRotations.get(bone);
          if (!rest) return;
          const clamped = limitKey ? clampJointEuler(limitKey, { x: dx, y: dy, z: dz }) : { x: dx, y: dy, z: dz };
          const blend = reduceMotion ? 0.3 : 0.15;
          bone.rotation.x += (rest.x + clamped.x - bone.rotation.x) * blend;
          bone.rotation.y += (rest.y + clamped.y - bone.rotation.y) * blend;
          bone.rotation.z += (rest.z + clamped.z - bone.rotation.z) * blend;
        };

        applyOffset(rigBones.spine, 0, 0, 0);
        applyOffset(rigBones.neck, headNod * 0.35, 0, 0, "neck");

        if (isProf && perf) {
          applyOffset(
            rigBones.head,
            perf.headBiasX + headNod * 0.65,
            perf.headBiasY * 0.5,
            perf.headBiasZ,
            "head"
          );

          // Single page-flip pulse keyed strictly to pageFlipToken (0 flips on repeated page)
          if (perf.pageFlipToken !== lastPageFlipToken) {
            if (lastPageFlipToken >= 0 && perf.bookPose === "turn_page") {
              pageFlipAnimUntil = nowMs + 650;
            }
            lastPageFlipToken = perf.pageFlipToken;
          }
          const isFlipping = nowMs < pageFlipAnimUntil;
          const flipPulse = isFlipping ? Math.sin(((pageFlipAnimUntil - nowMs) / 650) * Math.PI) : 0;

          // Articulated Blender book bones (BookHinge + BookPageFlip) + subtle right-hand hold
          const consultLift = perf.bookPose === "open_consult" ? -0.14 : isFlipping ? -0.2 : 0;
          const hingeOpen =
            perf.bookPose === "open_consult"
              ? 0.24
              : perf.bookPose === "turn_page" || isFlipping
                ? 0.3
                : 0;
          applyOffset(rigBones.rightShoulder, -shoulderLift * 0.5, 0, -shoulderLift * 0.3, "rightShoulder");
          applyOffset(rigBones.rightArm, consultLift, 0, -0.06, "rightArm");
          applyOffset(rigBones.rightForeArm, consultLift * 0.8 + flipPulse * 0.14, flipPulse * 0.12, 0, "rightForeArm");
          applyOffset(rigBones.rightHand, flipPulse * 0.12, flipPulse * 0.1, 0, "rightHand");
          applyOffset(rigBones.bookHinge, hingeOpen, 0, hingeOpen * 0.25, "bookHinge");
          applyOffset(rigBones.bookPageFlip, flipPulse * 0.34, flipPulse * 0.22, 0, "bookPageFlip");

          // Constrained pointing arm chain (2-iteration orthographic XY CCD onto resolvedTarget)
          const safeLowerFactor = live.useRigV2 ? 1 : 0.25;
          applyOffset(rigBones.leftShoulder, -shoulderLift * 0.7, 0, shoulderLift * 0.4, "leftShoulder");
          if (
            reach &&
            reach.mode === "physical_pointer" &&
            perf.stickPose !== "tuck_for_question" &&
            resolvedTarget
          ) {
            const targetWorldX = resolvedTarget.point.x;
            const targetWorldY = height - resolvedTarget.point.y;
            const ccdChain: Array<{
              key: "leftHand" | "leftForeArm" | "leftArm";
              bone: THREE.Object3D | undefined;
              weight: number;
            }> = [
              { key: "leftHand", bone: rigBones.leftHand, weight: 0.55 * safeLowerFactor },
              { key: "leftForeArm", bone: rigBones.leftForeArm, weight: 0.65 * safeLowerFactor },
              { key: "leftArm", bone: rigBones.leftArm, weight: 0.65 },
            ];
            pivot.updateMatrixWorld(true);
            for (let iter = 0; iter < 2; iter += 1) {
              for (const link of ccdChain) {
                if (!link.bone) continue;
                const rest = restRotations.get(link.bone);
                if (!rest) continue;
                link.bone.getWorldPosition(tmpJointWorld);
                pointerStick.tipMarker.getWorldPosition(tmpTipWorld);
                const curX = tmpTipWorld.x - tmpJointWorld.x;
                const curY = tmpTipWorld.y - tmpJointWorld.y;
                const tgtX = targetWorldX - tmpJointWorld.x;
                const tgtY = targetWorldY - tmpJointWorld.y;
                if (Math.hypot(curX, curY) < 1 || Math.hypot(tgtX, tgtY) < 1) continue;
                const delta =
                  wrapAngleRad(Math.atan2(tgtY, tgtX) - Math.atan2(curY, curX)) * link.weight;
                link.bone.getWorldQuaternion(tmpWorldQuat);
                tmpLocalAxis.set(0, 0, 1).applyQuaternion(tmpWorldQuat.invert());
                const prev = ccdOffsets[link.key];
                const next = clampJointEuler(link.key, {
                  x: prev.x + tmpLocalAxis.x * delta,
                  y: prev.y + tmpLocalAxis.y * delta,
                  z: prev.z + tmpLocalAxis.z * delta,
                });
                ccdOffsets[link.key] = next;
                link.bone.rotation.set(rest.x + next.x, rest.y + next.y, rest.z + next.z);
                pivot.updateMatrixWorld(true);
              }
            }
          } else {
            const tuck = perf.stickPose === "tuck_for_question" ? 0.14 : 0;
            ccdOffsets.leftArm = {
              x: -shoulderLift * 0.4 + 0.12 + tuck * 0.4,
              y: 0,
              z: -0.1 - tuck * 0.25,
            };
            ccdOffsets.leftForeArm = {
              x: -0.08 * safeLowerFactor,
              y: 0,
              z: 0.12 * safeLowerFactor,
            };
            ccdOffsets.leftHand = {
              x: -0.06 * safeLowerFactor,
              y: 0,
              z: 0.14 * safeLowerFactor,
            };
            applyOffset(rigBones.leftArm, ccdOffsets.leftArm.x, 0, ccdOffsets.leftArm.z, "leftArm");
            applyOffset(
              rigBones.leftForeArm,
              ccdOffsets.leftForeArm.x,
              0,
              ccdOffsets.leftForeArm.z,
              "leftForeArm"
            );
            applyOffset(
              rigBones.leftHand,
              ccdOffsets.leftHand.x,
              0,
              ccdOffsets.leftHand.z,
              "leftHand"
            );
          }
        } else {
          applyOffset(
            rigBones.head,
            live.gesture === "thinking_bubble" ? -0.1 : headNod * 0.75,
            live.mode === "doctor_focus" ? Math.sin(timeSec * 0.65) * 0.05 : -0.14,
            live.gesture === "ask_student" ? 0.07 : Math.sin(timeSec * 0.9) * 0.02
          );

          if (rigBones.leftShoulder || rigBones.rightShoulder) {
            applyOffset(rigBones.leftShoulder, -shoulderLift, 0, shoulderLift * 0.6);
            applyOffset(rigBones.rightShoulder, -shoulderLift * 0.85, 0, -shoulderLift * 0.5);
          }

          const armEmphasis = professorSpeakingNow
            ? Math.sin(timeSec * 2.4) * (0.025 + speechEmphasis * 0.06)
            : 0;
          applyOffset(rigBones.leftArm, -shoulderLift * 0.65 + armEmphasis, 0, shoulderLift * 0.4);
          applyOffset(
            rigBones.rightArm,
            -shoulderLift * 0.55 - armEmphasis * 0.5,
            0,
            -shoulderLift * 0.3
          );
          applyOffset(rigBones.leftForeArm, 0, 0, 0);
          applyOffset(rigBones.rightForeArm, 0, 0, 0);
          applyOffset(rigBones.leftHand, 0, 0, 0);
          applyOffset(rigBones.rightHand, 0, 0, 0);
        }
      }

      // Stick NEVER vanishes on pause in professor mode
      pointerStick.group.visible = isProf ? true : !live.isPaused;

      renderer.render(scene, camera);

      // Throttled telemetry & fallback highlight emission (~6Hz) using TRUE projected 3D tip
      if (isProf && reach && nowMs - lastTelemetryMs >= TELEMETRY_INTERVAL_MS) {
        lastTelemetryMs = nowMs;
        scene.updateMatrixWorld(true);
        pointerStick.tipMarker.getWorldPosition(tmpTipWorld);
        const stickTip = { x: tmpTipWorld.x, y: height - tmpTipWorld.y };
        const projectedErr = resolvedTarget
          ? Math.hypot(resolvedTarget.point.x - stickTip.x, resolvedTarget.point.y - stickTip.y)
          : Number.POSITIVE_INFINITY;
        const outOfTolerance =
          Boolean(resolvedTarget) &&
          reach.mode === "physical_pointer" &&
          projectedErr > POINTER_ACCURACY_MARGIN_PX;
        const reportedMode = outOfTolerance ? "anchored_fallback" : reach.mode;
        const reportedReason = outOfTolerance
          ? "projected_tip_out_of_tolerance"
          : reach.reason;
        const fallbackId =
          reportedMode === "anchored_fallback" && resolvedTarget
            ? resolvedTarget.targetId
            : null;
        if (fallbackId !== lastFallbackHighlight) {
          lastFallbackHighlight = fallbackId;
          live.onFallbackTargetHighlight?.(fallbackId);
        }
        live.onPointerTelemetry?.({
          mode: reportedMode,
          stance: reach.stance,
          targetId: resolvedTarget?.targetId ?? null,
          stickTip,
          targetPoint: resolvedTarget?.point ?? null,
          accuracyErrorPx: projectedErr,
          avatarHeightPx: reach.avatarHeightPx,
          rigUrl: modelUrl,
          reason: reportedReason,
          webglLost: false,
        });
      }
    };
    rafId = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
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
  }, [modelUrl]);

  if (webglFallback) {
    return (
      <div
        role="status"
        data-professor-webgl-fallback="true"
        className="pointer-events-none absolute bottom-3 right-3 z-[25] rounded-full border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]/95 px-3 py-1.5 text-[14px] font-bold text-[var(--study-text)] shadow-[var(--study-shadow)]"
      >
        Dr. Ascleon · 2D fallback
      </div>
    );
  }

  return (
    <div
      ref={overlayRef}
      className="pointer-events-none absolute inset-0 z-[25] overflow-hidden"
      aria-hidden
    >
      <div
        ref={hitRef}
        className="pointer-events-auto absolute left-0 top-0 touch-none"
        style={{ cursor: "grab", width: 0, height: 0 }}
      />
    </div>
  );
}
