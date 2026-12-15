import { uploadWhiteboardAsset } from "@/lib/whiteboard/blob";
import {
  LECTURER_VISUAL_TIMEOUT_MS,
  type ClinicalPhase,
  type VisualExhibitKindV2,
} from "@/types/lecturer";

export const MAX_RASTER_EXHIBITS_PER_SESSION = 4;

const RASTER_KINDS = new Set<VisualExhibitKindV2>([
  "analogy_comic",
  "medical_illustration",
]);

const PHASE_EXHIBIT_PRIORITY: Record<ClinicalPhase, VisualExhibitKindV2[]> = {
  case_hook: ["analogy_comic", "chalk_diagram", "comparison_table"],
  mechanism: ["medical_illustration", "physiology_curve", "chalk_diagram"],
  clinical_pearl: ["comparison_table", "analogy_comic", "chalk_diagram"],
  management: ["comparison_table", "physiology_curve", "chalk_diagram"],
  recall_check: ["recap_map", "comparison_table", "chalk_diagram"],
};

export function isRasterExhibitKind(kind: VisualExhibitKindV2): boolean {
  return RASTER_KINDS.has(kind);
}

/**
 * Selects a varied `VisualExhibitKindV2` that never repeats the previous beat's
 * exhibit kind back-to-back and enforces the session raster cap (2–4 assets).
 */
export function selectExhibitKindForBeat(params: {
  sectionIndex: number;
  clinicalPhase: ClinicalPhase;
  previousKind?: VisualExhibitKindV2;
  rasterCountSoFar: number;
}): VisualExhibitKindV2 {
  const { sectionIndex, clinicalPhase, previousKind, rasterCountSoFar } = params;
  const baseOrder = PHASE_EXHIBIT_PRIORITY[clinicalPhase] ?? PHASE_EXHIBIT_PRIORITY.mechanism;

  // Rotate starting offset by sectionIndex across similar phases for visual variety.
  const rotated = baseOrder.map((_, idx) => baseOrder[(idx + (sectionIndex % baseOrder.length)) % baseOrder.length]);
  const candidates = [...new Set([...rotated, ...baseOrder, "chalk_diagram" as VisualExhibitKindV2])];

  for (const kind of candidates) {
    if (kind === previousKind) continue;
    if (isRasterExhibitKind(kind) && rasterCountSoFar >= MAX_RASTER_EXHIBITS_PER_SESSION) {
      continue;
    }
    return kind;
  }

  return previousKind === "chalk_diagram" ? "comparison_table" : "chalk_diagram";
}

function extractImageBase64FromGemini(payload: unknown): { base64: string; mimeType: string } | null {
  if (!payload || typeof payload !== "object") return null;
  const obj = payload as Record<string, unknown>;

  // `/v1beta/interactions` output format
  const outputs = Array.isArray(obj.outputs) ? obj.outputs : [];
  for (const out of outputs) {
    if (!out || typeof out !== "object") continue;
    const rec = out as Record<string, unknown>;
    if (rec.type === "image" && typeof rec.data === "string") {
      return { base64: rec.data, mimeType: String(rec.mime_type || "image/png") };
    }
    const content = Array.isArray(rec.content) ? rec.content : [];
    for (const part of content) {
      if (part && typeof part === "object") {
        const p = part as Record<string, unknown>;
        if (p.type === "image" && typeof p.data === "string") {
          return { base64: p.data, mimeType: String(p.mime_type || "image/png") };
        }
      }
    }
  }

  // `:generateContent` inlineData fallback format
  const candidates = Array.isArray(obj.candidates) ? obj.candidates : [];
  for (const cand of candidates) {
    const content = (cand as Record<string, unknown>)?.content as Record<string, unknown> | undefined;
    const parts = Array.isArray(content?.parts) ? content.parts : [];
    for (const part of parts) {
      const inline = (part as Record<string, unknown>)?.inlineData as Record<string, unknown> | undefined;
      if (inline && typeof inline.data === "string") {
        return { base64: inline.data, mimeType: String(inline.mimeType || "image/png") };
      }
    }
  }

  return null;
}

/**
 * Pre-generates a strictly text-free 1K medical illustration or NotebookLM-style comic sheet
 * cached in R2 by `(scopeHash, beatIndex, kind)`, degrading to `chalk_svg` on timeout/failure.
 */
export async function generateVisualExhibitAsset(params: {
  scopeHash: string;
  sectionIndex: number;
  exhibitKind: VisualExhibitKindV2;
  title: string;
  visualPrompt: string;
  timeoutMs?: number;
}): Promise<{ imageUrl: string | null; fallbackMode?: "chalk_svg" }> {
  const {
    scopeHash,
    sectionIndex,
    exhibitKind,
    title,
    visualPrompt,
    timeoutMs = LECTURER_VISUAL_TIMEOUT_MS,
  } = params;

  if (!isRasterExhibitKind(exhibitKind) || process.env.VITEST) {
    return { imageUrl: null, fallbackMode: "chalk_svg" };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { imageUrl: null, fallbackMode: "chalk_svg" };
  }

  const model = process.env.GEMINI_LECTURER_IMAGE_MODEL || "gemini-nano-banana-3";
  const styleDirective =
    exhibitKind === "analogy_comic"
      ? "Clean 4-panel editorial medical comic strip on cream parchment background, clear expressive visual storytelling, NO speech bubbles, NO letters, NO words, NO numbers anywhere in the image."
      : "High-clarity minimalist medical textbook anatomical/pathophysiological illustration on clean light background, crisp vector-ink lines with subtle teal/coral accents, STRICTLY NO text labels, NO letters, NO numbers anywhere in the image.";

  const fullPrompt = `${styleDirective}\nTopic: ${title}\nScene brief: ${visualPrompt}`;

  try {
    const resp = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        model,
        input: fullPrompt,
        response_modalities: ["IMAGE"],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!resp.ok) {
      throw new Error(`Visual generation HTTP ${resp.status}`);
    }

    const payload = await resp.json();
    const img = extractImageBase64FromGemini(payload);
    if (!img) {
      throw new Error("Visual generation returned no image bytes");
    }

    const buffer = Buffer.from(img.base64, "base64");
    const ext = img.mimeType.includes("webp") ? "webp" : "png";
    const uploaded = await uploadWhiteboardAsset(
      `lecturer/exhibits/${scopeHash}/beat-${sectionIndex}-${exhibitKind}.${ext}`,
      buffer,
      img.mimeType
    );

    return { imageUrl: uploaded.url };
  } catch (err) {
    console.warn(
      `[Lecturer] Visual exhibit generation fell back to chalk_svg for beat ${sectionIndex}:`,
      err instanceof Error ? err.message : err
    );
    return { imageUrl: null, fallbackMode: "chalk_svg" };
  }
}
