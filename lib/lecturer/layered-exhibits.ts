import { GoogleGenAI } from "@google/genai";
import { ANATOMY_PACK_CATALOG } from "@/lib/board/anatomy-registry";
import { uploadWhiteboardAsset } from "@/lib/whiteboard/blob";
import {
  LayeredExhibitCalloutSchema,
  type ExhibitKindV3,
  type LayeredExhibitCallout,
  type LayeredExhibitPayload,
  type LectureSectionSpec,
} from "@/types/lecturer";

export const EXHIBIT_ART_TIMEOUT_MS = 12_000;

export function matchVerifiedAnatomyOrgan(
  text: string
): { organKey: string; label: string } | null {
  const clean = String(text || "").trim();
  if (!clean) return null;

  for (const pack of ANATOMY_PACK_CATALOG) {
    if (pack.keywords.test(clean)) {
      return {
        organKey: pack.id,
        label: pack.label,
      };
    }
  }
  return null;
}

export function sanitizeExhibitCallouts(raw: unknown): LayeredExhibitCallout[] {
  if (!Array.isArray(raw)) return [];
  const result: LayeredExhibitCallout[] = [];

  for (let i = 0; i < raw.length && result.length < 4; i++) {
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

function buildZeroTextExhibitPrompt(params: {
  kind: "layered_illustration" | "analogy_comic";
  title: string;
  visualPrompt: string;
}): string {
  const styleBlock =
    params.kind === "analogy_comic"
      ? "Ascleon Clinical Studio Style: clean 2-to-4 panel editorial medical analogy illustration on warm cream parchment (#FCFBF8), crisp ink outlines with balanced teal (#0F766E) and coral (#E11D48) accents."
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

export async function generateZeroTextExhibitArt(params: {
  scopeHash: string;
  sectionIndex: number;
  kind: "layered_illustration" | "analogy_comic";
  title: string;
  visualPrompt: string;
  timeoutMs?: number;
}): Promise<{ imageUrl: string | null; fallbackMode?: "board_diagram" }> {
  const {
    scopeHash,
    sectionIndex,
    kind,
    title,
    visualPrompt,
    timeoutMs = EXHIBIT_ART_TIMEOUT_MS,
  } = params;

  const apiKey = process.env.GEMINI_API_KEY;
  if (process.env.VITEST || !apiKey || !visualPrompt.trim()) {
    return { imageUrl: null, fallbackMode: "board_diagram" };
  }

  const model = process.env.GEMINI_LECTURER_IMAGE_MODEL || "gemini-2.5-flash-image";
  const prompt = buildZeroTextExhibitPrompt({ kind, title, visualPrompt });

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    const ai = new GoogleGenAI({ apiKey });
    const genPromise = ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseModalities: ["IMAGE"],
      },
    });
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => reject(new Error("Exhibit art timeout")), timeoutMs);
    });

    const response = await Promise.race([genPromise, timeoutPromise]);
    const img = extractInlineImageFromResponse(response);
    if (!img) {
      return { imageUrl: null, fallbackMode: "board_diagram" };
    }

    const buffer = Buffer.from(img.base64, "base64");
    if (buffer.length < 100) {
      return { imageUrl: null, fallbackMode: "board_diagram" };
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

    return { imageUrl: uploaded.url };
  } catch (err) {
    console.warn(
      `[Lecturer] Zero-text exhibit art degraded to board_diagram for beat ${sectionIndex}:`,
      err instanceof Error ? err.message : err
    );
    return { imageUrl: null, fallbackMode: "board_diagram" };
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }
}

export async function buildLayeredExhibitForBeat(params: {
  scopeHash: string;
  sectionIndex: number;
  title: string;
  exhibitKind: ExhibitKindV3;
  visualPrompt?: string;
  callouts?: LayeredExhibitCallout[];
  sourceText: string;
  figureRef?: LectureSectionSpec["figureRef"];
}): Promise<LayeredExhibitPayload | undefined> {
  const {
    scopeHash,
    sectionIndex,
    title,
    exhibitKind,
    visualPrompt,
    callouts = [],
    sourceText,
    figureRef,
  } = params;

  if (exhibitKind === "whiteboard") {
    return undefined;
  }

  if (exhibitKind === "anatomy_3d") {
    const matched = matchVerifiedAnatomyOrgan(`${title} ${sourceText}`);
    if (!matched) {
      return undefined;
    }
    return {
      kind: "anatomy_3d",
      title,
      caption: matched.label,
      organKey: matched.organKey,
      callouts,
    };
  }

  if (exhibitKind === "pdf_figure") {
    if (!figureRef) return undefined;
    return {
      kind: "pdf_figure",
      title,
      callouts,
    };
  }

  if (exhibitKind === "layered_illustration" || exhibitKind === "analogy_comic") {
    const art = visualPrompt?.trim()
      ? await generateZeroTextExhibitArt({
          scopeHash,
          sectionIndex,
          kind: exhibitKind,
          title,
          visualPrompt,
        })
      : { imageUrl: null, fallbackMode: "board_diagram" as const };

    return {
      kind: exhibitKind,
      title,
      imageUrl: art.imageUrl ?? undefined,
      fallbackMode: art.fallbackMode,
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
