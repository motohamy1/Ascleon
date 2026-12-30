import { describe, expect, it } from "vitest";
import { CANONICAL_SIM_PRESETS, compileMathExpr, resolveGuaranteedLabScene } from "@/lib/board/math-presets";
import { resolveStudio3DScene } from "@/components/board/lab/InteractiveSimPanel";
import { buildSketchBoardOps } from "@/components/reader/VoiceLiveStageCard";
import { materializeArtifactFromToolCall } from "@/lib/lecturer/artifact-client";
import {
  buildDrAscleonSystemInstruction,
  LECTURER_DIRECTOR_TOOL_DECLARATIONS,
} from "@/lib/lecturer/live-director";
import { buildSpatialStageGraph } from "@/lib/lecturer/spatial-stage";
import { layoutBoardOps } from "@/lib/board/ops-layout";
import type { LessonSection } from "@/types/lesson-board";

describe("Studio Whiteboard 3D Assets & Parametric ECG Simulator", () => {
  it("evaluates ecg_lead_ii curve safely across P-QRS-T and responds to ST elevation / AFib sliders", () => {
    const ecg = CANONICAL_SIM_PRESETS.ecg_lead_ii;
    expect(ecg).toBeDefined();
    expect(ecg.tier).toBe("interactive-sim");
    const fn = compileMathExpr(ecg.curves[0].fx);
    const baseVars = Object.fromEntries(ecg.params.map((p) => [p.name, p.value]));

    const pWave = fn({ ...baseVars, x: 0.18 });
    const rPeak = fn({ ...baseVars, x: 0.37 });
    const stNormal = fn({ ...baseVars, x: 0.48 });
    const stStemi = fn({ ...baseVars, x: 0.48, stShift: 0.4 });
    const pAfib = fn({ ...baseVars, x: 0.18, pAmp: 0 });
    const tPeak = fn({ ...baseVars, x: 0.6 });

    expect(pWave).toBeGreaterThan(0.1);
    expect(rPeak).toBeGreaterThan(0.8);
    expect(tPeak).toBeGreaterThan(0.2);
    expect(stStemi - stNormal).toBeGreaterThan(0.3);
    expect(pAfib).toBeLessThan(0.02);
  });

  it("matches ECG/STEMI keywords in resolveGuaranteedLabScene", () => {
    const scene = resolveGuaranteedLabScene({
      id: "sec-ecg",
      title: "Acute Anterior STEMI ECG Findings",
      kind: "mechanism",
      nodes: [
        {
          id: "n1",
          text: "ST elevation in V1-V4",
          kind: "sign",
          tone: "pathology",
          source: { page: 1, quote: "ST elevation in V1-V4" },
        },
      ],
    });
    expect(scene.tier).toBe("interactive-sim");
    if (scene.tier === "interactive-sim") {
      expect(scene.presetId).toBe("ecg_lead_ii");
    }
  });

  it("resolves real HuBMAP GLBs, PubChem drugs, PDB proteins, and ECG sims in Studio Whiteboard", () => {
    expect(resolveStudio3DScene("ecg_lead_ii", "STEMI ECG").tier).toBe("interactive-sim");
    expect(resolveStudio3DScene("heart", "Heart Valves").tier).toBe("glb-anatomy");
    expect(resolveStudio3DScene("lungs", "Pneumonia Lobe").tier).toBe("glb-anatomy");
    expect(resolveStudio3DScene("aspirin", "Aspirin Mechanism").tier).toBe("molecule-3d");
    expect(resolveStudio3DScene("hemoglobin", "O2 Binding").tier).toBe("protein-3d");
    expect(resolveStudio3DScene("frank_starling", "Preload Curve").tier).toBe("interactive-sim");
  });
});

describe("Studio Live Sketch Board Conversion", () => {
  it("converts chain, compare, and formula LiveSketchPayloads into valid BoardOpsLayouts", () => {
    const chainOps = buildSketchBoardOps({
      id: "sk-1",
      title: "Renin-Angiotensin Chain",
      layout: "chain",
      steps: [
        { title: "Low Renal Perfusion", tone: "pathology" },
        { title: "Renin Release", tone: "normal" },
        { title: "Aldosterone Surge", tone: "pearl" },
      ],
      createdAt: 1,
    });
    const compareOps = buildSketchBoardOps({
      id: "sk-2",
      title: "STEMI vs NSTEMI",
      layout: "compare",
      steps: [
        { title: "STEMI", detail: "ST elevation", tone: "pathology" },
        { title: "NSTEMI", detail: "ST depression", tone: "normal" },
      ],
      createdAt: 2,
    });
    const formulaOps = buildSketchBoardOps({
      id: "sk-3",
      title: "Mean Arterial Pressure",
      layout: "formula",
      formula: "MAP = DBP + \\frac{1}{3}(SBP - DBP)",
      steps: [{ title: "DBP", detail: "Diastolic pressure" }],
      createdAt: 3,
    });

    for (const [idx, ops] of [chainOps, compareOps, formulaOps].entries()) {
      const section: LessonSection = {
        id: `sk-${idx}`,
        title: `Sketch ${idx}`,
        kind: "mechanism",
        nodes: [],
        script: [],
        ops,
      };
      const layout = layoutBoardOps({
        lessonId: `sk-${idx}`,
        section,
        sectionIndex: 0,
        links: [],
      });
      expect(layout.primitives.length).toBeGreaterThan(2);
    }
  });
});

describe("AI Lecturer Director & Journey Stage (No 3D inside Lecturer)", () => {
  it("keeps focus_teaching_step non-blocking, excludes 3D/interactive_sim from Lecturer tools, and supports MIX/MSA prompts", () => {
    const focusTool = LECTURER_DIRECTOR_TOOL_DECLARATIONS.find(
      (d) => d.name === "focus_teaching_step"
    );
    expect(focusTool).toBeDefined();
    expect(focusTool?.behavior).toBe("NON_BLOCKING");

    const visualTool = LECTURER_DIRECTOR_TOOL_DECLARATIONS.find(
      (d) => d.name === "present_visual_illustration"
    );
    const kindEnum = (
      visualTool?.parameters as unknown as {
        properties?: { visualKind?: { enum?: readonly string[] } };
      }
    )?.properties?.visualKind?.enum;
    expect(kindEnum).not.toContain("anatomy_3d");
    expect(kindEnum).not.toContain("interactive_sim");

    const fallbackArtifact = materializeArtifactFromToolCall("present_visual_illustration", {
      visualKind: "anatomy_3d",
      title: "STEMI Illustration",
      caption: "Converted safely away from 3D inside Lecturer.",
      pageAnchor: 3,
    });
    expect(fallbackArtifact?.kind).toBe("visual_sketch");

    const instruction = buildDrAscleonSystemInstruction({
      bookTitle: "Oxford Handbook",
      scope: { type: "range", startPage: 1, endPage: 5, topicTitle: "Acute Coronary Syndrome" },
      language: "mixed",
      arabicDialect: "msa",
      segmentsText: "--- Page 1 ---\nSTEMI shows ST elevation on ECG.",
      permissions: { syncPdfPages: true, allowAiAnnotations: true },
    });
    expect(instruction).toContain("Modern Standard Arabic");
    expect(instruction).toContain("NEVER emit filler openers");
  });

  it("passes markIdsByOpIndex onto WhiteboardNode and mounts rich StationHeader/Exhibit/Chart/Card/Quiz nodes without anatomy3d", () => {
    const graph = buildSpatialStageGraph({
      outline: [
        {
          sectionIndex: 0,
          title: "STEMI Pathophysiology",
          clinicalPhase: "mechanism",
          pageAnchor: 2,
        },
      ],
      sections: [
        {
          sectionIndex: 0,
          title: "STEMI Pathophysiology",
          clinicalPhase: "mechanism",
          pageAnchor: 2,
          status: "ready",
          narrationScript: "Plaque rupture triggers thrombosis.",
          explanationCard: {
            summary: "Acute occlusion.",
            bullets: ["ST elevation"],
            atypicalTwist: "Diabetic patients may present silently with dyspnea.",
          },
          boardOps: [
            { t: "title", text: "STEMI" },
            { t: "flow", steps: [{ label: "Plaque rupture" }, { label: "Thrombus" }] },
          ],
          layeredExhibit: {
            kind: "concept_infographic",
            title: "STEMI Visual Summary",
            callouts: [{ id: "p1", xPct: 30, yPct: 40, label: "Occlusion", tone: "pathology" }],
          },
          chartSpec: {
            chartType: "bar",
            yLabel: "Minutes",
            series: [
              { label: "Door-to-Balloon", value: 90, tone: "normal" },
              { label: "Delayed", value: 180, tone: "pathology" },
            ],
          },
          quizSpec: {
            question: "First step?",
            options: ["PCI", "Observation"],
            correctIndex: 0,
            rationale: "Reperfusion saves myocardium.",
          },
          highYieldSuggestions: [],
        },
      ],
      detourNodes: [],
      activeSectionIndex: 0,
      activeFraction: 0.5,
      activeMarkIdsByOpIndex: { 0: ["sec-0-mark-0"], 1: ["sec-0-mark-1"] },
      hideFutureAnswers: true,
      isPlaying: true,
      sessionId: null,
      allowAiAnnotations: true,
    });

    const header = graph.nodes.find((n) => n.type === "stationHeader");
    const wb = graph.nodes.find((n) => n.type === "whiteboard");
    const exhibit = graph.nodes.find((n) => n.type === "layeredExhibit");
    const chart = graph.nodes.find((n) => n.type === "infographicChart");
    const anatomy = graph.nodes.find((n) => n.type === "anatomy3d");
    const card = graph.nodes.find((n) => n.type === "explanationCard");
    const quiz = graph.nodes.find((n) => n.type === "quiz");

    expect(header).toBeDefined();
    expect(wb?.data.markIdsByOpIndex).toEqual({ 0: ["sec-0-mark-0"], 1: ["sec-0-mark-1"] });
    expect(exhibit).toBeDefined();
    expect(chart).toBeDefined();
    expect(anatomy).toBeUndefined();
    expect(card).toBeDefined();
    expect(quiz?.data.hideFutureAnswers).toBe(true);
  });
});
