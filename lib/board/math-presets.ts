import {
  ANATOMY_RIG_MODELS,
  AnatomyRigModelId,
  LabSceneDescriptor,
  LessonSection,
  PROCEDURAL_3D_BLUEPRINTS,
  Procedural3DBlueprintId,
} from "@/types/lesson-board";
import {
  ANATOMY_PACK_CATALOG,
  buildPackUrl,
  matchReal3DAsset,
} from "./anatomy-registry";

// =============================================================================
// SAFE DETERMINISTIC MATH EXPRESSION COMPILER (Zero eval / Zero Function)
// =============================================================================

type Token =
  | { type: "num"; value: number }
  | { type: "id"; value: string }
  | { type: "op"; value: "+" | "-" | "*" | "/" | "^" }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "comma" };

const MATH_CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  PI: Math.PI,
  e: Math.E,
  E: Math.E,
};

const MATH_FUNCS: Record<string, (...args: number[]) => number> = {
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: (x) => Math.asin(Math.max(-1, Math.min(1, x))),
  acos: (x) => Math.acos(Math.max(-1, Math.min(1, x))),
  atan: (x) => Math.atan(x),
  sinh: (x) => Math.sinh(x),
  cosh: (x) => Math.cosh(x),
  tanh: (x) => Math.tanh(x),
  exp: (x) => Math.exp(Math.max(-40, Math.min(40, x))),
  log: (x) => Math.log(Math.max(1e-9, x)),
  ln: (x) => Math.log(Math.max(1e-9, x)),
  log10: (x) => Math.log10(Math.max(1e-9, x)),
  sqrt: (x) => Math.sqrt(Math.max(0, x)),
  abs: (x) => Math.abs(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  min: (...a) => Math.min(...a),
  max: (...a) => Math.max(...a),
  pow: (a, b) => Math.pow(a, b),
  clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
  sigmoid: (x) => 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, x)))),
};

export type CompiledMathFn = (vars: Record<string, number>) => number;

function tokenizeMath(raw: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = raw.trim();

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = "";
      let dotCount = 0;
      while (i < s.length && (/[0-9]/.test(s[i]) || (s[i] === "." && dotCount === 0))) {
        if (s[i] === ".") dotCount++;
        numStr += s[i++];
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) throw new Error(`Invalid number "${numStr}"`);
      tokens.push({ type: "num", value });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = "";
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) {
        id += s[i++];
      }
      tokens.push({ type: "id", value: id });
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "^") {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
      continue;
    }
    throw new Error(`Unsupported character "${ch}" in math expression`);
  }
  return tokens;
}

/**
 * Compiles an algebraic expression string (e.g. "vmax * x / (km + x)") into a safe
 * deterministic evaluator function. Supports implicit multiplication (e.g. "2x").
 */
export function compileMathExpr(expr: string): CompiledMathFn {
  const normalized = expr.replace(/\*\*/g, "^").trim();
  if (!normalized || normalized.length > 420) {
    throw new Error("Math expression is empty or too long.");
  }

  const rawTokens = tokenizeMath(normalized);
  // Insert implicit '*' between (num | rparen | non-func id) and (id | lparen | num)
  const tokens: Token[] = [];
  for (let i = 0; i < rawTokens.length; i++) {
    const cur = rawTokens[i];
    const prev = tokens[tokens.length - 1];
    if (prev) {
      const prevCanEndValue =
        prev.type === "num" ||
        prev.type === "rparen" ||
        (prev.type === "id" && !(prev.value in MATH_FUNCS && cur.type === "lparen"));
      const curCanStartValue =
        cur.type === "num" || cur.type === "id" || cur.type === "lparen";
      if (prevCanEndValue && curCanStartValue) {
        tokens.push({ type: "op", value: "*" });
      }
    }
    tokens.push(cur);
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): CompiledMathFn {
    let left = parseTerm();
    while (peek()?.type === "op" && (peek() as { value: string }).value.match(/^[+-]$/)) {
      const op = (consume() as { value: "+" | "-" }).value;
      const right = parseTerm();
      const prevLeft = left;
      left =
        op === "+"
          ? (v) => prevLeft(v) + right(v)
          : (v) => prevLeft(v) - right(v);
    }
    return left;
  }

  function parseTerm(): CompiledMathFn {
    let left = parsePower();
    while (peek()?.type === "op" && (peek() as { value: string }).value.match(/^[*/]$/)) {
      const op = (consume() as { value: "*" | "/" }).value;
      const right = parsePower();
      const prevLeft = left;
      left =
        op === "*"
          ? (v) => prevLeft(v) * right(v)
          : (v) => {
              const denom = right(v);
              return Math.abs(denom) < 1e-9 ? prevLeft(v) / (denom >= 0 ? 1e-9 : -1e-9) : prevLeft(v) / denom;
            };
    }
    return left;
  }

  function parsePower(): CompiledMathFn {
    const base = parseUnary();
    if (peek()?.type === "op" && (peek() as { value: string }).value === "^") {
      consume();
      const exp = parsePower();
      return (v) => Math.pow(base(v), exp(v));
    }
    return base;
  }

  function parseUnary(): CompiledMathFn {
    const tok = peek();
    if (tok?.type === "op" && (tok.value === "+" || tok.value === "-")) {
      consume();
      const inner = parseUnary();
      return tok.value === "-" ? (v) => -inner(v) : inner;
    }
    return parsePrimary();
  }

  function parsePrimary(): CompiledMathFn {
    const tok = peek();
    if (!tok) throw new Error("Unexpected end of math expression.");

    if (tok.type === "num") {
      consume();
      const val = tok.value;
      return () => val;
    }

    if (tok.type === "lparen") {
      consume();
      const inner = parseExpression();
      if (peek()?.type !== "rparen") {
        throw new Error("Missing closing parenthesis in math expression.");
      }
      consume();
      return inner;
    }

    if (tok.type === "id") {
      consume();
      const name = tok.value;
      if (peek()?.type === "lparen") {
        consume(); // '('
        const args: CompiledMathFn[] = [];
        if (peek()?.type !== "rparen") {
          args.push(parseExpression());
          while (peek()?.type === "comma") {
            consume();
            args.push(parseExpression());
          }
        }
        if (peek()?.type !== "rparen") {
          throw new Error(`Missing ')' after function ${name}(...)`);
        }
        consume();
        const fn = MATH_FUNCS[name.toLowerCase()];
        if (!fn) throw new Error(`Unknown math function "${name}"`);
        return (v) => fn(...args.map((a) => a(v)));
      }
      if (name in MATH_CONSTANTS) {
        const c = MATH_CONSTANTS[name];
        return () => c;
      }
      return (v) => {
        const val = v[name] ?? v[name.toLowerCase()];
        return typeof val === "number" && Number.isFinite(val) ? val : 0;
      };
    }

    throw new Error(`Unexpected token in math expression: ${JSON.stringify(tok)}`);
  }

  const ast = parseExpression();
  if (pos < tokens.length) {
    throw new Error("Trailing tokens in math expression.");
  }

  return (vars) => {
    const out = ast(vars);
    return Number.isFinite(out) ? out : 0;
  };
}

export function isValidMathExpr(
  expr: string,
  sampleVars: Record<string, number> = { x: 1, y: 1 }
): boolean {
  try {
    const fn = compileMathExpr(expr);
    const val = fn(sampleVars);
    return Number.isFinite(val);
  } catch {
    return false;
  }
}

export function evalMathExprSafe(
  expr: string,
  vars: Record<string, number>,
  fallback = 0
): number {
  try {
    const fn = compileMathExpr(expr);
    const val = fn(vars);
    return Number.isFinite(val) ? val : fallback;
  } catch {
    return fallback;
  }
}

// =============================================================================
// CANONICAL CLINICAL & SCIENTIFIC LAB PRESETS (Zero-Failure Guarantees)
// =============================================================================

export type SimPresetScene = Extract<LabSceneDescriptor, { tier: "interactive-sim" }>;

export const CANONICAL_SIM_PRESETS: Record<string, SimPresetScene> = {
  frank_starling: {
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
    readoutLabel: "Peak SV computed live from preload & contractility",
  },
  michaelis_menten: {
    tier: "interactive-sim",
    presetId: "michaelis_menten",
    title: "Enzyme / Clearance Saturation Kinetics",
    xLabel: "Substrate / Drug [S] (μM)",
    yLabel: "Reaction Velocity V (μmol/min)",
    xRange: [0, 100],
    yRange: [0, 120],
    curves: [
      { fx: "vmax * x / (km + x)", label: "Reaction Velocity V", color: "#2563EB" },
      { fx: "vmax / 2", label: "Half-Max (Vmax / 2)", color: "#DC2626" },
    ],
    params: [
      { name: "vmax", label: "Vmax (Max Capacity)", min: 30, max: 115, step: 5, value: 95, unit: "U" },
      { name: "km", label: "Km (Affinity Constant)", min: 5, max: 60, step: 1, value: 20, unit: "μM" },
    ],
    readoutLabel: "Zero-order saturation occurs when [S] >> Km",
  },
  dose_response: {
    tier: "interactive-sim",
    presetId: "dose_response",
    title: "Pharmacodynamic Dose-Response (Hill Curve)",
    xLabel: "Agonist Dose (mg)",
    yLabel: "Receptor Response (%)",
    xRange: [0, 100],
    yRange: [0, 110],
    curves: [
      { fx: "emax * (x^n) / (ec50^n + x^n)", label: "Patient Response", color: "#2563EB" },
      { fx: "100 * (x^1.5) / (25^1.5 + x^1.5)", label: "Normal Reference", color: "#94A3B8" },
    ],
    params: [
      { name: "emax", label: "Emax (Efficacy)", min: 40, max: 100, step: 5, value: 100, unit: "%" },
      { name: "ec50", label: "EC50 (Potency Shift)", min: 8, max: 70, step: 2, value: 25, unit: "mg" },
      { name: "n", label: "Hill Slope", min: 0.8, max: 3.0, step: 0.1, value: 1.5, unit: "" },
    ],
    readoutLabel: "Competitive antagonists shift EC50 right; noncompetitive drop Emax",
  },
  oxyhemoglobin: {
    tier: "interactive-sim",
    presetId: "oxyhemoglobin",
    title: "Oxyhemoglobin Dissociation (Bohr Shift)",
    xLabel: "PaO2 (mmHg)",
    yLabel: "SaO2 (%)",
    xRange: [0, 100],
    yRange: [0, 105],
    curves: [
      { fx: "100 * (x^2.7) / (p50^2.7 + x^2.7)", label: "Active O2 Saturation", color: "#DC2626" },
      { fx: "100 * (x^2.7) / (27^2.7 + x^2.7)", label: "Normal (pH 7.4, 37°C)", color: "#2563EB" },
    ],
    params: [
      { name: "p50", label: "P50 (Right Shift = O2 Unload)", min: 18, max: 42, step: 1, value: 27, unit: "mmHg" },
    ],
    readoutLabel: "Acidosis, fever, and 2,3-BPG raise P50 to offload O2 to tissues",
  },
  pk_washout: {
    tier: "interactive-sim",
    presetId: "pk_washout",
    title: "First-Order Drug Elimination",
    xLabel: "Time (hours)",
    yLabel: "Plasma Concentration (mg/L)",
    xRange: [0, 24],
    yRange: [0, 110],
    curves: [
      { fx: "c0 * exp(-0.693 * x / thalf)", label: "Plasma [Drug]", color: "#2563EB" },
      { fx: "mec", label: "Min Effective Threshold", color: "#16A34A" },
    ],
    params: [
      { name: "c0", label: "Initial Dose C0", min: 30, max: 100, step: 5, value: 85, unit: "mg/L" },
      { name: "thalf", label: "Half-Life (t½)", min: 1.5, max: 12, step: 0.5, value: 4.5, unit: "h" },
      { name: "mec", label: "Therapeutic Floor", min: 10, max: 40, step: 2, value: 20, unit: "mg/L" },
    ],
    readoutLabel: "Steady state / clearance takes ~4–5 half-lives",
  },
  action_potential: {
    tier: "interactive-sim",
    presetId: "action_potential",
    title: "Membrane Action Potential Dynamics",
    xLabel: "Time (ms)",
    yLabel: "Membrane Potential (mV)",
    xRange: [0, 10],
    yRange: [-95, 50],
    curves: [
      {
        fx: "-70 + amp * exp(-((x - 2.2)^2) / (0.35 * width)) - hyper * exp(-((x - 4.4)^2) / 1.2)",
        label: "Vm(t) Potential",
        color: "#2563EB",
      },
      { fx: "-55", label: "Threshold (-55 mV)", color: "#DC2626" },
    ],
    params: [
      { name: "amp", label: "Na+ Depolarization Drive", min: 40, max: 115, step: 5, value: 105, unit: "mV" },
      { name: "width", label: "Channel Open Duration", min: 0.5, max: 2.5, step: 0.1, value: 1.0, unit: "×" },
      { name: "hyper", label: "K+ Hyperpolarization", min: 0, max: 22, step: 2, value: 14, unit: "mV" },
    ],
    readoutLabel: "All-or-nothing spike triggered once Vm crosses -55 mV",
  },
  ecg_lead_ii: {
    tier: "interactive-sim",
    presetId: "ecg_lead_ii",
    title: "Parametric 12-Lead II ECG Waveform Simulator",
    xLabel: "Time (seconds, 25 mm/s rhythm sweep)",
    yLabel: "Amplitude (mV)",
    xRange: [0, 0.85],
    yRange: [-0.6, 1.4],
    curves: [
      {
        fx: "pAmp * exp(-((x - 0.18)^2) / 0.0008) - qAmp * exp(-((x - 0.34)^2) / 0.00018) + rAmp * exp(-((x - 0.37)^2) / 0.00022) - sAmp * exp(-((x - 0.40)^2) / 0.00025) + stShift * sigmoid(45 * (x - 0.41)) * sigmoid(35 * (0.56 - x)) + tAmp * exp(-((x - 0.60)^2) / 0.0022)",
        label: "Active Patient Lead II",
        color: "#DC2626",
      },
      {
        fx: "0.14 * exp(-((x - 0.18)^2) / 0.0008) - 0.10 * exp(-((x - 0.34)^2) / 0.00018) + 1.00 * exp(-((x - 0.37)^2) / 0.00022) - 0.22 * exp(-((x - 0.40)^2) / 0.00025) + 0.30 * exp(-((x - 0.60)^2) / 0.0022)",
        label: "Normal Sinus Rhythm",
        color: "#94A3B8",
      },
    ],
    params: [
      { name: "stShift", label: "ST Elevation / Depression", min: -0.4, max: 0.6, step: 0.05, value: 0.0, unit: "mV" },
      { name: "rAmp", label: "QRS (R-Wave) Voltage", min: 0.35, max: 1.35, step: 0.05, value: 1.0, unit: "mV" },
      { name: "tAmp", label: "T-Wave Amplitude", min: -0.45, max: 0.75, step: 0.05, value: 0.3, unit: "mV" },
      { name: "pAmp", label: "P-Wave (0 = AFib)", min: 0.0, max: 0.35, step: 0.02, value: 0.14, unit: "mV" },
      { name: "qAmp", label: "Q-Wave Depth", min: 0.0, max: 0.4, step: 0.02, value: 0.1, unit: "mV" },
      { name: "sAmp", label: "S-Wave Depth", min: 0.05, max: 0.45, step: 0.02, value: 0.22, unit: "mV" },
    ],
    readoutLabel: "Adjust ST shift (STEMI/ischemia), P-wave (AFib), or T-wave (hyperkalemia)",
  },
};

const SIM_KEYWORDS: Array<{ presetId: keyof typeof CANONICAL_SIM_PRESETS; re: RegExp }> = [
  { presetId: "ecg_lead_ii", re: /\b(ecg|ekg|stemi|nstemi|qrs|st.?elevation|st.?depression|arrhythmia|afib|atrial fibrillation|hyperkalemia|hyperacute t|t.?wave inversion|p.?qrs.?t|sinus rhythm)\b|تخطيط القلب|رسم القلب/i },
  { presetId: "frank_starling", re: /\b(frank.?starling|stroke volume|cardiac output curve|preload curve|contractility curve|inotropy curve)\b/i },
  { presetId: "michaelis_menten", re: /\b(michaelis|menten|vmax|km|enzyme kinetics|saturation curve)\b/i },
  { presetId: "dose_response", re: /\b(dose.?response|ec50|emax|potency curve|efficacy curve)\b/i },
  { presetId: "oxyhemoglobin", re: /\b(bohr shift|oxyhemoglobin dissociation|oxygen dissociation curve|sao2 curve|p50 shift)\b/i },
  { presetId: "pk_washout", re: /\b(half.?life elimination|first.?order elimination|plasma clearance curve|washout curve)\b/i },
  { presetId: "action_potential", re: /\b(nernst equation|membrane potential curve|action potential curve)\b/i },
];

export function isKnownAnatomyModel(id: string): id is AnatomyRigModelId {
  return (ANATOMY_RIG_MODELS as readonly string[]).includes(id);
}

export function isKnownProceduralBlueprint(id: string): id is Procedural3DBlueprintId {
  return (PROCEDURAL_3D_BLUEPRINTS as readonly string[]).includes(id);
}

const VALID_GEOMETRY_SHAPES = new Set([
  "cube",
  "prism",
  "pyramid",
  "cylinder",
  "cone",
  "octahedron",
  "dodecahedron",
]);

const VALID_PHYSICS_PRESETS = new Set([
  "incline",
  "forces",
  "pendulum",
  "spring",
  "projectile",
  "lever",
  "gradient-descent",
]);

/**
 * Resolves a section to a REAL 3D scientific/anatomical/STEM scene or simulation curve.
 * Never fabricates primitive sphere/cube/cylinder fallbacks (`anatomy-rig`, `procedural-3d`,
 * or `smart-diagram-3d`); returns `{ tier: "none" }` when no authentic 3D model or curve applies.
 */
export function resolveGuaranteedLabScene(
  section: Pick<LessonSection, "id" | "title" | "kind" | "nodes" | "labScene">,
  lessonTitle = ""
): LabSceneDescriptor {
  const sectionCorpus = [
    section.title,
    ...section.nodes.map((n) => `${n.text} ${n.detail || ""}`),
  ].join(" ");
  const fullCorpus = `${lessonTitle} ${sectionCorpus}`;

  // 1. Validate caller-provided authentic high-tier labScene if present.
  // Legacy primitive tiers ("anatomy-rig", "procedural-3d", "smart-diagram-3d") are never returned;
  // they fall through to real asset matching or clean 2D-only ("none").
  const candidate = section.labScene;
  if (candidate) {
    if (candidate.tier === "glb-anatomy") {
      if (candidate.glbUrl) return candidate;
      const spec = ANATOMY_PACK_CATALOG.find((p) => p.id === candidate.packId);
      const url = spec
        ? buildPackUrl(spec.glbFile, spec.id, spec.hasBuiltinHubmap)
        : candidate.packId
        ? buildPackUrl(`${candidate.packId}.glb`, candidate.packId, false)
        : null;
      if (url) {
        return {
          ...candidate,
          glbUrl: url,
          highlightMeshes: candidate.highlightMeshes || spec?.defaultMeshes,
          attribution: candidate.attribution || spec?.attribution,
        };
      }
    }
    if (candidate.tier === "molecule-3d" && candidate.compoundName) {
      return candidate;
    }
    if (
      candidate.tier === "element-3d" &&
      Number.isInteger(candidate.atomicNumber) &&
      candidate.atomicNumber >= 1 &&
      candidate.atomicNumber <= 118
    ) {
      return candidate;
    }
    if (
      candidate.tier === "protein-3d" &&
      (candidate.pdbId || candidate.query)
    ) {
      return candidate;
    }
    if (
      candidate.tier === "geometry-3d" &&
      VALID_GEOMETRY_SHAPES.has(candidate.shape)
    ) {
      return candidate;
    }
    if (
      candidate.tier === "physics-3d" &&
      VALID_PHYSICS_PRESETS.has(candidate.preset)
    ) {
      return candidate;
    }
    if (candidate.tier === "interactive-sim") {
      const sampleVars: Record<string, number> = { x: 10 };
      for (const p of candidate.params || []) {
        sampleVars[p.name] = p.value;
      }
      const validCurves = (candidate.curves || []).filter((c) =>
        isValidMathExpr(c.fx, sampleVars)
      );
      if (validCurves.length > 0 && (candidate.params?.length ?? 0) > 0) {
        return { ...candidate, curves: validCurves };
      }
      if (candidate.presetId && CANONICAL_SIM_PRESETS[candidate.presetId]) {
        return CANONICAL_SIM_PRESETS[candidate.presetId];
      }
    }
    if (candidate.tier === "none") {
      return candidate;
    }
  }

  // 2. Quantitative physiology/PK curve simulators when explicitly teaching curve dynamics
  for (const sim of SIM_KEYWORDS) {
    if (sim.re.test(sectionCorpus) || sim.re.test(fullCorpus)) {
      return CANONICAL_SIM_PRESETS[sim.presetId];
    }
  }

  // 3. Real 3D Asset Registry (PubChem molecules, 47+ RCSB PDB proteins, 118 elements, 35+ HuBMAP/CDN GLBs, STEM 3D labs)
  const sectionRealAsset = matchReal3DAsset(
    sectionCorpus,
    section.title,
    section.nodes
  );
  if (sectionRealAsset) {
    return sectionRealAsset;
  }
  const fullRealAsset = matchReal3DAsset(
    fullCorpus,
    section.title,
    section.nodes
  );
  if (fullRealAsset) {
    return fullRealAsset;
  }

  // 4. Never invent cube/sphere/cylinder placeholders when no real 3D model matches
  return {
    tier: "none",
    title: section.title,
    reason: "Focused 2D whiteboard view — no primitive 3D placeholder shown.",
  };
}
