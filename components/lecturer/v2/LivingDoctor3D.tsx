"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { BiDiText } from "@/components/ui/BiDiText";
import type { OculusViseme, ProfessorGestureClip } from "@/types/lecturer";

const RIGGED_MODEL_URL = "/models/dr-ascleon-rigged.glb";
const FALLBACK_MODEL_URL = "/models/dr-ascleon.glb";

const OCULUS_VISEMES: ReadonlyArray<OculusViseme> = [
  "viseme_sil",
  "viseme_PP",
  "viseme_FF",
  "viseme_TH",
  "viseme_DD",
  "viseme_kk",
  "viseme_CH",
  "viseme_SS",
  "viseme_nn",
  "viseme_RR",
  "viseme_aa",
  "viseme_E",
  "viseme_I",
  "viseme_O",
  "viseme_U",
];

interface LivingDoctor3DProps {
  mode: "spotlight" | "podium";
  activeClip: ProfessorGestureClip;
  activeViseme: OculusViseme;
  visemeWeight: number;
  isSpeaking: boolean;
  isInterlude: boolean;
  getLiveAudioLevels?: () => { inputRms: number; outputRms: number };
  caption?: string;
}

export function LivingDoctor3D({
  mode,
  activeClip,
  activeViseme,
  visemeWeight,
  isSpeaking,
  isInterlude,
  getLiveAudioLevels,
  caption,
}: LivingDoctor3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [modelMode, setModelMode] = useState<"loading" | "rigged" | "procedural">("loading");

  const stateRef = useRef({
    activeClip,
    activeViseme,
    visemeWeight,
    isSpeaking,
    isInterlude,
    getLiveAudioLevels,
  });
  stateRef.current = {
    activeClip,
    activeViseme,
    visemeWeight,
    isSpeaking,
    isInterlude,
    getLiveAudioLevels,
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const width = Math.max(180, container.clientWidth);
    const height = Math.max(200, container.clientHeight);

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 30);
    camera.position.set(0.04, 0.72, 2.68);
    camera.lookAt(0.04, 0.66, 0);

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 1.35);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.65);
    keyLight.position.set(1.6, 2.4, 2.5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x34d399, 0.75);
    rimLight.position.set(-1.8, 1.5, -1.5);
    scene.add(rimLight);

    let disposed = false;
    let mixer: THREE.AnimationMixer | null = null;
    const actions = new Map<string, THREE.AnimationAction>();
    let currentActionName = "";
    let rootGroup: THREE.Group | null = null;
    const morphMeshes: THREE.Mesh[] = [];
    let baseScale = 1;
    let baseY = 0;

    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);

    const setupSceneModel = (gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] }) => {
      if (disposed) return;

      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const targetHeight = 1.35;
      baseScale = size.y > 0.01 ? targetHeight / size.y : 1;
      model.scale.setScalar(baseScale);
      model.position.set(-center.x * baseScale, -box.min.y * baseScale, -center.z * baseScale);
      baseY = 0;

      const wrapper = new THREE.Group();
      wrapper.add(model);
      scene.add(wrapper);
      rootGroup = wrapper;

      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          if (m.morphTargetDictionary && m.morphTargetInfluences) {
            morphMeshes.push(m);
          }
        }
      });

      if (gltf.animations && gltf.animations.length > 0) {
        mixer = new THREE.AnimationMixer(model);
        for (const clip of gltf.animations) {
          actions.set(clip.name, mixer.clipAction(clip));
        }
        const idle = actions.get("idle_breath") ?? actions.values().next().value;
        if (idle) {
          idle.play();
          currentActionName = idle.getClip().name;
        }
        setModelMode("rigged");
      } else {
        setModelMode("procedural");
      }
    };

    loader.load(
      RIGGED_MODEL_URL,
      setupSceneModel,
      undefined,
      () => {
        if (disposed) return;
        loader.load(
          FALLBACK_MODEL_URL,
          setupSceneModel,
          undefined,
          () => {
            if (!disposed) setModelMode("procedural");
          }
        );
      }
    );

    const resizeObserver = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = Math.max(120, container.clientWidth);
      const h = Math.max(120, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    const clock = new THREE.Clock();
    let rafId = 0;
    let blinkTimer = 0;

    const animate = () => {
      if (disposed) return;
      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.elapsedTime;
      const s = stateRef.current;

      // Cross-fade skeletal clip when activeClip changes
      if (mixer && actions.size > 0) {
        const desiredName = actions.has(s.activeClip)
          ? s.activeClip
          : actions.has("idle_breath")
            ? "idle_breath"
            : actions.keys().next().value;

        if (desiredName && desiredName !== currentActionName) {
          const nextAction = actions.get(desiredName);
          const prevAction = actions.get(currentActionName);
          if (nextAction) {
            nextAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
            if (prevAction && prevAction !== nextAction) {
              prevAction.crossFadeTo(nextAction, 0.25, true);
            }
            currentActionName = desiredName;
          }
        }
        mixer.update(dt);
      } else if (rootGroup) {
        // Procedural fallback motion for unrigged statue before Blender asset ships
        const gestureYaw =
          s.activeClip === "point_board"
            ? 0.28
            : s.activeClip === "think_chin"
              ? -0.15
              : s.activeClip === "explain_gesture"
                ? Math.sin(elapsed * 2.2) * 0.12
                : Math.sin(elapsed * 0.9) * 0.05;
        const speechBounce = s.isSpeaking ? Math.abs(Math.sin(elapsed * 7.5)) * 0.015 : 0;
        rootGroup.rotation.y += (gestureYaw - rootGroup.rotation.y) * Math.min(1, dt * 6);
        rootGroup.position.y = baseY + Math.sin(elapsed * 1.8) * 0.012 + speechBounce;
      }

      // Morph target lip-sync & natural blinks
      if (morphMeshes.length > 0) {
        blinkTimer += dt;
        const blinkCycle = blinkTimer % 4.2;
        const blinkAmount =
          blinkCycle > 3.98 ? Math.sin(((blinkCycle - 3.98) / 0.18) * Math.PI) : 0;

        let targetViseme = s.activeViseme;
        let targetWeight = s.isSpeaking ? s.visemeWeight : 0;

        if (s.isInterlude && s.getLiveAudioLevels) {
          const rms = s.getLiveAudioLevels().outputRms;
          targetViseme = rms > 0.14 ? "viseme_aa" : rms > 0.06 ? "viseme_O" : "viseme_sil";
          targetWeight = Math.min(0.95, rms * 3.5);
        }

        const lerpAlpha = Math.min(1, dt * 16);
        for (const mesh of morphMeshes) {
          const dict = mesh.morphTargetDictionary!;
          const inf = mesh.morphTargetInfluences!;

          for (const vName of OCULUS_VISEMES) {
            const idx = dict[vName];
            if (idx === undefined) continue;
            const goal = vName === targetViseme ? targetWeight : 0;
            inf[idx] += (goal - inf[idx]) * lerpAlpha;
          }

          const blinkL = dict["eyeBlinkLeft"];
          const blinkR = dict["eyeBlinkRight"];
          if (blinkL !== undefined) inf[blinkL] = Math.max(0, blinkAmount);
          if (blinkR !== undefined) inf[blinkR] = Math.max(0, blinkAmount);
        }
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.dispose();
    };
  }, []);

  const isSpotlight = mode === "spotlight";

  return (
    <div
      className={`pointer-events-none z-20 transition-all duration-500 ${
        isSpotlight
          ? "fixed inset-0 flex flex-col items-center justify-center bg-radial from-emerald-950/35 via-[#070b11]/75 to-[#070b11]/95 px-4 pb-24"
          : "fixed bottom-20 left-4 flex flex-col items-start"
      }`}
    >
      <div
        className={`relative overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0c131d]/90 shadow-2xl backdrop-blur-md transition-all duration-500 ${
          isSpotlight
            ? "h-[360px] w-[300px] sm:h-[430px] sm:w-[360px]"
            : "h-[210px] w-[170px] sm:h-[245px] sm:w-[195px]"
        }`}
      >
        <div ref={mountRef} className="h-full w-full" />

        <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5 rounded-full bg-slate-950/85 px-2.5 py-0.5 text-[10px] font-semibold text-slate-200 ring-1 ring-slate-700/70">
          <span
            className={`h-2 w-2 rounded-full ${
              isInterlude
                ? "animate-pulse bg-amber-400"
                : isSpeaking
                  ? "animate-pulse bg-emerald-400"
                  : "bg-slate-500"
            }`}
          />
          <span>Dr. Ascleon</span>
          {modelMode === "rigged" && (
            <span className="text-[9px] text-emerald-300">LIVE 3D</span>
          )}
        </div>
      </div>

      {caption && (
        <div
          className={`mt-2.5 rounded-xl border border-slate-700/80 bg-[#0c131d]/95 px-3.5 py-2 text-xs text-slate-100 shadow-xl backdrop-blur-md ${
            isSpotlight ? "max-w-lg text-center" : "max-w-[260px]"
          }`}
        >
          <BiDiText text={caption} />
        </div>
      )}
    </div>
  );
}
