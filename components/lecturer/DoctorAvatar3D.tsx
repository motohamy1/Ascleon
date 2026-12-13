"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { LayoutGrid, Maximize2, Mic, Sparkles, Volume2 } from "lucide-react";
import type { LiveVoiceStatus } from "@/hooks/useLiveVoice";
import { configureStudioRenderer, createStudioEnvironment } from "@/lib/board/scene3d/studio-lighting";
import {
  buildDoctorAscleonCharacter,
  disposeDoctorCharacter,
  updateDoctorCharacterAnimation,
} from "@/lib/lecturer/doctor-character-3d";
import { BiDiText } from "@/components/ui/BiDiText";
import type { DoctorMood, LecturerStageMode } from "@/types/lecturer";

interface DoctorAvatar3DProps {
  mode: LecturerStageMode;
  mood: DoctorMood;
  status: LiveVoiceStatus;
  isMicMuted: boolean;
  teachingTarget?: { x: number; y: number } | null;
  isPaused: boolean;
  isSpotlight?: boolean;
  errorMessage?: string | null;
  getAudioLevels: () => { inputRms: number; outputRms: number };
  currentCaption: string;
  topicTitle: string;
  activePage?: number;
  canvasCount: number;
  activeToolStatus?: string | null;
  onSwitchStageMode: (mode: LecturerStageMode) => void;
  onReconnect?: () => void;
}

export function DoctorAvatar3D({
  mode,
  mood,
  status,
  isPaused,
  isMicMuted,
  teachingTarget,
  isSpotlight = false,
  errorMessage = null,
  getAudioLevels,
  currentCaption,
  topicTitle,
  activePage,
  canvasCount,
  activeToolStatus,
  onSwitchStageMode,
  onReconnect,
}: DoctorAvatar3DProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const livePropsRef = useRef({
    mood,
    status,
    isPaused,
    getAudioLevels,
    teachingTarget,
    isMicMuted,
    mode,
  });
  useEffect(() => {
    livePropsRef.current = { mood, status, isPaused, getAudioLevels, teachingTarget, isMicMuted, mode };
  }, [mood, status, isPaused, getAudioLevels, teachingTarget, isMicMuted, mode]);

  useEffect(() => {
    const cam = cameraRef.current;
    if (!cam) return;
    const isPip = mode === "canvas_focus";
    cam.position.set(0, isPip ? 0.08 : 0.04, isPip ? 2.55 : 2.65);
    cam.lookAt(0, isPip ? 0.02 : -0.04, 0);
    cam.updateProjectionMatrix();
  }, [mode]);

  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      container.textContent = "3D unavailable · Audio and board still active";
      return () => { container.textContent = ""; };
    }

    configureStudioRenderer(renderer);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const envTex = createStudioEnvironment(renderer);
    scene.environment = envTex;

    const width = Math.max(120, container.clientWidth);
    const height = Math.max(120, container.clientHeight);
    renderer.setSize(width, height, false);

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 30);
    camera.position.set(0, 0.04, 2.18);
    camera.lookAt(0, -0.04, 0);
    cameraRef.current = camera;

    // Warm studio portrait lighting
    const hemi = new THREE.HemisphereLight(0xfffbeb, 0x1e293b, 1.3);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.05);
    keyLight.position.set(1.9, 2.4, 2.8);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.95);
    fillLight.position.set(-2.3, 1.1, 1.9);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffedd5, 1.1);
    rimLight.position.set(0.4, 1.8, -2.5);
    scene.add(rimLight);

    const rig = buildDoctorAscleonCharacter();
    scene.add(rig.root);

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      if (entry.contentRect.width < 16 || entry.contentRect.height < 16) return;
      const w = Math.max(96, Math.round(entry.contentRect.width));
      const h = Math.max(96, Math.round(entry.contentRect.height));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const isPip = livePropsRef.current.mode === "canvas_focus";
      camera.position.set(0, isPip ? 0.08 : 0.04, isPip ? 2.55 : 2.65);
      camera.lookAt(0, isPip ? 0.02 : -0.04, 0);
      camera.updateProjectionMatrix();
    });
    ro.observe(container);

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    const animate = (now: number) => {
      const dt = (now - lastTime) / 1000;
      const timeSec = (now - startTime) / 1000;
      lastTime = now;

      if (!document.hidden && container.clientWidth >= 16 && container.clientHeight >= 16) {
        const cur = livePropsRef.current;
        const levels = cur.getAudioLevels();
        updateDoctorCharacterAnimation(rig, {
          timeSec,
          dt,
          outputRms: levels.outputRms,
          inputRms: levels.inputRms,
          mood: cur.mood,
          isSpeaking: cur.status === "speaking",
          teachingTarget: cur.teachingTarget,
          isListening: !cur.isMicMuted && cur.status === "listening" && levels.inputRms > 0.012,
          isPaused: cur.isPaused,
        });

        renderer.render(scene, camera);
      }
      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      scene.remove(rig.root);
      disposeDoctorCharacter(rig);
      envTex.dispose();
      renderer.dispose();
      cameraRef.current = null;
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const isDoctorFocus = mode === "doctor_focus";
  const statusLabel = isPaused
    ? "Paused"
    : status === "connecting" || status === "reconnecting"
      ? "Connecting Live..."
      : status === "speaking"
        ? "Speaking"
        : status === "listening"
          ? (isMicMuted ? "Preparing" : "Listening")
          : "Ready";

  return (
    <div
      className={
        isDoctorFocus
          ? "study-dotted-canvas absolute inset-0 z-20 flex flex-col items-center justify-between overflow-y-auto px-4 pb-3 pt-4 transition-all duration-300"
          : `pointer-events-auto absolute left-3 top-3 z-20 flex flex-col overflow-hidden rounded-2xl border-2 bg-[var(--study-surface-solid)]/95 shadow-[var(--study-shadow-lg)] backdrop-blur-xl transition-all duration-300 ${
              isSpotlight
                ? "w-[244px] border-[color:var(--orange)] ring-2 ring-[color:var(--orange)]/30"
                : "w-[216px] border-[var(--study-border-strong)]"
            }`
      }
      style={
        isDoctorFocus
          ? { backgroundColor: "var(--study-canvas-bg)", color: "var(--study-text)" }
          : undefined
      }
    >
      {/* Top Status Strip */}
      <div
        className={
          isDoctorFocus
            ? "flex w-full max-w-xl items-center justify-between gap-2"
            : "flex items-center justify-between border-b border-[var(--study-border)] px-2.5 py-1.5"
        }
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`size-2 shrink-0 rounded-full ${
              isPaused
                ? "bg-amber-400"
                : status === "speaking"
                  ? "bg-emerald-500 animate-pulse"
                  : status === "connecting" || status === "reconnecting"
                    ? "bg-amber-400 animate-pulse"
                    : "bg-[color:var(--orange)]"
            }`}
          />
          <span className="truncate text-[11px] font-bold text-[var(--study-text)]">
            Dr. Ascleon
          </span>
          {isDoctorFocus && (
            <span className="hidden rounded-full border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2 py-0.5 text-[10px] font-semibold text-[var(--study-text-muted)] sm:inline-block">
              {statusLabel}
            </span>
          )}
        </div>

        {isDoctorFocus ? (
          <div className="flex items-center gap-1.5">
            {typeof activePage === "number" && (
              <span className="rounded-full border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--study-text-soft)]">
                p. {activePage}
              </span>
            )}
            <button
              type="button"
              onClick={() => onSwitchStageMode("canvas_focus")}
              className="flex cursor-pointer items-center gap-1 rounded-full border border-[color:var(--orange)] bg-[color:var(--orange)]/15 px-2.5 py-1 text-[11px] font-bold text-[color:var(--orange)] hover:bg-[color:var(--orange)]/25"
            >
              <LayoutGrid className="size-3" />
              <span>{canvasCount > 0 ? `Open Canvas (${canvasCount})` : "Open Canvas"}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onSwitchStageMode("doctor_focus")}
            className="flex cursor-pointer items-center gap-1 rounded-full border border-[var(--study-border)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--study-text-soft)] hover:bg-[var(--study-glass-hover)]"
            title="Expand 3D Doctor Stage"
          >
            <Maximize2 className="size-2.5" />
            <span>Stage</span>
          </button>
        )}
      </div>

      {/* Topic Header in Center Focus */}
      {isDoctorFocus && (
        <div className="mt-1 text-center">
          <div className="inline-flex items-center gap-1 rounded-full border border-[var(--study-border)] bg-[var(--study-surface-solid)] px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[color:var(--orange)]">
            <Sparkles className="size-3" />
            <span>Attending Lecturer</span>
          </div>
          <h2 className="mt-1 line-clamp-1 max-w-md text-sm font-bold text-[var(--study-text)]">
            <BiDiText text={topicTitle} />
          </h2>
        </div>
      )}

      {/* Single Persistent WebGL 3D Character Viewport */}
      <div
        className={
          isDoctorFocus
            ? "relative my-1 flex w-full max-w-[380px] flex-1 min-h-[220px] items-center justify-center"
            : "relative h-[138px] w-full bg-[var(--study-surface-muted)]/60"
        }
      >
        <div
          className={`pointer-events-none absolute inset-4 rounded-full blur-2xl transition-opacity duration-300 ${
            status === "speaking" && !isPaused
              ? "bg-[color:var(--orange)]/15 opacity-100"
              : "bg-emerald-500/10 opacity-40"
          }`}
        />
        <div ref={viewportRef} className="relative h-full w-full" />
      </div>

      {/* Tool Status / Live Captions */}
      {isDoctorFocus ? (
        <div className="w-full max-w-lg space-y-2 text-center">
          {(status === "error" || errorMessage) && onReconnect && (
            <button
              type="button"
              onClick={onReconnect}
              className="mx-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[color:var(--orange)] px-3 py-1 text-[11px] font-bold text-[color:var(--ink)] shadow-xs"
            >
              <span>Reconnect Voice</span>
            </button>
          )}
          {activeToolStatus && (
            <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-[var(--study-active-border)] bg-[var(--study-active-bg)] px-3 py-1 text-[11px] font-semibold text-[var(--study-active-text)]">
              <Volume2 className="size-3 animate-pulse" />
              <span>{activeToolStatus}</span>
            </div>
          )}
          <div className="min-h-[54px] rounded-2xl border border-[var(--study-border-strong)] bg-[var(--study-surface-solid)]/95 px-4 py-2.5 text-xs font-medium leading-relaxed text-[var(--study-text)] shadow-[var(--study-shadow)]">
            {currentCaption ? (
              <div className="line-clamp-3">
                <BiDiText text={currentCaption} />
              </div>
            ) : (
              <span className="flex items-center justify-center gap-1.5 text-[var(--study-text-muted)]">
                <Mic className="size-3.5 text-[color:var(--orange)]" />
                <span>
                  {errorMessage
                    ? errorMessage
                    : status === "connecting"
                      ? "Dr. Ascleon is preparing the opening introduction..."
                      : isMicMuted ? "Mic off · Type a question or unmute to speak"
                      : "Listening — speak anytime to ask Dr. Ascleon a question"}
                </span>
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1 border-t border-[var(--study-border)] px-2.5 py-1.5 text-[10px]">
          {currentCaption && (
            <div className="line-clamp-2 leading-snug text-[var(--study-text)]">
              <BiDiText text={currentCaption} />
            </div>
          )}
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate font-semibold text-[var(--study-text-soft)]">
              {activeToolStatus || (errorMessage ? "Voice disconnected" : statusLabel)}
            </span>
            {(status === "error" || errorMessage) && onReconnect ? (
              <button
                type="button"
                onClick={onReconnect}
                className="shrink-0 cursor-pointer font-bold text-[color:var(--orange)] hover:underline"
              >
                Reconnect
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onSwitchStageMode("doctor_focus")}
                className="shrink-0 cursor-pointer font-bold text-[color:var(--orange)] hover:underline"
              >
                Focus
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}