"use client";

import React, { useMemo, useState } from "react";
import { Atom, Box, Dna, FlaskConical, HeartPulse, Languages, Orbit, Shapes, Sun, Moon } from "lucide-react";
import { LessonBoardPlayer } from "./LessonBoardPlayer";
import { buildEmptyLessonVoiceTrack } from "@/lib/board/mapper";
import { computeSectionCues } from "@/lib/board/validate";
import { LessonBoardData, LessonSection } from "@/types/lesson-board";
import { cn } from "@/lib/utils";

type PresetKey =
  | "heart"
  | "kidney"
  | "elements"
  | "molecule"
  | "protein"
  | "organic"
  | "stem"
  | "arabic";

const QUICK_ORGANS = [
  { id: "heart", label: "Heart GLB" },
  { id: "kidney", label: "Kidney GLB" },
  { id: "liver", label: "Liver GLB" },
  { id: "knee", label: "Knee GLB" },
  { id: "brain", label: "Brain GLB" },
] as const;

const QUICK_ELEMENTS = [
  { z: 6, symbol: "C", name: "Carbon" },
  { z: 26, symbol: "Fe", name: "Iron" },
  { z: 79, symbol: "Au", name: "Gold" },
  { z: 8, symbol: "O", name: "Oxygen" },
  { z: 92, symbol: "U", name: "Uranium" },
] as const;

function withVirtualVoice(sections: LessonSection[], language: "en" | "ar" | "mixed", id: string, title: string, objective: string): LessonBoardData {
  const voiceTrack = buildEmptyLessonVoiceTrack("Sulafat", sections.length, language);
  let totalDurationMs = 0;
  voiceTrack.sections = sections.map((sec) => {
    const cues = computeSectionCues(sec.script, 11_000);
    totalDurationMs += 11_000;
    return {
      status: "ready",
      audioDurationMs: 11_000,
      cues,
    };
  });
  voiceTrack.status = "ready";
  voiceTrack.totalDurationMs = totalDurationMs;

  return {
    id,
    bookId: "ascleon-lab",
    bookTitle: "Ascleon Interactive 2D+3D Specimen Atlas",
    scopeHash: id,
    pipelineVersion: 2,
    scope: { type: "topic", startPage: 1, endPage: 12, topicTitle: title },
    language,
    pacing: "auto",
    title,
    objective,
    sections,
    links: [
      {
        from: sections[0].nodes[0].id,
        to: sections[0].nodes[sections[0].nodes.length - 1].id,
        kind: "leads_to",
        label: "drives",
      },
    ],
    droppedFacts: [],
    status: "completed",
    activeVoiceId: "Sulafat",
    voiceTracks: { Sulafat: voiceTrack },
    createdAt: "2026-12-04T00:00:00.000Z",
    updatedAt: "2026-12-04T00:00:00.000Z",
  };
}

function buildPresetLesson(
  preset: PresetKey,
  organPack: string,
  elementZ: number
): LessonBoardData {
  if (preset === "heart" || preset === "kidney") {
    const pack = preset === "kidney" ? "kidney" : organPack;
    const isKidney = pack === "kidney";
    const isBrain = pack === "brain";
    const isLiver = pack === "liver";
    const isKnee = pack === "knee";

    const organTitle = isKidney
      ? "Renal Cortex, Medulla & Filtration"
      : isBrain
      ? "Cerebral Cortex, Cerebellum & Brainstem"
      : isLiver
      ? "Hepatic Lobes & Portal Circulation"
      : isKnee
      ? "Knee Meniscus, Femur & ACL"
      : "Cardiac Chambers, Septum & Valves";

    const sections: LessonSection[] = [
      {
        id: `sec-${pack}-1`,
        title: organTitle,
        kind: "concept",
        nodes: [
          {
            id: "n-org-1",
            text: isKidney ? "Renal Cortex Glomeruli" : isKnee ? "Anterior Cruciate Ligament" : "Left Ventricular Pump",
            detail: "Primary structural unit",
            kind: "structure",
            tone: "normal",
            source: { page: 14, quote: `${organTitle} segmented reference structure` },
          },
          {
            id: "n-org-2",
            text: isKidney ? "Medullary Pyramids & Papillae" : isKnee ? "Meniscal Load Cushion" : "Interventricular Septum",
            detail: "High-yield clinical focus",
            kind: "effect",
            tone: "pathology",
            source: { page: 15, quote: "Examine internal cross-sections via Slice or Explode" },
          },
        ],
        ops: [
          { t: "title", text: organTitle, subtitle: "REAL HUBMAP 3D ORGAN", tone: "normal" },
          {
            t: "flow",
            steps: [
              { label: isKidney ? "Cortical Filtration" : isKnee ? "Femoral Condyle" : "Atrial Filling", tone: "normal", nodeId: "n-org-1" },
              { label: isKidney ? "Medullary Gradient" : isKnee ? "ACL Restraint" : "Systolic Ejection", tone: "pathology", nodeId: "n-org-2" },
            ],
            direction: "row",
          },
          {
            t: "formula",
            tex: isKidney ? "\\mathrm{GFR} = K_f \\left[(P_{GC} - P_{BS}) - (\\pi_{GC} - \\pi_{BS})\\right]" : "\\mathrm{CO} = \\mathrm{HR} \\times \\mathrm{SV}",
            label: isKidney ? "Starling Filtration Balance" : "Cardiac Output Law",
            wash: "sky",
          },
        ],
        labScene: {
          tier: "glb-anatomy",
          title: `HuBMAP 3D Organ — ${pack.toUpperCase()}`,
          packId: pack,
          glbUrl: `/api/whiteboard/model-3d?pack=${encodeURIComponent(pack)}`,
          attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
          cam: "iso",
        },
        script: [
          { id: "sg1", nodeId: "n-org-1", text: `Inspect the real three-dimensional ${pack} specimen and drag Explode to separate its anatomical sub-meshes.` },
          { id: "sg2", nodeId: "n-org-2", text: "Enable the X, Y, or Z cross-section slicer plane to inspect internal walls without clipping." },
        ],
      },
      CANONICAL_STARLING_SECTION,
    ];

    return withVirtualVoice(
      sections,
      "en",
      `lab-${pack}`,
      `Clinical 3D Anatomy: ${pack.toUpperCase()}`,
      `Interactive segmented ${pack} specimen synchronized with deterministic physiology curves.`
    );
  }

  if (preset === "elements") {
    const elSpec = QUICK_ELEMENTS.find((e) => e.z === elementZ) || QUICK_ELEMENTS[0];
    const sections: LessonSection[] = [
      {
        id: "sec-el-1",
        title: `${elSpec.name} (${elSpec.symbol}) Atomic & Quantum Structure`,
        kind: "concept",
        nodes: [
          {
            id: "n-el-1",
            text: `Atomic Number Z=${elSpec.z} Nucleus`,
            detail: "Protons & neutrons cluster",
            kind: "structure",
            tone: "pathology",
            source: { page: 3, quote: "Nucleus holds Z protons and atomic mass nucleons" },
          },
          {
            id: "n-el-2",
            text: "Bohr Shells, Quantum Orbitals & Lattice",
            detail: "Toggle Bohr | Orbitals | Lattice",
            kind: "step",
            tone: "normal",
            source: { page: 4, quote: "Wavefunction lobes show opposing quantum phase signs" },
          },
        ],
        ops: [
          { t: "title", text: `${elSpec.name} (${elSpec.symbol}, Z=${elSpec.z})`, subtitle: "118-ELEMENT ENGINE", tone: "normal" },
          {
            t: "bullets",
            heading: "Interactive 3D Views",
            items: [
              "Bohr mode: exact concentric shell electrons + valence ring",
              "Orbitals mode: 3D s-sphere, pinched p-dumbbells & d-torus phases",
              "Lattice mode: crystallographic FCC / BCC / Diamond unit cell",
            ],
            wash: "sky",
            nodeId: "n-el-2",
          },
          { t: "formula", tex: "\\hat{H}\\Psi = E\\Psi", label: "Schrödinger Orbital Wavefunction", wash: "lilac" },
        ],
        labScene: {
          tier: "element-3d",
          title: `${elSpec.name} (${elSpec.symbol}, Z=${elSpec.z})`,
          atomicNumber: elSpec.z,
          symbol: elSpec.symbol,
          mode: "orbitals",
          cam: "iso",
        },
        script: [
          { id: "se1", nodeId: "n-el-1", text: `${elSpec.name} has atomic number ${elSpec.z} at the dense nuclear core.` },
          { id: "se2", nodeId: "n-el-2", text: "Switch between Bohr shells, quantum harmonic orbitals, and crystal lattice modes in the 3D toolbar." },
        ],
      },
    ];
    return withVirtualVoice(sections, "en", `lab-el-${elSpec.z}`, `Periodic Element: ${elSpec.name}`, "Explore all 118 periodic elements with quantum wave phases and crystal unit cells.");
  }

  if (preset === "molecule") {
    const sections: LessonSection[] = [
      {
        id: "sec-mol-1",
        title: "Aspirin (Acetylsalicylic Acid) Pharmacology",
        kind: "mechanism",
        nodes: [
          {
            id: "n-mol-1",
            text: "Acetylsalicylic Acid C₉H₈O₄",
            detail: "Real PubChem 3D conformer",
            kind: "treatment",
            tone: "normal",
            source: { page: 21, quote: "Aspirin irreversibly acetylates Ser530 in COX-1 and COX-2" },
          },
          {
            id: "n-mol-2",
            text: "Irreversible Thromboxane A₂ Blockade",
            detail: "Antiplatelet effect lasts 7–10d",
            kind: "effect",
            tone: "pathology",
            source: { page: 22, quote: "Platelets lack nuclei so COX inhibition persists for lifespan" },
          },
        ],
        ops: [
          { t: "title", text: "Aspirin 3D Conformer & COX Mechanism", subtitle: "PUBCHEM 3D CONFORMER", tone: "normal" },
          {
            t: "flow",
            steps: [
              { label: "Salicylate + Acetyl Group", tone: "normal", nodeId: "n-mol-1" },
              { label: "Ser530 Acetylation on COX-1", tone: "pathology", nodeId: "n-mol-2" },
            ],
            direction: "row",
          },
          {
            t: "term",
            term: "Explore Modes",
            definition: "Toggle Ball-and-Stick, Space-Filling (Van der Waals), and Wireframe geometry with molar mass readout.",
            wash: "mint",
            nodeId: "n-mol-1",
          },
        ],
        labScene: {
          tier: "molecule-3d",
          title: "Aspirin — Acetylsalicylic Acid (C₉H₈O₄)",
          compoundName: "aspirin",
          style: "ball-and-stick",
          cam: "iso",
        },
        script: [
          { id: "sm1", nodeId: "n-mol-1", text: "Aspirin's true three-dimensional conformer shows its aromatic benzene ring, carboxylic acid, and acetyl ester group." },
          { id: "sm2", nodeId: "n-mol-2", text: "Switch to VdW space-filling view to inspect steric fit inside the cyclooxygenase channel." },
        ],
      },
    ];
    return withVirtualVoice(sections, "en", "lab-mol", "Molecular Pharmacology: Aspirin", "Real 3D conformer geometry directly loaded from NCBI PubChem with full 118-element support.");
  }

  if (preset === "protein") {
    const sections: LessonSection[] = [
      {
        id: "sec-prot-1",
        title: "Hemoglobin Tetramer & Bound Heme Iron",
        kind: "mechanism",
        nodes: [
          {
            id: "n-pr-1",
            text: "Alpha & Beta Globin Helices (PDB 1GZX)",
            detail: "4 polypeptide subunits",
            kind: "structure",
            tone: "normal",
            source: { page: 8, quote: "Adult hemoglobin forms an alpha2-beta2 tetrameric complex" },
          },
          {
            id: "n-pr-2",
            text: "Porphyrin Heme & Fe²⁺ Core",
            detail: "Cooperative O₂ binding site",
            kind: "pearl",
            tone: "pathology",
            source: { page: 9, quote: "Ferrous iron coordinates reversibly with oxygen in T/R states" },
          },
        ],
        ops: [
          { t: "title", text: "Hemoglobin Tetramer (RCSB 1GZX)", subtitle: "REAL RCSB PDB RIBBON", tone: "normal" },
          {
            t: "compare",
            leftTitle: "T (Tense) State",
            rightTitle: "R (Relaxed) State",
            rows: [
              { left: "Low O₂ affinity", right: "High O₂ affinity (300×)" },
              { left: "Stabilized by 2,3-BPG & H⁺", right: "Stabilized by O₂ binding" },
            ],
            leftTone: "pathology",
            rightTone: "normal",
          },
        ],
        labScene: {
          tier: "protein-3d",
          title: "Human Hemoglobin Tetramer (1GZX)",
          pdbId: "1GZX",
          colorMode: "structure",
          cam: "iso",
        },
        script: [
          { id: "sp1", nodeId: "n-pr-1", text: "Real experimental X-ray crystallography coordinates render hemoglobin's four alpha-helical globin chains." },
          { id: "sp2", nodeId: "n-pr-2", text: "Switch coloring from Structure to Chain, or pull Explode to separate the four cooperative subunits." },
        ],
      },
    ];
    return withVirtualVoice(sections, "en", "lab-prot", "Structural Biology: Hemoglobin 1GZX", "Real RCSB PDB coordinates with secondary structure ribbons and heteroatom heme groups.");
  }

  if (preset === "organic") {
    const sections: LessonSection[] = [
      {
        id: "sec-org-gpcr",
        title: "7-TM GPCR Membrane Channel & Salivary Acinus",
        kind: "mechanism",
        nodes: [
          {
            id: "n-gp-1",
            text: "7-Transmembrane Alpha-Helical Bundle",
            detail: "Sculpted receptor transmembrane pore",
            kind: "structure",
            tone: "normal",
            source: { page: 31, quote: "Seven hydrophobic helices span the phospholipid bilayer" },
          },
          {
            id: "n-gp-2",
            text: "Conductance & Desensitization Control",
            detail: "Live ion flux sliders below",
            kind: "effect",
            tone: "pathology",
            source: { page: 32, quote: "Agonist binding widens the central transmembrane conductance path" },
          },
        ],
        ops: [
          { t: "title", text: "Membrane GPCR Receptor & Lipid Bilayer", subtitle: "ORGANIC PROCEDURAL 3D", tone: "normal" },
          {
            t: "bullets",
            heading: "Zero Cube/Sphere Primitives",
            items: [
              "Undulating phospholipid bilayer heads & hydrophobic tails",
              "Coiled 7-transmembrane helical receptor bundle",
              "Dynamic transmembrane ion flux controlled by conductance sliders",
            ],
            wash: "mint",
            nodeId: "n-gp-1",
          },
        ],
        labScene: {
          tier: "procedural-3d",
          title: "7-TM Receptor Membrane & Ion Flux",
          blueprint: "receptor-membrane",
          cam: "iso",
          params: [
            { name: "intensity", label: "Channel Conductance", min: 0.2, max: 2.0, step: 0.1, value: 1.1, unit: "×" },
            { name: "severity", label: "Receptor Desensitization", min: 0, max: 1, step: 0.05, value: 0.25, unit: "" },
          ],
          statusNote: "Sculpted 7-TM alpha-helical bundle in phospholipid bilayer (zero cubes)",
        },
        script: [
          { id: "so1", nodeId: "n-gp-1", text: "Observe the seven coiled transmembrane alpha helices embedded across the undulating lipid bilayer." },
          { id: "so2", nodeId: "n-gp-2", text: "Drag Conductance and Desensitization to modulate transmembrane ion flux live." },
        ],
      },
    ];
    return withVirtualVoice(sections, "en", "lab-organic", "Organic Cellular Biophysics", "Zero-cube sculpted biological structures with live biophysical sliders.");
  }

  if (preset === "stem") {
    const sections: LessonSection[] = [
      {
        id: "sec-geom",
        title: "3D Cube Net Unfolding & Surface Area",
        kind: "concept",
        nodes: [
          {
            id: "n-gm-1",
            text: "Hinged 6-Square Face Decomposition",
            detail: "SA = 6a² across unfolded 2D net",
            kind: "structure",
            tone: "normal",
            source: { page: 5, quote: "Unfolding all lateral faces onto the plane preserves total surface area" },
          },
          {
            id: "n-gm-2",
            text: "Smooth 3D↔2D Morph Transition",
            detail: "Drag Unfold 3D Net slider",
            kind: "step",
            tone: "normal",
            source: { page: 6, quote: "Six congruent squares meet orthogonally along 12 edges" },
          },
        ],
        ops: [
          { t: "title", text: "3D Hinged Net Unfolding", subtitle: "INTERACTIVE GEOMETRY 3D", tone: "normal" },
          { t: "formula", tex: "\\mathrm{SA} = 6a^2, \\qquad V = a^3", label: "Exact Surface Area & Volume", wash: "sky", nodeId: "n-gm-1" },
          {
            t: "function_plot",
            title: "Volume Growth V(a) = a^3",
            expr: "x^3",
            xRange: [0, 3],
            yRange: [0, 27],
            xLabel: "Edge a",
            yLabel: "Volume",
            highlightPoints: [{ x: 2, label: "a=2 → V=8" }],
            wash: "sand",
          },
        ],
        labScene: {
          tier: "geometry-3d",
          title: "Interactive Hinged Cube Net (Drag Unfold Slider)",
          shape: "cube",
          unfold: 0.35,
          cam: "iso",
        },
        script: [
          { id: "sgm1", nodeId: "n-gm-1", text: "Drag the Unfold 3D Net slider to smoothly hinge all six faces from a closed 3D cube to a flat 2D cross net." },
          { id: "sgm2", nodeId: "n-gm-2", text: "Compare linear side scaling with cubic volume growth plotted directly beside the geometry." },
        ],
      },
      {
        id: "sec-phys",
        title: "Inclined Plane Free-Body Forces",
        kind: "mechanism",
        nodes: [
          {
            id: "n-ph-1",
            text: "Normal Force N = mg cos θ",
            detail: "Perpendicular ramp support vector",
            kind: "cause",
            tone: "normal",
            source: { page: 10, quote: "Normal reaction balances perpendicular gravity component" },
          },
          {
            id: "n-ph-2",
            text: "Down-Slope Acceleration",
            detail: "a = g(sin θ − μ cos θ)",
            kind: "effect",
            tone: "pathology",
            source: { page: 11, quote: "Net down-slope force equals parallel weight minus kinetic friction" },
          },
        ],
        ops: [
          { t: "title", text: "Inclined Plane Kinematics", subtitle: "PHYSICS 3D LAB", tone: "normal" },
          { t: "formula", tex: "a = g(\\sin\\theta - \\mu\\cos\\theta)", label: "Net Down-Slope Acceleration", wash: "coral", nodeId: "n-ph-2" },
        ],
        labScene: {
          tier: "physics-3d",
          title: "Inclined Plane & 3D Free-Body Vectors",
          preset: "incline",
          cam: "front",
        },
        script: [
          { id: "sph1", nodeId: "n-ph-1", text: "Watch the cyan normal force and red gravity vectors adjust geometrically with ramp angle theta." },
          { id: "sph2", nodeId: "n-ph-2", text: "Increase kinetic friction mu until the net down-slope acceleration brings the mass to rest." },
        ],
      },
    ];
    return withVirtualVoice(sections, "en", "lab-stem", "3D Geometry Nets & Physics Forces", "Real-time hinged net unfolding + live free-body kinematics.");
  }

  // Arabic RTL Cardiology Lesson with real HuBMAP Heart GLB
  const sections: LessonSection[] = [
    {
      id: "sec-ar-1",
      title: "تشريح القلب والدورة الدموية",
      kind: "mechanism",
      nodes: [
        {
          id: "n-ar-1",
          text: "البطين الأيسر يضخ الدم المؤكسد",
          detail: "عبر الصمام الأورطي",
          kind: "structure",
          tone: "normal",
          source: { page: 12, quote: "ينقبض البطين الأيسر لدفع الدم عبر الشريان الأورطي" },
        },
        {
          id: "n-ar-2",
          text: "ارتفاع المقاومة الوعائية الطرفية",
          detail: "يزيد الحمل البعدي للقلب",
          kind: "effect",
          tone: "pathology",
          source: { page: 13, quote: "تضيق الشرايين يرفع الضغط الشرياني ويزيد جهد العضلة القلبية" },
        },
      ],
      ops: [
        { t: "title", text: "فسيولوجيا القلب وضغط الدم الشرياني", subtitle: "عربي RTL + 3D حقيقي", tone: "normal" },
        {
          t: "flow",
          steps: [
            { label: "امتلاء البطين الأيسر", sub: "Preload", tone: "normal", nodeId: "n-ar-1" },
            { label: "مقاومة الشرايين الأورطية", sub: "Afterload", tone: "pathology", nodeId: "n-ar-2" },
          ],
          direction: "row",
        },
        { t: "formula", tex: "\\mathrm{MAP} = \\mathrm{CO} \\times \\mathrm{TPR}", label: "متوسط الضغط الشرياني", wash: "sand" },
      ],
      labScene: {
        tier: "glb-anatomy",
        title: "نموذج ثلاثي الأبعاد حقيقي للقلب — HuBMAP",
        packId: "heart",
        glbUrl: "/api/whiteboard/model-3d?pack=heart",
        attribution: "NIH HuBMAP Human Reference Atlas (CC BY 4.0)",
        cam: "iso",
      },
      script: [
        { id: "sar1", nodeId: "n-ar-1", text: "تأمل النموذج الثلاثي الأبعاد الحقيقي للقلب مع تتبع الكتابة اليدوية العربية من اليمين إلى اليسار." },
        { id: "sar2", nodeId: "n-ar-2", text: "اضغط على أي حجرة أو استخدم شريط التفكيك لفحص البطين الأيسر والصمامات بدقة." },
      ],
    },
  ];
  return withVirtualVoice(sections, "ar", "lab-ar", "القلب وضغط الدم الشرياني", "شرح تفاعلي ثنائي الأبعاد وثلاثي الأبعاد باللغة العربية.");
}

const CANONICAL_STARLING_SECTION: LessonSection = {
  id: "sec-starling-curve",
  title: "Frank-Starling Contractility Simulator",
  kind: "mechanism",
  nodes: [
    {
      id: "n-fs-1",
      text: "Preload Increases Sarcomere Stretch",
      detail: "Boosts stroke volume output",
      kind: "cause",
      tone: "normal",
      source: { page: 16, quote: "Greater end-diastolic volume stretches ventricular fibers" },
    },
  ],
  ops: [
    { t: "title", text: "Frank-Starling Quantitative Curve", subtitle: "LIVE ENGINE SIMULATION", tone: "normal" },
    { t: "formula", tex: "\\mathrm{SV}(P) = \\mathrm{SV}_{\\max}(1 - e^{-kP}) \\cdot \\alpha_{\\text{ino}}", label: "Preload-Stroke Volume Relation", wash: "sky", nodeId: "n-fs-1" },
  ],
  labScene: {
    tier: "interactive-sim",
    presetId: "frank_starling",
    title: "Frank-Starling Cardiac Output Curve",
    xLabel: "LVEDP / Preload (mmHg)",
    yLabel: "Stroke Volume (mL)",
    xRange: [0, 28],
    yRange: [0, 140],
    curves: [
      { fx: "maxSv * (1 - exp(-k * x)) * inotropy", label: "Active Patient Curve", color: "#2563EB" },
      { fx: "110 * (1 - exp(-0.14 * x))", label: "Normal Baseline", color: "#94A3B8" },
    ],
    params: [
      { name: "inotropy", label: "Contractility (Inotropy)", min: 0.4, max: 1.5, step: 0.05, value: 1.0, unit: "×" },
      { name: "maxSv", label: "Max Stroke Volume", min: 70, max: 135, step: 5, value: 110, unit: "mL" },
      { name: "k", label: "Ventricular Compliance", min: 0.06, max: 0.24, step: 0.01, value: 0.14, unit: "" },
    ],
    readoutLabel: "Computed live — zero AI guesswork",
  },
  script: [
    { id: "sfs1", nodeId: "n-fs-1", text: "Drag Inotropy and Compliance sliders to see how contractility shifts stroke volume across preloads." },
  ],
};

const PRESET_TABS: Array<{ id: PresetKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "heart", label: "3D Organs (GLB)", icon: HeartPulse },
  { id: "elements", label: "118 Elements", icon: Atom },
  { id: "molecule", label: "3D Molecules", icon: FlaskConical },
  { id: "protein", label: "3D Proteins (PDB)", icon: Dna },
  { id: "organic", label: "Organic Cells", icon: Orbit },
  { id: "stem", label: "Geometry Nets & Physics", icon: Shapes },
  { id: "arabic", label: "Arabic RTL + 3D", icon: Languages },
];

export function WhiteboardLabShowcase({
  isAdminPreview = false,
}: {
  isAdminPreview?: boolean;
}) {
  const [preset, setPreset] = useState<PresetKey>("heart");
  const [organPack, setOrganPack] = useState<string>("heart");
  const [elementZ, setElementZ] = useState<number>(6);
  const [theme, setTheme] = useState<"paper" | "ink">("paper");
  const [isCinema, setIsCinema] = useState(false);

  const lesson = useMemo(
    () => buildPresetLesson(preset, organPack, elementZ),
    [preset, organPack, elementZ]
  );

  return (
    <div
      data-study-theme={theme}
      className="study-dotted-canvas min-h-screen pt-[88px] px-3 pb-4 sm:px-6 sm:pb-5"
    >
      <div className="mx-auto max-w-[1440px] flex flex-col gap-3">
        {isAdminPreview && (
          <div className="flex items-center justify-between rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-[11px] font-bold text-[var(--study-text)]">
            <span>Admin Preview · Hidden from public users</span>
            <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] uppercase tracking-wider text-amber-700 dark:text-amber-300">
              Locked in Production
            </span>
          </div>
        )}
        {/* Workbench Header & Preset Switchers */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[var(--study-panel-border)] bg-[var(--study-surface)] px-4 py-2.5 shadow-[var(--study-shadow)]">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-xl border border-[var(--study-panel-border)] bg-[#ff4c00] text-[#0f0e10]">
              <Box className="size-4" />
            </div>
            <div>
              <h1 className="font-sans text-sm font-black tracking-tight text-[var(--study-text)]">
                Ascleon Living Board 2D+3D Showcase
              </h1>
              <p className="font-mono text-[10px] text-[var(--study-text-muted)]">
                Real HuBMAP .glb Organs · 118 Elements · PubChem Conformers · RCSB Proteins · Hinged Nets
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {PRESET_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = preset === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPreset(tab.id)}
                  className={cn(
                    "cursor-pointer flex items-center gap-1.5 rounded-full border-[1.5px] px-3 py-1 font-mono text-[10px] font-black transition-all",
                    active
                      ? "border-[var(--study-panel-border)] bg-[#ff4c00] text-[#0f0e10] shadow-xs"
                      : "border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
                  )}
                >
                  <Icon className="size-3" />
                  <span>{tab.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setTheme((t) => (t === "paper" ? "ink" : "paper"))}
              title="Toggle Paper / Ink theme"
              className="cursor-pointer rounded-full border-[1.5px] border-[var(--study-border-strong)] bg-[var(--study-surface-muted)] p-1.5 text-[var(--study-text)] hover:bg-[var(--study-glass-hover)]"
            >
              {theme === "paper" ? <Moon className="size-3.5" /> : <Sun className="size-3.5" />}
            </button>
          </div>
        </div>

        {/* Contextual Specimen Picker for Organs & Elements */}
        {(preset === "heart" || preset === "kidney") && (
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            <span className="font-mono text-[10px] font-black uppercase text-[var(--study-text-muted)] mr-1">
              Organ Specimen:
            </span>
            {QUICK_ORGANS.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => {
                  setPreset("heart");
                  setOrganPack(o.id);
                }}
                className={cn(
                  "cursor-pointer rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold transition-colors",
                  organPack === o.id && preset === "heart"
                    ? "border-[var(--study-panel-border)] bg-[var(--study-text)] text-[var(--study-surface-solid)]"
                    : "border-[var(--study-border)] bg-[var(--study-surface)] text-[var(--study-text)] hover:border-[var(--study-panel-border)]"
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}

        {preset === "elements" && (
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            <span className="font-mono text-[10px] font-black uppercase text-[var(--study-text-muted)] mr-1">
              Quick Element:
            </span>
            {QUICK_ELEMENTS.map((el) => (
              <button
                key={el.z}
                type="button"
                onClick={() => setElementZ(el.z)}
                className={cn(
                  "cursor-pointer rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold transition-colors",
                  elementZ === el.z
                    ? "border-[var(--study-panel-border)] bg-[var(--study-text)] text-[var(--study-surface-solid)]"
                    : "border-[var(--study-border)] bg-[var(--study-surface)] text-[var(--study-text)] hover:border-[var(--study-panel-border)]"
                )}
              >
                {el.symbol} · {el.name} (Z={el.z})
              </button>
            ))}
          </div>
        )}

        {/* Live Unified 2D + 3D Lesson Board Player */}
        <div className="h-[580px] min-h-[500px]">
          <LessonBoardPlayer
            key={lesson.id}
            lesson={lesson}
            isCinema={isCinema}
            isSwitchingVoice={false}
            isGeneratingAudio={false}
            onToggleCinema={() => setIsCinema((v) => !v)}
            onRetrySectionAudio={() => {}}
            onChangeVoice={() => {}}
          />
        </div>
      </div>
    </div>
  );
}
