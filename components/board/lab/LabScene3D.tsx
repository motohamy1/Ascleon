"use client";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  Atom,
  BookOpen,
  Box,
  Dna,
  Eye,
  Focus,
  Layers,
  ListTree,
  Loader2,
  RotateCw,
  Scissors,
  Sparkles,
  X,
} from "lucide-react";
import type {
  LabCameraPreset,
  LabParamControl,
  LabSceneDescriptor,
  LessonLink,
  LessonNode,
  LessonSection,
  LessonTone,
} from "@/types/lesson-board";
import { getElementBySymbol, getElementByZ } from "@/lib/board/elements-data";
import { solveAnatomyRigPose } from "@/lib/board/rig-solver";
import {
  configureStudioRenderer,
  createStudioEnvironment,
  createStudioLightingAndFloor,
  frameObjectToCamera,
} from "@/lib/board/scene3d/studio-lighting";
import { solveLabelLayout } from "@/lib/board/scene3d/label-layout";
import {
  LoadedOrganController,
  loadRealOrganGlb,
} from "@/lib/board/scene3d/organ-glb-builder";
import {
  buildElement3D,
  buildMolecule3D,
  buildProtein3D,
  BuiltSceneResult,
} from "@/lib/board/scene3d/chemistry-builder";
import {
  buildArticulatedAnatomyRig,
  buildOrganicProceduralScene,
  buildSmartConceptObservatory,
} from "@/lib/board/scene3d/organic-builders";
import {
  buildGeometry3D,
  buildPhysics3D,
} from "@/lib/board/scene3d/stem-builders";
import type { Molecule3DResponse } from "@/app/api/whiteboard/molecule-3d/route";
import type { Protein3DResponse } from "@/app/api/whiteboard/protein-3d/route";
import { InteractiveSimChart, SimSliderBar } from "./InteractiveSimControls";
import { cn } from "@/lib/utils";

export interface LabScene3DHandle {
  captureSnapshotDataUrl: () => string | null;
  captureFrameCanvas: () => HTMLCanvasElement | null;
}

interface LabScene3DProps {
  scene: LabSceneDescriptor;
  section: LessonSection;
  links: LessonLink[];
  activeNodeId?: string | null;
  focused3dId?: string | null;
  timelineFraction?: number;
  language?: "en" | "ar" | "mixed";
  onSelectStructure?: (id: string, label: string) => void;
  onNavigateToPage?: (page: number) => void;
  className?: string;
}

interface LabelAnchor {
  id: string;
  label: string;
  tone: LessonTone;
  worldPos: THREE.Vector3;
}

interface InspectorInfo {
  id: string;
  title: string;
  badge: string;
  tone: LessonTone;
  detail: string;
  quote?: string;
  page?: number;
}

function getToneBadgeClass(tone: LessonTone, selected: boolean): string {
  if (selected) {
    return "border-[#FF4C00] bg-[#FF4C00] text-white shadow-md scale-105 z-20";
  }
  if (tone === "pathology") {
    return "border-red-400/80 bg-[#1A090B]/95 text-red-50 hover:border-red-300";
  }
  if (tone === "normal") {
    return "border-sky-400/80 bg-[#0D0D10]/95 text-sky-50 hover:border-sky-300";
  }
  return "border-white/30 bg-[#0D0D10]/95 text-zinc-100 hover:border-white/70";
}

function buildStructureInsight(
  structId: string,
  structLabel: string,
  scene: LabSceneDescriptor,
  section: LessonSection,
  paramValues: Record<string, number>
): InspectorInfo {
  const matchedNode: LessonNode | undefined =
    section.nodes.find((n) => n.id === structId) ||
    section.nodes.find((n) => n.text.toLowerCase() === structLabel.toLowerCase());

  if (matchedNode) {
    return {
      id: matchedNode.id,
      title: matchedNode.text,
      badge: `${matchedNode.kind.toUpperCase()} · ${matchedNode.tone.toUpperCase()}`,
      tone: matchedNode.tone,
      detail:
        matchedNode.detail ||
        `Linked to "${section.title}". Orbit or slice the 3D scene to inspect spatial relationships.`,
      quote: matchedNode.source.quote,
      page: matchedNode.source.page,
    };
  }

  if (scene.tier === "element-3d") {
    const spec =
      getElementByZ(scene.atomicNumber) || getElementBySymbol(scene.symbol);
    return {
      id: structId,
      title: structLabel,
      badge: `${spec?.category.replace("-", " ").toUpperCase() || "ELEMENT"} · Z=${spec?.z ?? scene.atomicNumber}`,
      tone: "normal",
      detail: spec
        ? `Atomic mass ${spec.mass} u · Electron config ${spec.electronConfig} · Lattice ${spec.latticeType.toUpperCase()} · Shells [${spec.shells.join(", ")}].`
        : "Interactive 3D orbital & atomic shell structure.",
    };
  }

  if (scene.tier === "glb-anatomy") {
    return {
      id: structId,
      title: structLabel,
      badge: "3D ANATOMICAL STRUCTURE",
      tone: "normal",
      detail: `Real segmented HuBMAP 3D mesh from "${scene.packId}". Use Isolate, Explode, X-Ray, or Slice to examine internal relationships.`,
    };
  }

  if (scene.tier === "protein-3d") {
    return {
      id: structId,
      title: structLabel,
      badge: `RCSB PDB ${scene.pdbId}`,
      tone: "normal",
      detail: `Experimental 3D biomolecular structure (${scene.pdbId}). Alpha helices (crimson), beta sheets (cyan), coils, and bound active ligands.`,
    };
  }

  const severity = paramValues.severity ?? 0.55;
  const intensity = paramValues.intensity ?? 1.0;

  if (scene.tier === "procedural-3d") {
    if (scene.blueprint === "glandular-acinus") {
      const reservePct = Math.max(12, Math.round((1 - severity * 0.78) * 100));
      return {
        id: structId,
        title: structLabel,
        badge: severity > 0.5 ? "ATROPHIC · PATHOLOGY" : "SECRETORY · NORMAL",
        tone: severity > 0.5 ? "pathology" : "normal",
        detail: `Functional acinar reserve: ${reservePct}% · Secretory flow ${(intensity * (reservePct / 100)).toFixed(2)}x.`,
      };
    }
    if (scene.blueprint === "tumor-architecture") {
      const malignant = severity >= 0.45;
      return {
        id: structId,
        title: structLabel,
        badge: malignant ? "INFILTRATIVE · PATHOLOGY" : "ENCAPSULATED · BENIGN",
        tone: malignant ? "pathology" : "normal",
        detail: malignant
          ? `Capsular invasion ${Math.round(severity * 100)}%: irregular nests breach the basement membrane.`
          : `Well-circumscribed encapsulated lesion (${Math.round(severity * 100)}%).`,
      };
    }
  }

  return {
    id: structId,
    title: structLabel,
    badge: section.kind.toUpperCase(),
    tone: "neutral",
    detail: `Active structure inside "${section.title}". Drag to orbit 360° or tap adjacent landmarks.`,
  };
}

function defaultParamsForScene(scene: LabSceneDescriptor): Record<string, number> {
  const map: Record<string, number> = {};
  if (scene.tier === "interactive-sim") {
    for (const p of scene.params) map[p.name] = p.value;
  } else if (scene.tier === "procedural-3d" && scene.params) {
    for (const p of scene.params) map[p.name] = p.value;
  } else if (scene.tier === "anatomy-rig") {
    const solved = solveAnatomyRigPose(scene.model, scene.pose || {}, scene.highlight);
    for (const p of scene.controls || solved.defaultControls) {
      map[p.name] = p.value;
    }
  } else if (scene.tier === "geometry-3d") {
    map.unfold = scene.unfold ?? 0;
  } else if (scene.tier === "physics-3d") {
    if (scene.params && scene.params.length > 0) {
      for (const p of scene.params) map[p.name] = p.value;
    } else if (scene.preset === "incline") {
      map.angle = 30;
      map.mu = 0.2;
    } else if (scene.preset === "pendulum") {
      map.length = 1.1;
      map.angle = 28;
    } else if (scene.preset === "spring") {
      map.k = 20;
      map.mass = 1.5;
    } else if (scene.preset === "projectile") {
      map.velocity = 12;
      map.angle = 48;
    } else if (scene.preset === "gradient-descent") {
      map.lr = 0.25;
    } else {
      map.leftMass = 2.0;
      map.rightMass = 2.5;
    }
  }
  return map;
}

function buildActiveControls(
  scene: LabSceneDescriptor,
  paramValues: Record<string, number>
): LabParamControl[] {
  if (scene.tier === "anatomy-rig") {
    const solved = solveAnatomyRigPose(scene.model, paramValues, scene.highlight);
    return scene.controls || solved.defaultControls;
  }
  if (scene.tier === "procedural-3d") {
    return scene.params || [];
  }
  if (scene.tier === "geometry-3d") {
    return (
      scene.params || [
        { name: "unfold", label: "Unfold 3D Net", min: 0, max: 1, step: 0.02, value: 0, unit: "" },
      ]
    );
  }
  if (scene.tier === "physics-3d") {
    if (scene.params && scene.params.length > 0) return scene.params;
    if (scene.preset === "incline") {
      return [
        { name: "angle", label: "Ramp Angle θ", min: 10, max: 55, step: 1, value: 30, unit: "°" },
        { name: "mu", label: "Friction Coefficient μ", min: 0, max: 0.7, step: 0.05, value: 0.2, unit: "" },
      ];
    }
    if (scene.preset === "pendulum") {
      return [
        { name: "length", label: "String Length L", min: 0.5, max: 2.2, step: 0.1, value: 1.1, unit: "m" },
        { name: "angle", label: "Release Angle θ₀", min: 10, max: 55, step: 2, value: 28, unit: "°" },
      ];
    }
    if (scene.preset === "spring") {
      return [
        { name: "k", label: "Spring Stiffness k", min: 6, max: 45, step: 1, value: 20, unit: " N/m" },
        { name: "mass", label: "Hanging Mass m", min: 0.5, max: 4, step: 0.1, value: 1.5, unit: " kg" },
      ];
    }
    if (scene.preset === "projectile") {
      return [
        { name: "velocity", label: "Launch Speed v₀", min: 6, max: 20, step: 0.5, value: 12, unit: " m/s" },
        { name: "angle", label: "Launch Angle θ", min: 15, max: 75, step: 1, value: 48, unit: "°" },
      ];
    }
    if (scene.preset === "gradient-descent") {
      return [
        { name: "lr", label: "Learning Rate η", min: 0.05, max: 0.9, step: 0.05, value: 0.25, unit: "" },
      ];
    }
    return [
      { name: "leftMass", label: "Left Load", min: 0.5, max: 5, step: 0.5, value: 2, unit: " kg" },
      { name: "rightMass", label: "Right Load", min: 0.5, max: 5, step: 0.5, value: 2.5, unit: " kg" },
    ];
  }
  return [];
}

function getSceneContentKey(scene: LabSceneDescriptor): string {
  if (scene.tier === "glb-anatomy") return `glb:${scene.packId}:${scene.glbUrl}`;
  if (scene.tier === "molecule-3d") return `mol:${scene.compoundName}`;
  if (scene.tier === "element-3d") return `el:${scene.atomicNumber}:${scene.symbol}`;
  if (scene.tier === "protein-3d") return `prot:${scene.pdbId}:${scene.query || ""}`;
  if (scene.tier === "anatomy-rig") return `rig:${scene.model}`;
  if (scene.tier === "procedural-3d") return `proc:${scene.blueprint}:${scene.fxy || ""}`;
  if (scene.tier === "geometry-3d") return `geom:${scene.shape}`;
  if (scene.tier === "physics-3d") return `phys:${scene.preset}`;
  return `${scene.tier}:${scene.title}`;
}

export const LabScene3D = forwardRef<LabScene3DHandle, LabScene3DProps>(
  function LabScene3D(
    {
      scene,
      section,
      activeNodeId = null,
      focused3dId = null,
      timelineFraction = 0.5,
      language = "en",
      onSelectStructure,
      onNavigateToPage,
      className,
    },
    ref
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const threeSceneRef = useRef<THREE.Scene | null>(null);
    const contentGroupRef = useRef<THREE.Group | null>(null);
    const floorGroupRef = useRef<THREE.Group | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);

    const pickablesRef = useRef<THREE.Object3D[]>([]);
    const anchorsRef = useRef<LabelAnchor[]>([]);
    const animateHookRef = useRef<(tSec: number) => void>(() => {});
    const activeBuiltRef = useRef<BuiltSceneResult | null>(null);
    const organCtrlRef = useRef<LoadedOrganController | null>(null);
    const cachedMolRef = useRef<Molecule3DResponse | null>(null);
    const cachedProtRef = useRef<Protein3DResponse | null>(null);

    const labelBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
    const leaderLineRefs = useRef<Map<string, SVGLineElement>>(new Map());
    const leaderDotRefs = useRef<Map<string, SVGCircleElement>>(new Map());

    const is3DTier = scene.tier !== "interactive-sim" && scene.tier !== "none";
    const sceneKey = getSceneContentKey(scene);

    const [camPreset, setCamPreset] = useState<LabCameraPreset>(
      is3DTier && scene.cam ? scene.cam : "iso"
    );
    const camPresetRef = useRef<LabCameraPreset>(camPreset);
    camPresetRef.current = camPreset;
    const lastFramedKeyRef = useRef<string | null>(null);
    const onSelectStructureRef = useRef(onSelectStructure);
    onSelectStructureRef.current = onSelectStructure;
    const [selectedStruct, setSelectedStruct] = useState<{ id: string; label: string } | null>(null);
    const [webglFailed, setWebglFailed] = useState(false);
    const [assetLoading, setAssetLoading] = useState(false);
    const [loadProgressPct, setLoadProgressPct] = useState<number | null>(null);
    const [assetError, setAssetError] = useState<string | null>(null);

    // Interactive 3D inspection state
    const [explodeAmount, setExplodeAmount] = useState(0);
    const [xrayOpacity, setXrayOpacity] = useState(1.0);
    const [clipAxis, setClipAxis] = useState<"none" | "x" | "y" | "z">("none");
    const [clipOffset, setClipOffset] = useState(0.15);
    const [isolatedId, setIsolatedId] = useState<string | null>(null);
    const [showPartsDrawer, setShowPartsDrawer] = useState(false);
    const [organPartsList, setOrganPartsList] = useState<Array<{ id: string; name: string }>>([]);
    const [labelItems, setLabelItems] = useState<Array<{ id: string; label: string; tone: LessonTone }>>([]);

    const [elementMode, setElementMode] = useState<"bohr" | "orbitals" | "lattice">(
      scene.tier === "element-3d" && scene.mode ? scene.mode : "bohr"
    );
    const [molStyle, setMolStyle] = useState<"ball-and-stick" | "space-filling" | "wireframe">(
      scene.tier === "molecule-3d" && scene.style ? scene.style : "ball-and-stick"
    );
    const [molMeta, setMolMeta] = useState<{ formula: string; molarMass: number; cid: number } | null>(null);
    const [protColorMode, setProtColorMode] = useState<"structure" | "chain">(
      scene.tier === "protein-3d" && scene.colorMode ? scene.colorMode : "structure"
    );
    const [protMeta, setProtMeta] = useState<{ pdbId: string; chains: number; title: string } | null>(null);

    const initialParams = useMemo(() => defaultParamsForScene(scene), [scene]);
    const [prevSceneKey, setPrevSceneKey] = useState(sceneKey);
    const [paramValues, setParamValues] = useState<Record<string, number>>(initialParams);

    if (sceneKey !== prevSceneKey) {
      setPrevSceneKey(sceneKey);
      setParamValues(initialParams);
      setSelectedStruct(null);
      setWebglFailed(false);
      setAssetError(null);
      setAssetLoading(false);
      setLoadProgressPct(null);
      setExplodeAmount(scene.tier === "glb-anatomy" ? scene.defaultExplode ?? 0 : 0);
      setXrayOpacity(1.0);
      setClipAxis(scene.tier === "glb-anatomy" ? scene.defaultClipAxis ?? "none" : "none");
      setClipOffset(0.15);
      setIsolatedId(null);
      setShowPartsDrawer(false);
      setOrganPartsList([]);
      setMolMeta(null);
      setProtMeta(null);
      if (is3DTier && scene.cam) setCamPreset(scene.cam);
      if (scene.tier === "element-3d") setElementMode(scene.mode || "bohr");
      if (scene.tier === "molecule-3d") setMolStyle(scene.style || "ball-and-stick");
      if (scene.tier === "protein-3d") setProtColorMode(scene.colorMode || "structure");
    }

    const handleParamChange = useCallback((name: string, val: number) => {
      setParamValues((prev) => ({ ...prev, [name]: val }));
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        captureSnapshotDataUrl: () => {
          if (rendererRef.current) {
            try {
              return rendererRef.current.domElement.toDataURL("image/webp", 0.92);
            } catch {
              return null;
            }
          }
          return null;
        },
        captureFrameCanvas: () => rendererRef.current?.domElement || null,
      }),
      []
    );

    const activeControls = useMemo(
      () => buildActiveControls(scene, paramValues),
      [scene, paramValues]
    );

    // =========================================================================
    // EFFECT 1: PERSISTENT WEBGL RENDERER + PMREM STUDIO ENV (Mounted Once!)
    // =========================================================================
    useEffect(() => {
      if (!is3DTier) return;
      const container = mountRef.current;
      if (!container) return;

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: typeof window !== "undefined" ? window.devicePixelRatio < 2 : true,
          alpha: true,
          powerPreference: "default",
          preserveDrawingBuffer: true,
        });
      } catch {
        queueMicrotask(() => setWebglFailed(true));
        return;
      }

      configureStudioRenderer(renderer);
      const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      renderer.setPixelRatio(dpr);
      renderer.setSize(Math.max(240, container.clientWidth), Math.max(180, container.clientHeight));
      container.innerHTML = "";
      container.appendChild(renderer.domElement);
      rendererRef.current = renderer;

      const threeScene = new THREE.Scene();
      const envTex = createStudioEnvironment(renderer);
      threeScene.environment = envTex;
      threeSceneRef.current = threeScene;

      const camera = new THREE.PerspectiveCamera(
        38,
        Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
        0.05,
        40
      );
      camera.position.set(1.85, 1.05, 2.05);
      cameraRef.current = camera;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enablePan = false;
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controlsRef.current = controls;

      const { lights, floor } = createStudioLightingAndFloor();
      threeScene.add(lights, floor);
      floorGroupRef.current = floor;

      const contentGroup = new THREE.Group();
      threeScene.add(contentGroup);
      contentGroupRef.current = contentGroup;

      let downX = 0;
      let downY = 0;
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();

      const onPointerDown = (e: PointerEvent) => {
        downX = e.clientX;
        downY = e.clientY;
      };
      const onPointerUp = (e: PointerEvent) => {
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(pickablesRef.current, false);
        if (hits.length > 0) {
          const { id, label } = hits[0].object.userData as { id?: string; label?: string };
          if (id) {
            const cleanLabel = label || id;
            setSelectedStruct({ id, label: cleanLabel });
            onSelectStructureRef.current?.(id, cleanLabel);
          }
        }
      };

      renderer.domElement.addEventListener("pointerdown", onPointerDown);
      renderer.domElement.addEventListener("pointerup", onPointerUp);

      const resizeObs = new ResizeObserver(() => {
        if (!container) return;
        const w = Math.max(200, container.clientWidth);
        const h = Math.max(160, container.clientHeight);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      });
      resizeObs.observe(container);

      let rafId = 0;
      const startTime = performance.now();
      const animate = () => {
        rafId = requestAnimationFrame(animate);
        const tSec = (performance.now() - startTime) / 1000;
        animateHookRef.current(tSec);
        controls.update();
        renderer.render(threeScene, camera);

        const vw = Math.max(240, container.clientWidth);
        const vh = Math.max(180, container.clientHeight);
        const rawAnchors = anchorsRef.current.map((lbl) => {
          const proj = lbl.worldPos.clone().project(camera);
          return {
            id: lbl.id,
            label: lbl.label,
            tone: lbl.tone,
            ax: (proj.x * 0.5 + 0.5) * vw,
            ay: (-proj.y * 0.5 + 0.5) * vh,
            visible: proj.z < 1 && proj.z > -1,
          };
        });

        const solved = solveLabelLayout(rawAnchors, vw, vh);
        for (const s of solved) {
          const btn = labelBtnRefs.current.get(s.id);
          if (btn) {
            btn.style.left = `${s.px.toFixed(1)}px`;
            btn.style.top = `${s.py.toFixed(1)}px`;
            btn.style.opacity = s.visible ? "1" : "0";
            btn.style.pointerEvents = s.visible ? "auto" : "none";
          }
          const line = leaderLineRefs.current.get(s.id);
          const dot = leaderDotRefs.current.get(s.id);
          if (line && dot) {
            const showLeader = s.visible && s.leaderDist > 18;
            line.style.opacity = showLeader ? "0.75" : "0";
            dot.style.opacity = s.visible ? "0.9" : "0";
            if (s.visible) {
              dot.setAttribute("cx", s.ax.toFixed(1));
              dot.setAttribute("cy", s.ay.toFixed(1));
              line.setAttribute("x1", s.ax.toFixed(1));
              line.setAttribute("y1", s.ay.toFixed(1));
              line.setAttribute("x2", s.px.toFixed(1));
              line.setAttribute("y2", s.py.toFixed(1));
            }
          }
        }
      };
      rafId = requestAnimationFrame(animate);

      return () => {
        cancelAnimationFrame(rafId);
        resizeObs.disconnect();
        renderer.domElement.removeEventListener("pointerdown", onPointerDown);
        renderer.domElement.removeEventListener("pointerup", onPointerUp);
        controls.dispose();
        activeBuiltRef.current?.dispose();
        organCtrlRef.current?.dispose();
        envTex.dispose();
        renderer.dispose();
        rendererRef.current = null;
        threeSceneRef.current = null;
        contentGroupRef.current = null;
        lastFramedKeyRef.current = null;
      };
    }, [is3DTier]);

    // =========================================================================
    // EFFECT 2: POPULATE / UPDATE CONTENT GROUP (Zero WebGL Re-Creation!)
    // =========================================================================
    const syncBuiltResult = useCallback(
      (built: BuiltSceneResult, reframe = true) => {
        const content = contentGroupRef.current;
        const cam = cameraRef.current;
        const ctrl = controlsRef.current;
        if (!content || !cam || !ctrl) return;

        activeBuiltRef.current?.dispose();
        organCtrlRef.current?.dispose();
        organCtrlRef.current = null;
        content.clear();

        activeBuiltRef.current = built;
        content.add(built.root);
        pickablesRef.current = built.pickables;
        anchorsRef.current = built.anchors;
        animateHookRef.current = built.animate;
        setLabelItems(
          built.anchors.map((a) => ({ id: a.id, label: a.label, tone: a.tone }))
        );

        if (reframe) {
          frameObjectToCamera(
            built.root,
            cam,
            ctrl,
            camPresetRef.current,
            floorGroupRef.current || undefined
          );
          lastFramedKeyRef.current = sceneKey;
        }
      },
      [sceneKey]
    );

    // 2A. Async real network tiers: glb-anatomy, molecule-3d, protein-3d
    useEffect(() => {
      if (!is3DTier) return;
      if (
        scene.tier !== "glb-anatomy" &&
        scene.tier !== "molecule-3d" &&
        scene.tier !== "protein-3d"
      ) {
        return;
      }

      let cancelled = false;
      const content = contentGroupRef.current;
      const cam = cameraRef.current;
      const ctrl = controlsRef.current;
      if (!content || !cam || !ctrl) return;

      activeBuiltRef.current?.dispose();
      organCtrlRef.current?.dispose();
      activeBuiltRef.current = null;
      organCtrlRef.current = null;
      content.clear();
      pickablesRef.current = [];
      anchorsRef.current = [];
      setLabelItems([]);
      setAssetError(null);

      if (scene.tier === "glb-anatomy") {
        setAssetLoading(true);
        setLoadProgressPct(0);
        loadRealOrganGlb({
          url: scene.glbUrl,
          packId: scene.packId,
          title: scene.title,
          highlightMeshes: scene.highlightMeshes,
          explicitLabels: scene.labels,
          language,
          onProgress: (pct) => {
            if (!cancelled) setLoadProgressPct(pct);
          },
        })
          .then((organCtrl) => {
            if (cancelled) {
              organCtrl.dispose();
              return;
            }
            organCtrlRef.current = organCtrl;
            content.add(organCtrl.root);
            pickablesRef.current = organCtrl.pickables;
            anchorsRef.current = organCtrl.anchors;
            animateHookRef.current = () => {};
            setOrganPartsList(organCtrl.parts.map((p) => ({ id: p.id, name: p.name })));
            setLabelItems(organCtrl.anchors.map((a) => ({ id: a.id, label: a.label, tone: a.tone })));
            frameObjectToCamera(
              organCtrl.root,
              cam,
              ctrl,
              camPresetRef.current,
              floorGroupRef.current || undefined
            );
            lastFramedKeyRef.current = sceneKey;
            setAssetLoading(false);
            setLoadProgressPct(null);
          })
          .catch(() => {
            if (cancelled) return;
            setAssetLoading(false);
            setLoadProgressPct(null);
            setAssetError(`Could not load 3D organ mesh (${scene.packId}). Check connection or retry.`);
          });
      } else if (scene.tier === "molecule-3d") {
        setAssetLoading(true);
        cachedMolRef.current = null;
        fetch(`/api/whiteboard/molecule-3d?name=${encodeURIComponent(scene.compoundName)}`)
          .then(async (res) => {
            if (!res.ok) throw new Error("Molecule lookup failed");
            return (await res.json()) as Molecule3DResponse;
          })
          .then((mol) => {
            if (cancelled || !mol.atoms?.length) return;
            cachedMolRef.current = mol;
            setMolMeta({ formula: mol.formula, molarMass: mol.molarMass, cid: mol.cid });
            syncBuiltResult(buildMolecule3D({ mol, style: molStyle }), true);
            setAssetLoading(false);
          })
          .catch(() => {
            if (cancelled) return;
            setAssetLoading(false);
            setAssetError(`Could not load 3D conformer for "${scene.compoundName}".`);
          });
      } else if (scene.tier === "protein-3d") {
        setAssetLoading(true);
        cachedProtRef.current = null;
        const qs = scene.pdbId
          ? `pdb=${encodeURIComponent(scene.pdbId)}`
          : `query=${encodeURIComponent(scene.query || scene.title)}`;
        fetch(`/api/whiteboard/protein-3d?${qs}`)
          .then(async (res) => {
            if (!res.ok) throw new Error("Protein lookup failed");
            return (await res.json()) as Protein3DResponse;
          })
          .then((prot) => {
            if (cancelled || !prot.chains?.length) return;
            cachedProtRef.current = prot;
            setProtMeta({ pdbId: prot.pdbId, chains: prot.chains.length, title: prot.title });
            syncBuiltResult(buildProtein3D({ protein: prot, colorMode: protColorMode }), true);
            setAssetLoading(false);
          })
          .catch(() => {
            if (cancelled) return;
            setAssetLoading(false);
            setAssetError(`Could not load RCSB 3D protein structure (${scene.pdbId || scene.query}).`);
          });
      }

      return () => {
        cancelled = true;
      };
      // Only re-fetch network 3D asset when sceneKey changes!
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sceneKey, is3DTier]);

    // Re-style cached molecule instantly without re-fetching PubChem
    useEffect(() => {
      if (scene.tier !== "molecule-3d" || !cachedMolRef.current) return;
      syncBuiltResult(buildMolecule3D({ mol: cachedMolRef.current, style: molStyle }), false);
    }, [scene.tier, molStyle, syncBuiltResult]);

    // Re-color cached protein instantly without re-fetching RCSB PDB
    useEffect(() => {
      if (scene.tier !== "protein-3d" || !cachedProtRef.current) return;
      syncBuiltResult(buildProtein3D({ protein: cachedProtRef.current, colorMode: protColorMode }), false);
    }, [scene.tier, protColorMode, syncBuiltResult]);

    // 2B. Synchronous procedural / element / stem / rig / observatory builders
    useEffect(() => {
      if (!is3DTier) return;
      if (
        scene.tier === "glb-anatomy" ||
        scene.tier === "molecule-3d" ||
        scene.tier === "protein-3d"
      ) {
        return;
      }

      let built: BuiltSceneResult | null = null;
      if (scene.tier === "element-3d") {
        built = buildElement3D({
          atomicNumber: scene.atomicNumber,
          symbol: scene.symbol,
          mode: elementMode,
        });
      } else if (scene.tier === "anatomy-rig") {
        built = buildArticulatedAnatomyRig({
          model: scene.model,
          pose: paramValues,
          highlight: scene.highlight,
          selectedStructId: selectedStruct?.id ?? null,
        });
      } else if (scene.tier === "procedural-3d") {
        built = buildOrganicProceduralScene({
          blueprint: scene.blueprint,
          intensity: paramValues.intensity ?? 1.0,
          severity: paramValues.severity ?? 0.55,
          fxy: scene.fxy,
        });
      } else if (scene.tier === "geometry-3d") {
        built = buildGeometry3D({
          shape: scene.shape,
          unfold: paramValues.unfold ?? scene.unfold ?? 0,
        });
      } else if (scene.tier === "physics-3d") {
        built = buildPhysics3D({
          preset: scene.preset,
          values: paramValues,
        });
      } else if (scene.tier === "smart-diagram-3d") {
        built = buildSmartConceptObservatory({
          section,
          activeNodeId,
          selectedStructId: selectedStruct?.id ?? null,
        });
      }

      if (built) {
        if ("labels" in scene && scene.labels && scene.labels.length > 0 && scene.tier !== "anatomy-rig") {
          for (const lm of scene.labels) {
            if (!built.anchors.some((a) => a.id === lm.id)) {
              built.anchors.push({
                id: lm.id,
                label: language === "ar" && lm.labelAr ? lm.labelAr : lm.label,
                tone: lm.tone || "neutral",
                worldPos: new THREE.Vector3(...(lm.pos || [0, 0.45, 0.25])),
              });
            }
          }
        }
        syncBuiltResult(built, lastFramedKeyRef.current !== sceneKey);
      }
    }, [
      is3DTier,
      sceneKey,
      scene,
      elementMode,
      paramValues,
      section,
      activeNodeId,
      selectedStruct?.id,
      language,
      syncBuiltResult,
    ]);

    // =========================================================================
    // EFFECT 3: LIVE IN-PLACE INSPECTOR UPDATES (Explode, X-Ray, Slice, Isolate, Highlight)
    // =========================================================================
    useEffect(() => {
      const org = organCtrlRef.current;
      const protBuilt = scene.tier === "protein-3d" ? activeBuiltRef.current : null;

      if (org) {
        org.setExplode(explodeAmount);
        org.setXrayOpacity(xrayOpacity, isolatedId);
        org.setClipPlane(clipAxis, clipOffset);
        org.setHighlightedPart(selectedStruct?.id ?? focused3dId ?? null);
      } else if (protBuilt) {
        protBuilt.setExplode?.(explodeAmount);
        protBuilt.setXrayOpacity?.(xrayOpacity, isolatedId);
        protBuilt.setClipPlane?.(clipAxis, clipOffset);
      }
    }, [
      scene.tier,
      explodeAmount,
      xrayOpacity,
      clipAxis,
      clipOffset,
      isolatedId,
      selectedStruct?.id,
      focused3dId,
    ]);

    const handlePresetClick = (preset: LabCameraPreset) => {
      setCamPreset(preset);
      const targetObj = organCtrlRef.current?.root || activeBuiltRef.current?.root;
      if (targetObj && cameraRef.current && controlsRef.current) {
        frameObjectToCamera(
          targetObj,
          cameraRef.current,
          controlsRef.current,
          preset,
          floorGroupRef.current || undefined
        );
      }
    };

    const selectedId = selectedStruct?.id ?? null;

    const inspectorInfo = useMemo(() => {
      if (!selectedStruct) return null;
      return buildStructureInsight(
        selectedStruct.id,
        selectedStruct.label,
        scene,
        section,
        paramValues
      );
    }, [selectedStruct, scene, section, paramValues]);

    if (scene.tier === "none") return null;

    if (scene.tier === "interactive-sim") {
      return (
        <div
          style={{ isolation: "isolate" }}
          className={cn(
            "h-full w-full overflow-hidden rounded-[14px] border-2 border-[#18181B] bg-[#FCFBF8]",
            className
          )}
        >
          <InteractiveSimChart
            scene={scene}
            paramValues={paramValues}
            onParamChange={handleParamChange}
            onResetParams={() => setParamValues(initialParams)}
          />
        </div>
      );
    }

    const supportsCutAndExplode = scene.tier === "glb-anatomy" || scene.tier === "protein-3d";

    return (
      <div
        style={{ isolation: "isolate" }}
        className={cn(
          "relative flex flex-col h-full w-full overflow-hidden rounded-[14px] border-2 border-[#18181B] bg-[#09090B] text-white shadow-[0_6px_24px_rgba(15,14,16,0.18)]",
          className
        )}
      >
        {/* Top 3D Lab Toolbar */}
        <div className="z-20 flex flex-wrap items-center justify-between gap-2 rounded-t-[12px] border-b border-white/12 bg-[#09090B] px-3 py-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            {scene.tier === "element-3d" ? (
              <Atom className="size-3.5 text-[#ff4c00] shrink-0" />
            ) : scene.tier === "protein-3d" ? (
              <Dna className="size-3.5 text-[#ff4c00] shrink-0" />
            ) : (
              <Box className="size-3.5 text-[#ff4c00] shrink-0" />
            )}
            <span className="truncate font-sans text-[11px] font-black text-white">
              {scene.title}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {scene.tier === "element-3d" && (
              <div className="flex items-center gap-0.5 rounded-full bg-white/10 p-0.5 mr-1">
                {(["bohr", "orbitals", "lattice"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setElementMode(m)}
                    className={cn(
                      "cursor-pointer rounded-full px-2 py-0.5 font-mono text-[9px] font-black uppercase transition-colors",
                      elementMode === m
                        ? "bg-sky-500 text-slate-950"
                        : "text-zinc-200 hover:bg-white/15"
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}

            {scene.tier === "molecule-3d" && (
              <div className="flex items-center gap-0.5 rounded-full bg-white/10 p-0.5 mr-1">
                {(
                  [
                    { id: "ball-and-stick", label: "Ball" },
                    { id: "space-filling", label: "VdW" },
                    { id: "wireframe", label: "Wire" },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setMolStyle(s.id)}
                    className={cn(
                      "cursor-pointer rounded-full px-2 py-0.5 font-mono text-[9px] font-black uppercase transition-colors",
                      molStyle === s.id
                        ? "bg-sky-500 text-slate-950"
                        : "text-zinc-200 hover:bg-white/15"
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            {scene.tier === "protein-3d" && (
              <div className="flex items-center gap-0.5 rounded-full bg-white/10 p-0.5 mr-1">
                {(["structure", "chain"] as const).map((cm) => (
                  <button
                    key={cm}
                    type="button"
                    onClick={() => setProtColorMode(cm)}
                    className={cn(
                      "cursor-pointer rounded-full px-2 py-0.5 font-mono text-[9px] font-black uppercase transition-colors",
                      protColorMode === cm
                        ? "bg-sky-500 text-slate-950"
                        : "text-zinc-200 hover:bg-white/15"
                    )}
                  >
                    {cm}
                  </button>
                ))}
              </div>
            )}

            {(["iso", "front", "side", "top"] as LabCameraPreset[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => handlePresetClick(p)}
                className={cn(
                  "cursor-pointer rounded-full px-2 py-0.5 font-mono text-[9px] font-black uppercase transition-colors",
                  camPreset === p
                    ? "bg-[#ff4c00] text-[#0f0e10]"
                    : "bg-white/10 text-zinc-200 hover:bg-white/20"
                )}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        {/* 3D Studio Canvas + SVG Leader Lines + Collision-Free Pins + Inspector */}
        <div
          className="relative flex-1 min-h-[200px] w-full overflow-hidden bg-[#09090B]"
          style={{
            backgroundImage:
              "radial-gradient(rgba(255, 255, 255, 0.16) 1.1px, transparent 1.1px)",
            backgroundSize: "22px 22px",
          }}
        >
          {webglFailed ? (
            <div className="flex flex-col items-center justify-center h-full gap-2 p-4 text-center text-xs text-zinc-300">
              <Layers className="size-7 text-[#ff4c00]" />
              <div className="font-bold text-white">{scene.title}</div>
              <p className="text-[11px] text-zinc-400">
                Interactive 3D fallback active — tap a structure below to inspect.
              </p>
              <div className="flex flex-wrap justify-center gap-1.5 mt-1">
                {labelItems.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      setSelectedStruct({ id: l.id, label: l.label });
                      onSelectStructure?.(l.id, l.label);
                    }}
                    className={cn(
                      "cursor-pointer rounded-full border px-2.5 py-0.5 text-[10px] font-bold",
                      getToneBadgeClass(l.tone, selectedId === l.id)
                    )}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div
                ref={mountRef}
                className="size-full cursor-grab active:cursor-grabbing"
              />

              {/* Crisp SVG Leader Lines from exact 3D Anchor Dots to Non-Overlapping Label Pills */}
              <svg className="pointer-events-none absolute inset-0 z-10 size-full overflow-visible">
                {labelItems.map((lbl) => (
                  <g key={lbl.id}>
                    <line
                      ref={(el) => {
                        if (el) leaderLineRefs.current.set(lbl.id, el);
                        else leaderLineRefs.current.delete(lbl.id);
                      }}
                      stroke={lbl.tone === "pathology" ? "#f87171" : "#38bdf8"}
                      strokeWidth="1.25"
                      strokeDasharray="3 2.5"
                      opacity="0"
                    />
                    <circle
                      ref={(el) => {
                        if (el) leaderDotRefs.current.set(lbl.id, el);
                        else leaderDotRefs.current.delete(lbl.id);
                      }}
                      r="3.2"
                      fill={lbl.tone === "pathology" ? "#ef4444" : "#38bdf8"}
                      stroke="#09090B"
                      strokeWidth="1.2"
                      opacity="0"
                    />
                  </g>
                ))}
              </svg>

              {assetLoading && (
                <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#09090B]/65">
                  <div className="flex items-center gap-2 rounded-full border border-white/20 bg-[#0D0D10] px-3.5 py-1.5 text-[11px] font-bold text-white shadow-lg">
                    <Loader2 className="size-3.5 animate-spin text-[#ff4c00]" />
                    <span>
                      Loading real 3D model
                      {loadProgressPct !== null ? ` (${loadProgressPct}%)` : "..."}
                    </span>
                  </div>
                </div>
              )}

              {assetError && !assetLoading && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-[#09090B]/88 p-4 text-center">
                  <Layers className="size-6 text-[#ff4c00]" />
                  <p className="max-w-xs text-[11px] font-medium text-zinc-300">
                    {assetError}
                  </p>
                </div>
              )}

              {/* Anatomical & Structural Controls Bar (Explode, Cross-Section Slice, X-Ray, Parts) */}
              {supportsCutAndExplode && !assetLoading && !assetError && (
                <div className="absolute top-2 right-2.5 z-20 flex flex-col items-end gap-1.5">
                  <div className="flex flex-wrap items-center justify-end gap-2 rounded-xl border border-white/15 bg-[#09090B]/92 px-2.5 py-1.5 text-[9.5px] font-mono text-zinc-200 shadow-lg">
                    <label className="flex items-center gap-1.5">
                      <span className="text-zinc-400">Explode</span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={explodeAmount}
                        onChange={(e) => setExplodeAmount(Number(e.target.value))}
                        aria-label="Explode anatomy parts"
                        className="h-1 w-14 cursor-pointer accent-[#ff4c00]"
                      />
                    </label>
                    <label className="flex items-center gap-1.5">
                      <span className="text-zinc-400">X-Ray</span>
                      <input
                        type="range"
                        min={0.12}
                        max={1}
                        step={0.05}
                        value={xrayOpacity}
                        onChange={(e) => setXrayOpacity(Number(e.target.value))}
                        aria-label="X-Ray opacity"
                        className="h-1 w-14 cursor-pointer accent-[#38bdf8]"
                      />
                    </label>
                    <div className="flex items-center gap-0.5 border-l border-white/15 pl-1.5">
                      <Scissors className="size-2.5 text-[#ff4c00] mr-0.5" />
                      {(["none", "x", "y", "z"] as const).map((ax) => (
                        <button
                          key={ax}
                          type="button"
                          onClick={() => setClipAxis(ax)}
                          className={cn(
                            "cursor-pointer rounded px-1.5 py-0.5 text-[8.5px] font-black uppercase",
                            clipAxis === ax
                              ? "bg-[#ff4c00] text-slate-950"
                              : "bg-white/10 text-zinc-300 hover:bg-white/20"
                          )}
                        >
                          {ax === "none" ? "Cut Off" : ax}
                        </button>
                      ))}
                    </div>
                    {organPartsList.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setShowPartsDrawer((v) => !v)}
                        className={cn(
                          "cursor-pointer flex items-center gap-1 rounded px-1.5 py-0.5 text-[8.5px] font-black uppercase border",
                          showPartsDrawer
                            ? "border-[#ff4c00] bg-[#ff4c00]/25 text-orange-200"
                            : "border-white/15 bg-white/10 text-zinc-200"
                        )}
                      >
                        <ListTree className="size-2.5" />
                        <span>Parts ({organPartsList.length})</span>
                      </button>
                    )}
                  </div>

                  {clipAxis !== "none" && (
                    <div className="flex items-center gap-2 rounded-full border border-[#ff4c00]/40 bg-[#09090B]/92 px-2.5 py-1 text-[9.5px] font-mono text-orange-200">
                      <span>Slice {clipAxis.toUpperCase()}</span>
                      <input
                        type="range"
                        min={-0.95}
                        max={0.95}
                        step={0.05}
                        value={clipOffset}
                        onChange={(e) => setClipOffset(Number(e.target.value))}
                        aria-label="Slice depth"
                        className="h-1 w-24 cursor-pointer accent-[#ff4c00]"
                      />
                    </div>
                  )}

                  {showPartsDrawer && organPartsList.length > 0 && (
                    <div className="max-h-44 w-56 overflow-y-auto rounded-xl border border-white/20 bg-[#0D0D10]/95 p-2 text-[10px] shadow-2xl space-y-1">
                      <div className="flex items-center justify-between font-mono text-[8.5px] font-black uppercase text-zinc-400 px-1 pb-1 border-b border-white/10">
                        <span>Anatomical Meshes</span>
                        {isolatedId && (
                          <button
                            type="button"
                            onClick={() => setIsolatedId(null)}
                            className="cursor-pointer text-[#ff4c00] hover:underline"
                          >
                            Show All
                          </button>
                        )}
                      </div>
                      {organPartsList.map((part) => (
                        <div key={part.id} className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStruct({ id: part.id, label: part.name });
                              onSelectStructure?.(part.id, part.name);
                            }}
                            className={cn(
                              "cursor-pointer truncate flex-1 text-left rounded px-1.5 py-0.5 hover:bg-white/10",
                              selectedId === part.id ? "text-[#ff4c00] font-bold" : "text-zinc-200"
                            )}
                          >
                            {part.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsolatedId((cur) => (cur === part.id ? null : part.id))}
                            title="Isolate part"
                            className={cn(
                              "cursor-pointer rounded p-0.5 text-[8.5px]",
                              isolatedId === part.id
                                ? "bg-sky-500 text-slate-950"
                                : "bg-white/10 text-zinc-300 hover:bg-white/20"
                            )}
                          >
                            <Focus className="size-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Scientific Metadata Badges (Element / Molecule / Protein / Attribution) */}
              {scene.tier === "element-3d" && (
                <div className="pointer-events-none absolute top-2 left-2.5 z-10 rounded-full border border-sky-400/35 bg-[#09090B]/90 px-2.5 py-0.5 font-mono text-[9.5px] font-bold text-sky-200">
                  {(() => {
                    const spec = getElementByZ(scene.atomicNumber);
                    return spec
                      ? `${spec.symbol} · Z=${spec.z} · ${spec.mass} u · ${spec.electronConfig}`
                      : `Z=${scene.atomicNumber}`;
                  })()}
                </div>
              )}

              {scene.tier === "molecule-3d" && molMeta && (
                <div className="pointer-events-none absolute top-2 left-2.5 z-10 rounded-full border border-sky-400/35 bg-[#09090B]/90 px-2.5 py-0.5 font-mono text-[9.5px] font-bold text-sky-200">
                  {molMeta.formula} · {molMeta.molarMass} g/mol · CID {molMeta.cid}
                </div>
              )}

              {scene.tier === "protein-3d" && protMeta && (
                <div className="pointer-events-none absolute top-2 left-2.5 z-10 rounded-full border border-emerald-400/35 bg-[#09090B]/90 px-2.5 py-0.5 font-mono text-[9.5px] font-bold text-emerald-200">
                  PDB {protMeta.pdbId} · {protMeta.chains} Chains
                </div>
              )}

              {scene.tier === "glb-anatomy" && scene.attribution && (
                <div className="pointer-events-none absolute bottom-2 right-2.5 rounded-full border border-white/12 bg-[#09090B]/85 px-2 py-0.5 font-mono text-[8.5px] text-zinc-400">
                  {scene.attribution}
                </div>
              )}

              {/* Collision-Free DOM Label Pins */}
              {labelItems.map((lbl) => (
                <button
                  key={lbl.id}
                  ref={(el) => {
                    if (el) labelBtnRefs.current.set(lbl.id, el);
                    else labelBtnRefs.current.delete(lbl.id);
                  }}
                  type="button"
                  dir="auto"
                  onClick={() => {
                    setSelectedStruct({ id: lbl.id, label: lbl.label });
                    onSelectStructure?.(lbl.id, lbl.label);
                  }}
                  style={{ left: "50%", top: "50%", transform: "translate(-50%, -50%)" }}
                  className={cn(
                    "lab-label absolute z-10 max-w-[206px] truncate cursor-pointer rounded-full border px-2.5 py-0.5 font-sans text-[10px] font-bold shadow-sm transition-transform",
                    getToneBadgeClass(lbl.tone, selectedId === lbl.id)
                  )}
                  title={lbl.label}
                >
                  {lbl.label}
                </button>
              ))}

              {/* In-Viewport High-Contrast Clinical / Structural Inspector Card */}
              {inspectorInfo && (
                <div className="absolute inset-x-2.5 bottom-8 z-30 rounded-xl border border-white/20 bg-[#0D0D0F]/96 p-2.5 text-white shadow-xl">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[8.5px] font-black uppercase",
                            inspectorInfo.tone === "pathology"
                              ? "bg-red-500/25 text-red-200 border border-red-400/40"
                              : inspectorInfo.tone === "normal"
                              ? "bg-sky-500/25 text-sky-200 border border-sky-400/40"
                              : "bg-white/15 text-zinc-200 border border-white/20"
                          )}
                        >
                          <Sparkles className="size-2.5" />
                          {inspectorInfo.badge}
                        </span>
                        {supportsCutAndExplode && (
                          <button
                            type="button"
                            onClick={() =>
                              setIsolatedId((cur) =>
                                cur === inspectorInfo.id ? null : inspectorInfo.id
                              )
                            }
                            className={cn(
                              "cursor-pointer inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] font-black uppercase",
                              isolatedId === inspectorInfo.id
                                ? "border-sky-400 bg-sky-500 text-slate-950"
                                : "border-white/25 bg-white/10 text-zinc-200 hover:bg-white/20"
                            )}
                          >
                            <Focus className="size-2.5" />
                            <span>
                              {isolatedId === inspectorInfo.id ? "Show All" : "Isolate"}
                            </span>
                          </button>
                        )}
                        {inspectorInfo.page && (
                          <button
                            type="button"
                            onClick={() => onNavigateToPage?.(inspectorInfo.page!)}
                            className="cursor-pointer inline-flex items-center gap-1 rounded-full border border-[#ff4c00]/60 bg-[#ff4c00]/20 px-1.5 py-0.5 font-mono text-[8.5px] font-black text-orange-200 hover:bg-[#ff4c00] hover:text-white transition-colors"
                          >
                            <BookOpen className="size-2.5" />
                            <span>p.{inspectorInfo.page}</span>
                          </button>
                        )}
                      </div>
                      <h4 dir="auto" className="text-[12px] font-black leading-snug text-white">
                        {inspectorInfo.title}
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedStruct(null)}
                      className="cursor-pointer rounded-full p-1 text-zinc-300 hover:bg-white/15 hover:text-white shrink-0"
                      aria-label="Close structure inspector"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                  <p dir="auto" className="mt-1 text-[10.5px] leading-relaxed text-zinc-200">
                    {inspectorInfo.detail}
                  </p>
                  {inspectorInfo.quote && (
                    <p
                      dir="auto"
                      className="mt-1 border-l-2 border-[#ff4c00] pl-2 text-[10px] italic text-zinc-300 line-clamp-2"
                    >
                      &ldquo;{inspectorInfo.quote}&rdquo;
                    </p>
                  )}
                </div>
              )}

              <div className="pointer-events-none absolute bottom-2 left-2.5 flex items-center gap-1.5 rounded-full border border-white/12 bg-[#09090B]/90 px-2 py-0.5 font-mono text-[9px] text-zinc-200">
                <RotateCw className="size-2.5 text-[#ff4c00]" />
                <span>Drag to orbit · Scroll to zoom · Tap structure</span>
              </div>

              {scene.tier === "anatomy-rig" && (
                <div className="pointer-events-none absolute bottom-2 right-2.5 flex items-center gap-1 rounded-full border border-sky-400/40 bg-[#09090B]/90 px-2 py-0.5 font-mono text-[9.5px] font-black text-sky-300">
                  <Eye className="size-2.5" />
                  <span>{solveAnatomyRigPose(scene.model, paramValues).angleDeg}°</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Interactive Parameter Sliders */}
        {activeControls.length > 0 && (
          <div className="z-20 rounded-b-[12px] overflow-hidden text-[#18181B]">
            <SimSliderBar
              controls={activeControls}
              values={paramValues}
              onChange={handleParamChange}
              note={
                scene.tier === "procedural-3d"
                  ? scene.statusNote ||
                    `Live 3D simulation (${Math.round(timelineFraction * 100)}% step progress)`
                  : scene.tier === "geometry-3d"
                  ? "Drag Unfold 3D Net slider (0% solid → 100% flat 2D net)"
                  : scene.tier === "physics-3d"
                  ? "Real-time physics kinematics & vector solver"
                  : "Live pose & tension computed deterministically"
              }
            />
          </div>
        )}
      </div>
    );
  }
);
