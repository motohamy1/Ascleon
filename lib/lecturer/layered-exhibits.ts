import { GoogleGenAI } from "@google/genai";
import { uploadWhiteboardAsset } from "@/lib/whiteboard/blob";
import {
  generateVisualComicSpec,
  generateVisualInfographicSpec,
} from "./visual-comic";
import {
  LayeredExhibitCalloutSchema,
  type ExhibitKindV3,
  type LayeredExhibitCallout,
  type LayeredExhibitPayload,
  type LectureSectionSpec,
} from "@/types/lecturer";

export const EXHIBIT_ART_TIMEOUT_MS = 20_000;
const GEMINI_IMAGE_QUOTA_COOLDOWN_MS = 10 * 60 * 1000;
const IMAGE_MODEL_CASCADE = [
  "gemini-3.1-flash-image",
  "gemini-3.1-flash-lite-image",
  "gemini-2.5-flash-image",
  "gemini-nano-banana-2.1",
  "gemini-nano-banana-3",
] as const;

let geminiImageQuotaCooldownUntil = 0;

export function resetExhibitImageQuotaCooldown(): void {
  geminiImageQuotaCooldownUntil = 0;
}

export function sanitizeExhibitCallouts(raw: unknown): LayeredExhibitCallout[] {
  if (!Array.isArray(raw)) return [];
  const result: LayeredExhibitCallout[] = [];

  for (let i = 0; i < raw.length && result.length < 5; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const rawX = Number(rec.xPct);
    const rawY = Number(rec.yPct);
    const xPct = Number.isFinite(rawX) ? Math.max(8, Math.min(92, Math.round(rawX))) : 50;
    const yPct = Number.isFinite(rawY) ? Math.max(8, Math.min(92, Math.round(rawY))) : 50;
    const label = typeof rec.label === "string" ? rec.label.trim().slice(0, 60) : "";
    if (!label) continue;

    const detail =
      typeof rec.detail === "string" && rec.detail.trim()
        ? rec.detail.trim().slice(0, 140)
        : undefined;
    const tone =
      rec.tone === "pathology" || rec.tone === "pearl" ? rec.tone : "normal";

    const parsed = LayeredExhibitCalloutSchema.safeParse({
      id: typeof rec.id === "string" && rec.id.trim() ? rec.id.trim().slice(0, 40) : `pin-${i + 1}`,
      xPct,
      yPct,
      label,
      detail,
      tone,
    });
    if (parsed.success) {
      result.push(parsed.data);
    }
  }

  return result;
}

function buildExhibitPrompt(params: {
  kind: "concept_infographic" | "layered_illustration" | "analogy_comic";
  title: string;
  visualPrompt: string;
  callouts?: LayeredExhibitCallout[];
}): string {
  if (params.kind === "concept_infographic") {
    const labelHints = (params.callouts || [])
      .slice(0, 5)
      .map((c) => c.label.trim())
      .filter(Boolean);
    return [
      "Create a crisp, publication-grade NotebookLM-style educational medical summary infographic on a warm cream parchment background (#FCFBF8).",
      "Visual style: clean editorial vector-like flat illustration, refined dark charcoal ink outlines, calm teal (#0F766E) for normal physiology, coral (#E11D48) for pathology/risk, warm amber (#D97706) for key pearls/traps, generous negative space, clear visual flow arrows left-to-right or top-to-bottom.",
      "Text discipline: Include ONLY 3 to 5 very short, crisp ENGLISH labels (1 to 3 words each) with spotless typography — NO long sentences, NO paragraphs, NO clutter.",
      labelHints.length > 0 ? `Key short labels to feature: ${labelHints.join(", ")}.` : "",
      `Topic: ${params.title}`,
      `Visual Concept: ${params.visualPrompt}`,
    ]
      .filter(Boolean)
      .join("\n");
  }

  const styleBlock =
    params.kind === "analogy_comic"
      ? "Ascleon Clinical Studio Style: clean 2-to-4 panel editorial medical analogy comic illustration on warm cream parchment (#FCFBF8), crisp ink outlines with balanced teal (#0F766E) and coral (#E11D48) accents, expressive storytelling."
      : "Ascleon Clinical Studio Style: high-clarity minimalist medical textbook anatomical/pathophysiological illustration on clean warm parchment (#FCFBF8), refined ink linework with teal (#0F766E) normal physiology and coral (#E11D48) pathology highlights.";

  return [
    styleBlock,
    "CRITICAL CONSTRAINT: STRICTLY ZERO TEXT, ZERO LETTERS, ZERO WORDS, ZERO NUMBERS, ZERO SPEECH BUBBLES, ZERO LABELS anywhere inside the generated image.",
    `Subject: ${params.title}`,
    `Visual Composition: ${params.visualPrompt}`,
  ].join("\n");
}

function extractInlineImageFromResponse(
  response: unknown
): { base64: string; mimeType: string } | null {
  if (!response || typeof response !== "object") return null;
  const resp = response as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: { data?: string; mimeType?: string };
        }>;
      };
    }>;
  };
  const parts = resp.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  for (const part of parts) {
    if (part?.inlineData?.data) {
      return {
        base64: part.inlineData.data,
        mimeType: part.inlineData.mimeType || "image/png",
      };
    }
  }
  return null;
}

export async function generateExhibitArt(params: {
  scopeHash: string;
  sectionIndex: number;
  kind: "concept_infographic" | "layered_illustration" | "analogy_comic";
  title: string;
  visualPrompt: string;
  callouts?: LayeredExhibitCallout[];
  timeoutMs?: number;
}): Promise<{
  imageUrl: string | null;
  fallbackMode?: "board_diagram";
  providerModel?: string;
  fallbackReason?: string;
}> {
  const {
    scopeHash,
    sectionIndex,
    kind,
    title,
    visualPrompt,
    callouts,
    timeoutMs = EXHIBIT_ART_TIMEOUT_MS,
  } = params;

  const apiKey = process.env.GEMINI_API_KEY;
  if (process.env.VITEST || !apiKey || !visualPrompt.trim()) {
    return {
      imageUrl: null,
      fallbackMode: "board_diagram",
      fallbackReason: process.env.VITEST ? "vitest" : !apiKey ? "missing_api_key" : "empty_prompt",
    };
  }

  if (Date.now() < geminiImageQuotaCooldownUntil) {
    return {
      imageUrl: null,
      fallbackMode: "board_diagram",
      fallbackReason: "gemini_image_quota_cooldown",
    };
  }

  const configuredModel = process.env.GEMINI_LECTURER_IMAGE_MODEL?.trim();
  const candidates = configuredModel
    ? [configuredModel, ...IMAGE_MODEL_CASCADE.filter((m) => m !== configuredModel)]
    : [...IMAGE_MODEL_CASCADE];
  const prompt = buildExhibitPrompt({ kind, title, visualPrompt, callouts });
  const deadline = Date.now() + timeoutMs;
  const ai = new GoogleGenAI({ apiKey });
  let lastReason = "no_image_returned";

  for (const model of candidates) {
    const remaining = deadline - Date.now();
    if (remaining < 2_500) {
      lastReason = "budget_exhausted";
      break;
    }

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const genPromise = ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseModalities: ["IMAGE"],
        },
      });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(
          () => reject(new Error("Exhibit art timeout")),
          Math.min(remaining, 12_000)
        );
      });

      const response = await Promise.race([genPromise, timeoutPromise]);
      const img = extractInlineImageFromResponse(response);
      if (!img) {
        lastReason = `${model}:empty_inline_image`;
        continue;
      }

      const buffer = Buffer.from(img.base64, "base64");
      if (buffer.length < 100) {
        lastReason = `${model}:tiny_buffer`;
        continue;
      }

      const ext = img.mimeType.includes("webp")
        ? "webp"
        : img.mimeType.includes("jpeg") || img.mimeType.includes("jpg")
          ? "jpg"
          : "png";
      const uploaded = await uploadWhiteboardAsset(
        `lecturer/exhibits/${scopeHash}/beat-${sectionIndex}-${kind}.${ext}`,
        buffer,
        img.mimeType
      );

      return { imageUrl: uploaded.url, providerModel: model };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastReason = `${model}:${msg.slice(0, 120)}`;
      // Account-level 429 quota exceeded hits every Gemini image model — enter cooldown immediately
      if (/429|quota|RESOURCE_EXHAUSTED|billing/i.test(msg)) {
        geminiImageQuotaCooldownUntil = Date.now() + GEMINI_IMAGE_QUOTA_COOLDOWN_MS;
        console.warn(
          `[Lecturer] Gemini image quota unavailable for beat ${sectionIndex}; switching to illustrated vector comic/infographic for 10m.`
        );
        break;
      }
      console.warn(
        `[Lecturer] Exhibit raster model ${model} failed for beat ${sectionIndex}:`,
        msg
      );
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }

  return {
    imageUrl: null,
    fallbackMode: "board_diagram",
    fallbackReason: lastReason,
  };
}

export const generateZeroTextExhibitArt = generateExhibitArt;

export async function buildLayeredExhibitForBeat(params: {
  scopeHash: string;
  sectionIndex: number;
  title: string;
  exhibitKind: ExhibitKindV3;
  visualPrompt?: string;
  callouts?: LayeredExhibitCallout[];
  sourceText: string;
  figureRef?: LectureSectionSpec["figureRef"];
  timeoutMs?: number;
}): Promise<LayeredExhibitPayload | undefined> {
  const {
    scopeHash,
    sectionIndex,
    title,
    exhibitKind,
    visualPrompt,
    callouts = [],
    figureRef,
    timeoutMs = EXHIBIT_ART_TIMEOUT_MS,
  } = params;

  if (exhibitKind === "whiteboard") {
    return undefined;
  }

  if (exhibitKind === "pdf_figure") {
    if (!figureRef) return undefined;
    return {
      kind: "pdf_figure",
      title,
      callouts,
    };
  }

  if (
    exhibitKind === "concept_infographic" ||
    exhibitKind === "layered_illustration" ||
    exhibitKind === "analogy_comic"
  ) {
    const startedAt = Date.now();
    const rasterTimeoutMs = Math.min(timeoutMs, 11_000);
    const art = visualPrompt?.trim()
      ? await generateExhibitArt({
          scopeHash,
          sectionIndex,
          kind: exhibitKind,
          title,
          visualPrompt,
          callouts,
          timeoutMs: rasterTimeoutMs,
        })
      : {
          imageUrl: null,
          fallbackMode: "board_diagram" as const,
          fallbackReason: "empty_prompt",
        };

    if (art.imageUrl) {
      return {
        kind: exhibitKind,
        title,
        imageUrl: art.imageUrl,
        generationStatus: "raster_ai",
        providerModel: art.providerModel,
        callouts,
      };
    }

    const remainingMs = Math.max(4_000, timeoutMs - (Date.now() - startedAt));
    if (exhibitKind === "analogy_comic") {
      const { comicSpec, model } = await generateVisualComicSpec({
        title,
        visualPrompt: visualPrompt || title,
        callouts,
        sourceText: params.sourceText,
        timeoutMs: remainingMs,
      });
      return {
        kind: exhibitKind,
        title,
        fallbackMode: "board_diagram",
        generationStatus: "vector_illustrated",
        providerModel: model,
        fallbackReason: art.fallbackReason,
        comicSpec,
        callouts,
      };
    }

    const { infographicSpec, model } = await generateVisualInfographicSpec({
      title,
      visualPrompt: visualPrompt || title,
      callouts,
      sourceText: params.sourceText,
      timeoutMs: remainingMs,
    });
    return {
      kind: exhibitKind,
      title,
      fallbackMode: "board_diagram",
      generationStatus: "vector_illustrated",
      providerModel: model,
      fallbackReason: art.fallbackReason,
      infographicSpec,
      callouts,
    };
  }

  if (exhibitKind === "clinical_chart") {
    return {
      kind: "clinical_chart",
      title,
      callouts,
    };
  }

  return undefined;
}
