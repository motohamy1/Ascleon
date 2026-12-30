import { callStructuredJson } from "@/lib/whiteboard/ai-client";
import type {
  ExhibitComicPanel,
  ExhibitComicSpec,
  ExhibitInfographicNode,
  ExhibitInfographicSpec,
  ExhibitSceneIcon,
  LayeredExhibitCallout,
} from "@/types/lecturer";

const VALID_ICONS: ReadonlySet<ExhibitSceneIcon> = new Set<ExhibitSceneIcon>([
  "heart",
  "lungs",
  "brain",
  "kidney",
  "cell",
  "shield",
  "lock_key",
  "pipe",
  "scale",
  "lightning",
  "alert",
  "pill",
  "drop",
  "chart_up",
  "chart_down",
  "clock",
  "check",
  "microscope",
  "flame",
  "compass",
]);

const VALID_ICON_LIST = Array.from(VALID_ICONS);

function sanitizeIcon(raw: unknown, fallback: ExhibitSceneIcon = "compass"): ExhibitSceneIcon {
  const s = String(raw || "").trim().toLowerCase() as ExhibitSceneIcon;
  return VALID_ICONS.has(s) ? s : fallback;
}

function sanitizeTone(raw: unknown): "normal" | "pathology" | "pearl" {
  return raw === "pathology" || raw === "pearl" ? raw : "normal";
}

function pickIconFromText(text: string, idx: number): ExhibitSceneIcon {
  const lower = text.toLowerCase();
  if (/heart|cardiac|ecg|stemi|valve|myocard|coronary/.test(lower)) return "heart";
  if (/lung|pulmon|breath|oxygen|pao2|spo2|pneumon|asthma|copd|airway/.test(lower)) return "lungs";
  if (/brain|neuro|stroke|coma|mental|seiz|confus/.test(lower)) return "brain";
  if (/kidney|renal|egfr|creatin|urine|electrol|potass|sodium/.test(lower)) return "kidney";
  if (/insulin|receptor|glucose|gate|lock|key|transport|channel/.test(lower)) return "lock_key";
  if (/cell|membrane|mitochon|atp|metabol/.test(lower)) return "cell";
  if (/block|clot|thromb|plaque|occlus|obstruct|stenos/.test(lower)) return "pipe";
  if (/acid|ketone|inflam|fever|burn|sepsis|cytok/.test(lower)) return "flame";
  if (/drug|med|antibiot|dose|iv|infus|therap|treat/.test(lower)) return "pill";
  if (/fluid|volume|water|edema|blood|serum|plasma/.test(lower)) return "drop";
  if (/risk|trap|warn|danger|avoid|never|contraind/.test(lower)) return "alert";
  if (/rise|elevat|high|surge|increase/.test(lower)) return "chart_up";
  if (/drop|low|fall|decreas|hypo/.test(lower)) return "chart_down";
  if (/time|hour|acute|chronic|stage|onset|timeline/.test(lower)) return "clock";
  if (/balanc|ratio|compar|vs\b|equilib/.test(lower)) return "scale";
  if (/shock|signal|impulse|acute|arrest/.test(lower)) return "lightning";
  if (/protect|immun|defen|antibody|vaccine/.test(lower)) return "shield";
  if (/test|lab|biopsy|scan|histolog|diagnos/.test(lower)) return "microscope";
  const cycle: ExhibitSceneIcon[] = ["compass", "lightning", "alert", "check"];
  return cycle[idx % cycle.length];
}

export function buildDeterministicComicSpec(params: {
  title: string;
  visualPrompt: string;
  callouts: LayeredExhibitCallout[];
}): ExhibitComicSpec {
  const { title, visualPrompt, callouts } = params;
  const sourcePins =
    callouts.length >= 2
      ? callouts.slice(0, 4)
      : [
          { id: "p1", xPct: 25, yPct: 40, label: "Baseline State", detail: visualPrompt.slice(0, 90), tone: "normal" as const },
          { id: "p2", xPct: 50, yPct: 40, label: "Key Trigger", detail: title, tone: "pathology" as const },
          { id: "p3", xPct: 75, yPct: 40, label: "Clinical Action", detail: "Link mechanism directly to bedside decision.", tone: "pearl" as const },
        ];

  const panels: ExhibitComicPanel[] = sourcePins.map((pin, idx) => ({
    badge: `Panel ${idx + 1}`,
    title: pin.label.slice(0, 42),
    sceneCaption: (pin.detail || pin.label).slice(0, 120),
    icon: pickIconFromText(`${pin.label} ${pin.detail || ""}`, idx),
    tone: pin.tone,
  }));

  return {
    headline: title.slice(0, 72),
    panels,
    bridgeTakeaway: visualPrompt.slice(0, 150) || `Visual analogy summarizing ${title}.`,
  };
}

export function buildDeterministicInfographicSpec(params: {
  title: string;
  visualPrompt: string;
  callouts: LayeredExhibitCallout[];
}): ExhibitInfographicSpec {
  const { title, visualPrompt, callouts } = params;
  const sourcePins =
    callouts.length >= 2
      ? callouts.slice(0, 5)
      : [
          { id: "n1", xPct: 25, yPct: 50, label: "Core Principle", detail: visualPrompt.slice(0, 90), tone: "normal" as const },
          { id: "n2", xPct: 75, yPct: 50, label: "Clinical Impact", detail: "Watch for high-yield threshold shifts.", tone: "pathology" as const },
        ];

  const nodes: ExhibitInfographicNode[] = sourcePins.map((pin, idx) => ({
    label: pin.label.slice(0, 42),
    detail: pin.detail ? pin.detail.slice(0, 100) : undefined,
    icon: pickIconFromText(`${pin.label} ${pin.detail || ""}`, idx),
    tone: pin.tone,
  }));

  return {
    headline: title.slice(0, 72),
    layout: nodes.length === 2 ? "split_compare" : nodes.length <= 3 ? "flow" : "grid",
    nodes,
    keyRule: visualPrompt.slice(0, 140) || undefined,
  };
}

const COMIC_JSON_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    panels: {
      type: "array",
      items: {
        type: "object",
        properties: {
          badge: { type: "string" },
          title: { type: "string" },
          sceneCaption: { type: "string" },
          speechBubble: { type: "string" },
          icon: { type: "string", enum: VALID_ICON_LIST },
          tone: { type: "string", enum: ["normal", "pathology", "pearl"] },
        },
        required: ["badge", "title", "sceneCaption", "icon", "tone"],
      },
    },
    bridgeTakeaway: { type: "string" },
  },
  required: ["headline", "panels", "bridgeTakeaway"],
};

const INFOGRAPHIC_JSON_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    layout: { type: "string", enum: ["flow", "split_compare", "grid"] },
    nodes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          value: { type: "string" },
          detail: { type: "string" },
          icon: { type: "string", enum: VALID_ICON_LIST },
          tone: { type: "string", enum: ["normal", "pathology", "pearl"] },
        },
        required: ["label", "icon", "tone"],
      },
    },
    keyRule: { type: "string" },
  },
  required: ["headline", "layout", "nodes"],
};

export async function generateVisualComicSpec(params: {
  title: string;
  visualPrompt: string;
  callouts: LayeredExhibitCallout[];
  sourceText?: string;
  timeoutMs?: number;
}): Promise<{ comicSpec: ExhibitComicSpec; model: string }> {
  const { title, visualPrompt, callouts, sourceText = "", timeoutMs = 10_000 } = params;

  if (process.env.VITEST) {
    return {
      comicSpec: buildDeterministicComicSpec({ title, visualPrompt, callouts }),
      model: "deterministic-vector",
    };
  }

  try {
    const prompt = [
      `Design a crisp, memorable NotebookLM-style 3-to-4 panel medical ANALOGY COMIC illustrating "${title}".`,
      `Write all panel titles, captions, and speech bubbles in crisp concise ENGLISH (easy to scan visually inside a comic strip).`,
      `Visual concept: ${visualPrompt}`,
      callouts.length > 0
        ? `Key points to weave into the panels: ${callouts.map((c) => `${c.label}${c.detail ? ` (${c.detail})` : ""}`).join(" | ")}`
        : "",
      sourceText ? `Source grounding (stay strictly accurate):\n${sourceText.slice(0, 1200)}` : "",
      `Rules:`,
      `- 3 or 4 sequential story panels ("Panel 1" .. "Panel 4").`,
      `- Short punchy title (<= 4 words), vivid sceneCaption (<= 16 words), optional short speechBubble (<= 8 words).`,
      `- Use icon values accurately to match each panel's metaphor/organ.`,
      `- Tone: "normal" (teal healthy/baseline/fix), "pathology" (coral insult/block/risk), "pearl" (amber twist/trap/takeaway).`,
      `- bridgeTakeaway: 1 crisp sentence connecting the metaphor directly to clinical medicine.`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const { data, model } = await callStructuredJson<ExhibitComicSpec>({
      prompt,
      schema: COMIC_JSON_SCHEMA,
      temperature: 0.35,
      timeoutMs: Math.min(timeoutMs, 10_000),
      totalTimeoutMs: Math.min(timeoutMs, 11_000),
      validate: (raw: unknown) => {
        const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
        if (!obj || !Array.isArray(obj.panels) || obj.panels.length < 2) {
          throw new Error("Invalid comic panels");
        }
        const panels: ExhibitComicPanel[] = obj.panels.slice(0, 4).map((pRaw, idx) => {
          const p = pRaw && typeof pRaw === "object" ? (pRaw as Record<string, unknown>) : {};
          const speech =
            typeof p.speechBubble === "string" && p.speechBubble.trim()
              ? p.speechBubble.trim().slice(0, 72)
              : undefined;
          return {
            badge: String(p.badge || `Panel ${idx + 1}`).trim().slice(0, 20),
            title: String(p.title || `Step ${idx + 1}`).trim().slice(0, 42),
            sceneCaption: String(p.sceneCaption || "").trim().slice(0, 130),
            ...(speech ? { speechBubble: speech } : {}),
            icon: sanitizeIcon(p.icon, pickIconFromText(String(p.title || ""), idx)),
            tone: sanitizeTone(p.tone),
          };
        });
        return {
          headline: String(obj.headline || title).trim().slice(0, 72),
          panels,
          bridgeTakeaway: String(obj.bridgeTakeaway || visualPrompt).trim().slice(0, 160),
        };
      },
    });
    return { comicSpec: data, model };
  } catch {
    return {
      comicSpec: buildDeterministicComicSpec({ title, visualPrompt, callouts }),
      model: "deterministic-vector",
    };
  }
}

export async function generateVisualInfographicSpec(params: {
  title: string;
  visualPrompt: string;
  callouts: LayeredExhibitCallout[];
  sourceText?: string;
  timeoutMs?: number;
}): Promise<{ infographicSpec: ExhibitInfographicSpec; model: string }> {
  const { title, visualPrompt, callouts, sourceText = "", timeoutMs = 10_000 } = params;

  if (process.env.VITEST) {
    return {
      infographicSpec: buildDeterministicInfographicSpec({ title, visualPrompt, callouts }),
      model: "deterministic-vector",
    };
  }

  try {
    const prompt = [
      `Design a crisp, publication-grade NotebookLM-style educational CONCEPT INFOGRAPHIC poster for "${title}".`,
      `Write all labels, values, details, and keyRule in spotless concise ENGLISH.`,
      `Visual concept: ${visualPrompt}`,
      callouts.length > 0
        ? `Key concepts: ${callouts.map((c) => `${c.label}${c.detail ? ` (${c.detail})` : ""}`).join(" | ")}`
        : "",
      sourceText ? `Source grounding (every number/cutoff must match exactly):\n${sourceText.slice(0, 1200)}` : "",
      `Rules:`,
      `- Choose layout: "flow" (causal step sequence, 3-4 nodes), "split_compare" (2-4 contrast nodes), or "grid" (4-5 balanced summary blocks).`,
      `- Each node has a concise label (<= 4 words), optional crisp value/threshold chip (e.g. "K+ < 3.3", "BP >= 140"), optional short detail (<= 14 words), accurate icon, and tone ("normal" | "pathology" | "pearl").`,
      `- keyRule: 1 sharp bottom clinical rule / exam trap.`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const { data, model } = await callStructuredJson<ExhibitInfographicSpec>({
      prompt,
      schema: INFOGRAPHIC_JSON_SCHEMA,
      temperature: 0.25,
      timeoutMs: Math.min(timeoutMs, 10_000),
      totalTimeoutMs: Math.min(timeoutMs, 11_000),
      validate: (raw: unknown) => {
        const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
        if (!obj || !Array.isArray(obj.nodes) || obj.nodes.length < 2) {
          throw new Error("Invalid infographic nodes");
        }
        const layoutRaw = String(obj.layout || "flow");
        const layout: ExhibitInfographicSpec["layout"] =
          layoutRaw === "split_compare" || layoutRaw === "grid" ? layoutRaw : "flow";
        const nodes: ExhibitInfographicNode[] = obj.nodes.slice(0, 5).map((nRaw, idx) => {
          const n = nRaw && typeof nRaw === "object" ? (nRaw as Record<string, unknown>) : {};
          const value =
            typeof n.value === "string" && n.value.trim()
              ? n.value.trim().slice(0, 24)
              : undefined;
          const detail =
            typeof n.detail === "string" && n.detail.trim()
              ? n.detail.trim().slice(0, 110)
              : undefined;
          return {
            label: String(n.label || `Point ${idx + 1}`).trim().slice(0, 42),
            ...(value ? { value } : {}),
            ...(detail ? { detail } : {}),
            icon: sanitizeIcon(n.icon, pickIconFromText(String(n.label || ""), idx)),
            tone: sanitizeTone(n.tone),
          };
        });
        return {
          headline: String(obj.headline || title).trim().slice(0, 72),
          layout,
          nodes,
          ...(typeof obj.keyRule === "string" && obj.keyRule.trim()
            ? { keyRule: obj.keyRule.trim().slice(0, 150) }
            : {}),
        };
      },
    });
    return { infographicSpec: data, model };
  } catch {
    return {
      infographicSpec: buildDeterministicInfographicSpec({ title, visualPrompt, callouts }),
      model: "deterministic-vector",
    };
  }
}
