import { afterEach, describe, expect, it } from "vitest";
import { matchReal3DAsset } from "../anatomy-registry";
import { resolveGuaranteedLabScene } from "../math-presets";
import { sanitizeBoardOps } from "../validate";
import { layoutBoardOps } from "../ops-layout";
import type { LessonSection } from "@/types/lesson-board";

describe("Real 3D asset registry & rich 2D ops validation", () => {
  const originalBase = process.env.NEXT_PUBLIC_3D_ASSETS_BASE_URL;

  afterEach(() => {
    if (originalBase === undefined) {
      delete process.env.NEXT_PUBLIC_3D_ASSETS_BASE_URL;
    } else {
      process.env.NEXT_PUBLIC_3D_ASSETS_BASE_URL = originalBase;
    }
  });

  it("resolves PubChem molecules AND real HuBMAP GLB organs out-of-the-box without requiring CDN env", () => {
    delete process.env.NEXT_PUBLIC_3D_ASSETS_BASE_URL;
    const drug = matchReal3DAsset("Aspirin inhibits COX-1 and COX-2 platelets", "Pharmacology");
    expect(drug?.tier).toBe("molecule-3d");
    if (drug?.tier === "molecule-3d") {
      expect(drug.compoundName).toBe("aspirin");
    }

    const heart = matchReal3DAsset("Left ventricular myocardium", "Cardiac Anatomy");
    expect(heart?.tier).toBe("glb-anatomy");
    if (heart?.tier === "glb-anatomy") {
      expect(heart.packId).toBe("heart");
      expect(heart.glbUrl).toBe("/api/whiteboard/model-3d?pack=heart");
    }

    const mouth = matchReal3DAsset("Oral cavity, palate, and tongue papillae", "Oral Anatomy");
    expect(mouth?.tier).toBe("glb-anatomy");
    if (mouth?.tier === "glb-anatomy") {
      expect(mouth.packId).toBe("mouth");
      expect(mouth.glbUrl).toBe("/api/whiteboard/model-3d?pack=mouth");
    }

    const disc = matchReal3DAsset("Intervertebral disc herniation of nucleus pulposus", "Spine");
    expect(disc?.tier).toBe("glb-anatomy");
    if (disc?.tier === "glb-anatomy") {
      expect(disc.packId).toBe("intervertebral-disk");
      expect(disc.glbUrl).toBe("/api/whiteboard/model-3d?pack=intervertebral-disk");
    }
  });

  it("never falls back to primitive rigs for skull/skeleton without GLB CDN, and upgrades to glb-anatomy when CDN env is set", () => {
    delete process.env.NEXT_PUBLIC_3D_ASSETS_BASE_URL;
    const skullSection: LessonSection = {
      id: "sec-skull",
      title: "Cranium & TMJ Mandible",
      kind: "concept",
      nodes: [
        { id: "sk1", text: "Temporomandibular joint and mandible hinge", kind: "structure", tone: "normal", source: { page: 1, quote: "Mandible articulates at TMJ" } },
      ],
      script: [{ id: "s-sk1", nodeId: "sk1", text: "Examine the cranium and mandible." }],
    };
    expect(resolveGuaranteedLabScene(skullSection).tier).toBe("none");

    const skeletonSection: LessonSection = {
      id: "sec-skel",
      title: "Axial Skeleton Overview",
      kind: "concept",
      nodes: [
        { id: "ax1", text: "Axial and appendicular skeletal system", kind: "structure", tone: "normal", source: { page: 2, quote: "Axial skeleton" } },
      ],
      script: [{ id: "s-ax1", nodeId: "ax1", text: "Review the full skeleton." }],
    };
    expect(resolveGuaranteedLabScene(skeletonSection).tier).toBe("none");

    process.env.NEXT_PUBLIC_3D_ASSETS_BASE_URL = "https://cdn.example.com/anatomy";
    const cdnSkull = resolveGuaranteedLabScene(skullSection);
    expect(cdnSkull.tier).toBe("glb-anatomy");
    if (cdnSkull.tier === "glb-anatomy") {
      expect(cdnSkull.packId).toBe("skull");
      expect(cdnSkull.glbUrl).toBe("https://cdn.example.com/anatomy/skull.glb");
    }

    const cdnSkel = resolveGuaranteedLabScene(skeletonSection);
    expect(cdnSkel.tier).toBe("glb-anatomy");
    if (cdnSkel.tier === "glb-anatomy") {
      expect(cdnSkel.packId).toBe("skeleton");
      expect(cdnSkel.glbUrl).toBe("https://cdn.example.com/anatomy/skeleton.glb");
    }
  });

  it("covers broad medical specialties with real RCSB PDB proteins and PubChem drugs", () => {
    const navChannel = matchReal3DAsset("Voltage-gated sodium channel depolarization in axons", "Neurophysiology");
    expect(navChannel?.tier).toBe("protein-3d");
    if (navChannel?.tier === "protein-3d") expect(navChannel.pdbId).toBe("4EKW");

    const coagulation = matchReal3DAsset("Thrombin cleaves fibrinogen in the coagulation cascade", "Hematology");
    expect(coagulation?.tier).toBe("protein-3d");
    if (coagulation?.tier === "protein-3d") expect(coagulation.pdbId).toBe("1PPB");

    const virology = matchReal3DAsset("HIV-1 protease inhibitor mechanism", "Virology");
    expect(virology?.tier).toBe("protein-3d");
    if (virology?.tier === "protein-3d") expect(virology.pdbId).toBe("1HSG");

    const betaBlocker = matchReal3DAsset("Metoprolol selectively blocks beta-1 receptors", "Cardiology Pharmacology");
    expect(betaBlocker?.tier).toBe("molecule-3d");
    if (betaBlocker?.tier === "molecule-3d") expect(betaBlocker.compoundName).toBe("metoprolol");
  });

  it("allows custom NEXT_PUBLIC_3D_ASSETS_BASE_URL to override built-in GLB organ proxy URLs", () => {
    process.env.NEXT_PUBLIC_3D_ASSETS_BASE_URL = "https://cdn.example.com/anatomy/";
    const heart = matchReal3DAsset("تشريح القلب وصمامات البطين الأيسر", "القلب");
    expect(heart?.tier).toBe("glb-anatomy");
    if (heart?.tier === "glb-anatomy") {
      expect(heart.packId).toBe("heart");
      expect(heart.glbUrl).toBe("https://cdn.example.com/anatomy/heart.glb");
    }
  });

  it("matches element-3d, protein-3d, geometry-3d, and physics-3d topics cleanly", () => {
    const elScene = matchReal3DAsset("Carbon atom 2p orbital wavefunctions", "Atomic Orbitals");
    expect(elScene?.tier).toBe("element-3d");
    if (elScene?.tier === "element-3d") {
      expect(elScene.symbol).toBe("C");
      expect(elScene.atomicNumber).toBe(6);
      expect(elScene.mode).toBe("orbitals");
    }

    const protScene = matchReal3DAsset("Hemoglobin tetramer binds heme iron", "Blood Oxygen");
    expect(protScene?.tier).toBe("protein-3d");
    if (protScene?.tier === "protein-3d") {
      expect(protScene.pdbId).toBe("1GZX");
    }

    const geomScene = matchReal3DAsset("Calculate surface area from the unfolding net of a cube", "3D Solids");
    expect(geomScene?.tier).toBe("geometry-3d");
    if (geomScene?.tier === "geometry-3d") {
      expect(geomScene.shape).toBe("cube");
    }

    const physScene = matchReal3DAsset("Free-body diagram on an inclined plane with ramp friction", "Mechanics");
    expect(physScene?.tier).toBe("physics-3d");
    if (physScene?.tier === "physics-3d") {
      expect(physScene.preset).toBe("incline");
    }
  });

  it("sanitizes function_plot, data_chart, source_figure, and target3dId links safely", () => {
    const clean = sanitizeBoardOps(
      [
        { t: "function_plot", title: "Sine", expr: "sin(x)", xRange: [0, 6.28], target3dId: "left_ventricle" },
        { t: "function_plot", title: "Broken", expr: "???invalid((" },
        { t: "data_chart", title: "Prevalence", chartType: "pie", chartItems: [{ label: "Type A", value: 70 }, { label: "Type B", value: 30 }] },
        { t: "data_chart", title: "Empty Chart", chartType: "bar", items: [{ label: "Only One", value: 10 }] },
        { t: "source_figure", caption: "Nephron filtration barrier", page: 14, callouts: ["Podocyte", "GBM"] },
      ],
      new Set([14, 15]),
      14
    );

    expect(clean[0].t).toBe("function_plot");
    if (clean[0].t === "function_plot") {
      expect(clean[0].target3dId).toBe("left_ventricle");
    }
    expect(clean[1].t).toBe("write");
    expect(clean[2].t).toBe("data_chart");
    expect(clean[3].t).toBe("bullets");
    expect(clean[4].t).toBe("source_figure");

    const section: LessonSection = {
      id: "sec-rich",
      title: "Rich Visuals",
      kind: "mechanism",
      nodes: [
        {
          id: "n1",
          text: "Filtration curve",
          kind: "step",
          tone: "normal",
          source: { page: 14, quote: "Nephron filtration barrier" },
        },
      ],
      ops: clean,
      script: [{ id: "s1", nodeId: "n1", text: "Observe the curve and proportions." }],
    };

    const layout = layoutBoardOps({
      lessonId: "rich-test",
      section,
      sectionIndex: 0,
      links: [],
    });
    expect(layout.primitives.some((p) => p.k === "stroke")).toBe(true);
    expect(layout.primitives.some((p) => p.k === "badge" && p.label === "Fig p.14")).toBe(true);
  });
});
