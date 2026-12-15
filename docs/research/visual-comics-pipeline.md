# Research Report: Pre-Generation Pipeline for NotebookLM-Style Comics and Rich Medical `Visual Exhibits`

- **Issue:** [motohamy1/Ascleon#8](https://github.com/motohamy1/Ascleon/issues/8)
- **Date:** 2026-12-15
- **Branch:** `research/visual-comics-pipeline`
- **Domain Context:** Ascleon AI Lecturer V2 (`GLOSSARY.md` terms: `Source Study`, `Lecture Scope`, `Lecture Beat`, `Lecture Stage`, `Visual Exhibit`, `Live Interlude`)

---

## Executive Decision

Adopt a **hybrid text-free raster + RTL-safe DOM/SVG overlay pipeline** powered by **Google Gemini Nano Banana 3 (`gemini-nano-banana-3`)** via the Gemini Interactions API (`POST /v1beta/interactions`), paired with **language-agnostic Cloudflare R2 content-addressed caching** and **pre-lecture parallel prewarm fan-out**:

1. **Primary Generation Model (`gemini-nano-banana-3`):** Best price-quality-consistency fit at **$0.0336 per 1K image** (`1,120` output tokens @ `$30.00/1M` tokens, Standard Paid Tier; `$0.0168` via `generateContent` Batch API), supporting up to **14 reference images** (4 characters + 10 objects), native RGBA alpha transparency, and Google Search/Image grounding. Legacy **Imagen 3 and Imagen 4 models were shut down** (completed August 17, 2026) and must not be targeted.
2. **Text Fidelity Strategy (Non-Negotiable):** Generate **strictly text-free raster artwork** (single-pass multi-panel comic sheets or clean anatomical/conceptual medical scenes) and render **all Arabic, Egyptian Colloquial Arabic, and mixed Arabic/English medical text in DOM/SVG overlays** wrapped in Ascleon's [`BiDiText`](../../components/ui/BiDiText.tsx) (`<bdi dir="ltr">` isolation for English clinical terms/units inside RTL prose). Do **not** rely on baked raster text for clinical bubbles or labels.
3. **Cross-Language Reuse & Zero-Egress R2 Caching:** Key R2 objects by `(pipelineVersion, bookContentHash, scopeHash, exhibitPromptHash)` — **excluding `language`**. Because the base raster panel is text-free, a single `$0.0336` generation serves `en`, `ar`, and `mixed` lectures across all students studying the same catalog `Source Study`, with **$0.00 R2 egress** and per-language `comicPanels` / `calloutOverlays` JSON stored on `LessonBoard`.
4. **Pre-Lecture Preload & Cost Budget:** Generating **2 to 4 `Visual Exhibits`** (`1K` resolution, `thinking_level: "minimal"` or `"medium"`) in parallel during the pre-lecture preload window takes **~10–36s wall-clock** (never blocking `<8s` Time-to-First-Voice on Beat 0) and costs **$0.07 to $0.14 per lecture** on cache miss (**$0.00** on cache hit).

---

## 1. Current Codebase Audit (Why the Existing Pipeline Must Change)

Inspection of the current AI Lecturer and whiteboard modules reveals why Ascleon does not yet produce NotebookLM-style comics or rich medical illustrations:

| Component | Observed Behavior | Gap for Rich V2 `Visual Exhibits` |
| :--- | :--- | :--- |
| [`app/api/lecturer/sessions/[sessionId]/prewarm/route.ts`](../../app/api/lecturer/sessions/[sessionId]/prewarm/route.ts) | Runs `callStructuredJson` (`maxDuration = 60`, 24s LLM timeout) returning `PrewarmedAssetBank` (`roadmap`, `wb-1`, `card-1`, `chart-1`, `comic-1`, `quiz-1`). Line 294 hardcodes `comicVectorData = undefined`, emitting `comic-1` with `status: "loading"`. | No raster image generation occurs during prewarm; only a text `sketchPrompt` and up to 3 `panels` caption strings are generated. |
| [`app/api/lecturer/sessions/[sessionId]/generate-visual/route.ts`](../../app/api/lecturer/sessions/[sessionId]/generate-visual/route.ts) | `maxDuration = 30`. Calls `generateAndVectorizeBeatSketch` (`lib/whiteboard/sketch.ts`). | Synthesizes raw JSON SVG paths, not rich raster comics or medical illustrations. |
| [`lib/whiteboard/sketch.ts`](../../lib/whiteboard/sketch.ts) | Prompts an LLM (`callStructuredJson`, 14s timeout) for 6–55 SVG path `d` strings in 3 colors (`#18181B`, `#2563EB`, `#DC2626`) with rule 7: `"STRICTLY ZERO EMBEDDED TEXT"`. | LLMs emitting raw Bezier strings cannot produce expressive comic characters, coherent multi-panel storytelling, or detailed anatomical art. |
| [`components/lecturer/nodes/VisualSketchComicNode.tsx`](../../components/lecturer/nodes/VisualSketchComicNode.tsx) | Renders `<img>` only for `visualKind === "pdf_figure"` (`cropUrl`), otherwise renders `<svg><SketchLayer vectorData={artifact.vectorData} /></svg>` and stacks `comicPanels` badges below the SVG. | `LiveCanvasArtifact` ([`types/lecturer.ts`](../../types/lecturer.ts)) has no `imageUrl`, `panelLayout`, or `calloutOverlays` fields (`StudyAnnotationRecord` has `imageUrl`, `LiveCanvasArtifact` does not). |
| [`lib/whiteboard/blob.ts`](../../lib/whiteboard/blob.ts) & [`lib/storage/index.ts`](../../lib/storage/index.ts) | `uploadWhiteboardAsset(pathname, buffer, contentType)` uploads primarily to **Cloudflare R2** (`r2Client`, `R2_BUCKET`, `R2_PUBLIC_BASE`), falling back to Vercel Blob and Base64 Data URIs. | Storage infra is already production-ready, and [`next.config.ts`](../../next.config.ts) already whitelists `https://*.r2.dev` in `img-src`, `media-src`, `connect-src`, and `images.remotePatterns`. |
| [`lib/whiteboard/ai-client.ts`](../../lib/whiteboard/ai-client.ts) | Already calls Gemini `/v1beta/interactions` (`GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta"`) for `gemini-3.8-flash-tts` and `gemini-3.8-flash`. | Can add a dedicated Interactions API image client reusing `getGeminiApiKey()` without adding new vendor SDKs or credentials. |
| [`components/ui/BiDiText.tsx`](../../components/ui/BiDiText.tsx) | `resolveTextDirection()` and `renderBidiNodes()` detect Arabic prose and isolate inline Latin medical acronyms/numbers/units in `<bdi dir="ltr">`. | Ready-made, deterministic RTL/LTR typography primitive for DOM/SVG speech bubbles and medical callouts. |

---

## 2. Image Generation Model Evaluation (Primary Sources, December 2026)

### 2.1 Google Gemini / Nano Banana vs. Imagen

Per Google's official deprecation schedule ([Gemini Deprecations](https://aistudio.google.com/docs/deprecations.md)) and image generation guide ([Nano Banana Image Generation](https://aistudio.google.com/docs/image-generation.md)):

- **Imagen 3 & Imagen 4 are shut down:** `imagen-3.0-generate-002` shut down November 10, 2025; `imagen-4.0-generate-001`, `imagen-4.0-ultra-generate-001`, and `imagen-4.0-fast-generate-001` shut down **August 17, 2026**. Google explicitly instructs migrating all workloads to `gemini-nano-banana-3`.
- **Active Google Nano Banana lineup** (Paid Tier required; Free Tier is not supported for image generation):

| Model ID | Release / Status | Input Price (per 1M tok) | Image Output Price | Reference Fusion & Special Capabilities | Role in Ascleon V2 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`gemini-nano-banana-3`** | Dec 8, 2026 (Latest, Stable) | `$1.50` Std / `$0.75` Batch | **`$30.00/1M`** (`$0.0336` @ 1K, `$0.0504` @ 2K, `$0.113` @ 4K, `$0.3402` @ 8K; Batch 50% off) | Up to **14 ref images** (4 chars, 10 objects); `thinking_level` (`minimal`/`medium`/`high`); native RGBA alpha (`background: "transparent"`); `layer_decomposition`; `svg_layering`; Web + Image Search grounding. | **Primary recommendation** for pre-lecture comics & medical illustrations. |
| **`gemini-nano-banana-2.1`** | Oct 6, 2026 (Stable) | `$1.50` Std / `$0.75` Batch | **`$30.00/1M`** (`$0.0336` @ 1K, `$0.0504` @ 2K, `$0.113` @ 4K; Batch 50% off) | Up to 14 ref images (4 chars, 10 objects); `1:4`/`4:1`/`1:8`/`8:1` strips; `thinking_level` (`minimal`/`medium`/`high`). Lacks alpha transparency, layer split, and `svg_layering`. | **Hot fallback** (same cost, strong comic/strip ratios). |
| **`gemini-3.1-flash-lite-image`** *(Nano Banana 2 Lite)* | June 2026 (Stable) | `$0.25` Std / `$0.125` Batch | **`$30.00/1M`** (`$0.0336` @ **1K only**; 2K/4K unsupported) | Targets **sub-2s end-to-end latency**. *Not optimized for multiple reference inputs or multi-turn sequential editing.* | **Live Interlude / ad-hoc single-frame fallback** when `<3s` latency matters. |
| **`gemini-3.1-flash-image`** *(Nano Banana 2)* | Feb/May 2026 (Superseded) | `$0.50` | **`$60.00/1M`** (`$0.045` @ 0.5K, `$0.067` @ 1K, `$0.101` @ 2K, `$0.151` @ 4K) | Superseded by `gemini-nano-banana-2.1` and `gemini-nano-banana-3` (2× higher 1K image cost). | **Do not use.** |
| **`gemini-3-pro-image`** *(Nano Banana Pro)* | Nov 2025 / May 2026 | `$2.00` | **`$120.00/1M`** (`$0.134` @ 1K/2K, `$0.24` @ 4K) | Up to 5 char refs / 6 obj refs / 3 style refs; interleaved text+image output. **4× costlier** per 1K image than Nano Banana 3. | **Not cost-viable** for routine lecture preloading. |
| **`gemini-2.5-flash-image`** | Legacy (Shutdown Mar 15, 2027) | — | — | Max 3 ref images; weak i18n text; scheduled shutdown. | **Do not use.** |

*Sources: [Nano Banana 3](https://aistudio.google.com/docs/models/gemini-nano-banana-3.md), [Nano Banana 2.1](https://aistudio.google.com/docs/models/gemini-nano-banana-2.1.md), [Gemini 3.1 Flash Lite Image](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite-image.md), [Gemini 3.1 Flash Image](https://aistudio.google.com/docs/models/gemini-3.1-flash-image.md), [Gemini 3 Pro Image](https://aistudio.google.com/docs/models/gemini-3-pro-image.md), [Deprecations](https://aistudio.google.com/docs/deprecations.md).*

### 2.2 External Alternatives Comparison

| Provider / Model | Pricing (1K Raster / Vector) | Latency Profile | Multi-Panel Consistency & Ecosystem Fit | Verdict for Ascleon |
| :--- | :--- | :--- | :--- | :--- |
| **OpenAI (`gpt-image-2.5` / `2.6`)** *(Note: `gpt-image-1` & `1.5` retired Oct–Dec 2026)* | `$8.00/1M` image input, `$30.00/1M` image output (Batch 50% off) | ~14–22s median/p95 in prior-gen benchmarks | Good typography in English, but introduces a separate OpenAI key/quota surface and lacks Gemini's 14-image reference matrix, `layer_decomposition`, and `svg_layering`. | **Reject** (redundant vendor, no cost or Arabic advantage). |
| **Recraft (`V4` / `V4.1`)** | `$0.035–$0.04` Standard raster; `$0.007` Flash V2; **`$0.08`–`$0.30` native SVG** ([Recraft Pricing](https://www.recraft.ai/pricing)) | ~1–4s raster | Strongest pure-vector icon/illustration API, but prepaid unit billing, weaker conversational multi-panel character continuity, and raster Arabic shaping limitations. | **Reject as primary** (useful only if a future static icon library needs pure vector generation). |
| **Black Forest Labs (`FLUX.2` / `FLUX 3 Image`)** | Credit-based (`$0.01`/credit); `klein` from `~$0.014`, Pro/3 tiers `~$0.03–$0.05+` ([BFL](https://bfl.ai/pricing)) | ~2–20s depending on tier & host | Async polling API (10-min retrieval URLs); lacks native Arabic shaping reliability and multi-modal textbook PDF grounding in one API. | **Reject** (no unified Gemini billing/grounding). |

**Conclusion:** Consolidating on **`gemini-nano-banana-3`** (with `gemini-nano-banana-2.1` as fallback and `gemini-3.1-flash-lite-image` for live ad-hoc fallbacks) leverages Ascleon's existing `GEMINI_API_KEY`, delivers the lowest `$0.0336`/1K mainstream cost alongside Pro-grade 14-image reference support, and exposes `thinking_level` tuning.

---

## 3. Text Fidelity Strategy: Text-Free Panels + RTL DOM/SVG Overlays vs. Native Raster Text

### 3.1 Why Native Raster Text Fails Ascleon's Clinical & Bilingual Requirements

Even though `gemini-nano-banana-3` and `gemini-nano-banana-2.1` list `EN` and `ar-EG` among supported languages ([Limitations](https://aistudio.google.com/docs/image-generation.md#limitations)) and improve short-headline rendering, **baking medical or bilingual Arabic/English text into pixels is unacceptable for Ascleon**:

1. **Bilingual Code-Switching & Unicode BiDi Failure:** Ascleon's Egyptian medical pedagogy (`language: "ar"` and `"mixed"`) mixes RTL Arabic prose with inline LTR English clinical terms, lab values, and arrows (e.g., `"لما الـ Insulin يقل، بيحصل Lipolysis و Ketogenesis → DKA"`). In [`BiDiText.tsx`](../../components/ui/BiDiText.tsx), Ascleon explicitly overrides naive `dir="auto"` behavior and wraps every Latin/numeric run in `<bdi dir="ltr">` so sentences do not scramble. Diffusion/multimodal image generators still suffer glyph clipping, disconnected Arabic ligatures, and reversed LTR/RTL ordering when rendering multi-word bilingual bubbles inside dense 3–4 panel strips.
2. **Clinical Accuracy & Uneditable Typos:** A misspelled drug dose (`0.1 U/kg/hr`), flipped inequality (`K+ < 3.3`), or garbled anatomical label baked into a PNG cannot be patched without regenerating the entire image.
3. **Zoom & Accessibility on `@xyflow/react`:** `LecturerCanvasShell` zooms across `0.1×` to `4.0×` ([`types/lecturer.ts`](../../types/lecturer.ts)). Rasterized small bubble text blurs on zoom and is invisible to screen readers and text search, whereas DOM/SVG overlays stay razor-sharp at every zoom level.
4. **3× Cache Multiplication:** Baking language-specific text into pixels forces generating separate images for `en`, `ar`, and `mixed` sessions (tripling Gemini spend and R2 storage).

### 3.2 Recommended Hybrid Architecture

#### Pattern A — NotebookLM-Style Analogy Comics (Single-Pass Text-Free Sheet + DOM Speech Bubbles)
1. **Generate 1 text-free multi-panel comic image (`$0.0336`)** in a single `gemini-nano-banana-3` call using a deterministic grid layout:
   - **3-panel horizontal strip:** `aspect_ratio: "16:9"` (1344×756 @ 1K, 1,120 tokens) or `"4:1"` (`2048×512` @ 1K, 1,120 tokens) with clean vertical white gutters dividing Left / Center / Right frames.
   - **4-panel comic card:** `aspect_ratio: "4:3"` (`1152×864` @ 1K) or `"1:1"` (`1024×1024` @ 1K) in a strict `2×2` grid with clean white gutters.
2. **Reserve negative space in the prompt** (top 22–28% of each panel kept uncluttered sky/wall/background) using semantic positive phrasing (per Google's [Best Practices](https://aistudio.google.com/docs/image-generation.md#best-practices): describe *"clean uncluttered pastel sky/wall in the top quarter of every panel, completely free of speech bubbles, captions, letters, or numbers"* rather than *"no text"* alone).
3. **Overlay RTL-safe Speech Bubbles & Captions in React/SVG** inside [`VisualSketchComicNode.tsx`](../../components/lecturer/nodes/VisualSketchComicNode.tsx):
   - Render each panel's dialogue/badge/caption in a positioned DOM/SVG overlay container anchored to the panel slot (`0–33%`, `33–66%`, `66–100%` for 1×3; quadrants for 2×2), **reversing visual panel reading order (`flex-row-reverse` or mirrored grid index)** when `resolveTextDirection(title) === "rtl"`!
   - Render all text through `<BiDiText />` so Arabic + English medical terms isolate cleanly.

#### Pattern B — Clean Medical / Conceptual Illustrations (Text-Free Artwork + Grounded Callout Pins)
1. Generate a **text-free** clinical textbook illustration (`16:9` or `4:3`, `1K`) on a warm `#FCFBF8` paper background matching `VisualSketchComicNode`.
2. **Multimodal Callout Anchor Pass (Low-Cost Vision Grounding):** Rather than trusting an LLM to guess where the image generator placed an anatomical structure before the image exists, run a fast vision pass with `gemini-3.5-flash-lite` (`$0.30/1M` input, `$2.50/1M` output) or `gemini-4-hydrogen` over the generated image:
   - Verify (a) zero garbled baked text/artifacts appeared (triggering 1 retry if dirty), and
   - Output exact `[xPct, yPct]` target coordinates + `[labelX, labelY]` safe margin anchors for 3–5 clinical callouts (e.g., `"Afferent arteriole"`, `"Glomerular basement membrane"`, `"Podocyte"`).
3. Render SVG leader lines (`<line>` + dot marker) and `<BiDiText />` pill labels in an interactive overlay layer on top of the `<img>` (with a toggleable "Show/Hide Labels" active-recall mode!).

#### Pattern C — Evaluative Note on `svg_layering` (`gemini-nano-banana-3`)
`gemini-nano-banana-3` introduces `generation_config.image_config.task: "svg_layering"` on `v1beta`, returning a self-contained editable `image/svg+xml` (with `<text>` and `<g>` groups) plus a PNG preview ([Layered SVG Generation](https://aistudio.google.com/docs/image-generation.md#svg-layering)). However, official docs document strict constraints:
- **Single-turn only** (`previous_interaction_id` unsupported),
- **Tools unsupported** (no Google Search grounding),
- **Requires client timeout `>= 300s`** (too slow/unpredictable for an interactive pre-lecture preload window), and
- **Bills both text (`$7.50/1M`) and image (`$30/1M`) output tokens**.

Therefore, **do not use `svg_layering` in the pre-lecture preload hot path**. Reserve it for a future offline/curator tool for static flat schematics where an author wants editable `<g>` paths, while keeping pre-lecture generation on standard `1K` raster + DOM/SVG overlays.

---

## 4. Prompting, Style Consistency & Character Continuity Patterns

1. **Single-Pass Multi-Panel Sheet > Multi-Turn Sequential Panels for Single Comics:**
   Generating Panels 1, 2, and 3 as three separate API calls triples latency and cost (`$0.1008` vs `$0.0336`) and risks subtle pose/lighting drift. Generating a single **2×2 or 1×3 panel sheet** in one `gemini-nano-banana-3` call gives near-perfect character and palette consistency in 1 request.
2. **House Style & Character Anchor Sheet (Multi-Exhibit Continuity):**
   For recurring characters across multiple exhibits in a lecture (e.g., *Dr. Ascleon* or a recurring patient vignette), store a static canonical reference sheet in R2 (e.g., `style-anchors/dr-ascleon-sheet-v1.png`) and attach it as an `image` input block. Per official specs, `gemini-nano-banana-3` fuses up to **14 reference images** (up to **4 characters** and **10 objects**) ([Use up to 14 reference images](https://aistudio.google.com/docs/image-generation.md#use-14-images)).
3. **Ascleon Medical Comic Prompt Contract:**
   - **Art Direction:** *"Clean editorial graphic-novel / Google NotebookLM-style educational illustration on warm off-white paper (#FCFBF8). Crisp charcoal ink outlines (#18181B), flat cel-shading with limited clinical palette: calm slate-blue (#2563EB) for normal physiology/therapy and crimson (#DC2626) for pathology/insult, warm amber (#EA580C) highlights."*
   - **Framing & Panel Rules:** *"Exact 3-panel horizontal comic strip separated by crisp 16px white gutters"* (or *"2x2 grid"*). Explicitly enumerate Panel 1 / Panel 2 / Panel 3 visual metaphor, character pose, and action (never abstract prose).
   - **Semantic Negative Guardrails:** *"Artwork only: blank uncluttered sky or wall space in the upper 25% of each panel; surfaces, signs, clipboards, and whiteboards remain blank or purely iconic without letters, digits, speech bubbles, labels, or logos."*
4. **API Parameter Guardrails (from Official Docs):**
   - Pass `response_format: { type: "image", mime_type: "image/png", aspect_ratio: "16:9", image_size: "1K" }` (or `"image/jpeg"` — note `gemini-nano-banana-3` defaults to `image/jpeg` when omitted unless transparency is requested; transparent PNG requires `mime_type: "image/png"`).
   - Control cost/latency via `generation_config: { thinking_level: "minimal" }` (or `"medium"` for complex multi-panel medical analogies).
   - **Omit `generation_config.max_output_tokens`** — official docs explicitly warn this parameter is unsupported on Nano Banana and setting it can cause incomplete or failed requests ([Limitations](https://aistudio.google.com/docs/image-generation.md#limitations)).
   - **Omit `temperature` and `top_p`** — deprecated in Interactions API for Nano Banana and do not govern image diffusion sampling.

---

## 5. Pre-Lecture Preload Window, Serverless Constraints & R2 Caching

### 5.1 Preload Window Orchestration

In Ascleon today, `POST /api/lecturer/sessions` targets **`<8s` Time-to-First-Voice** (`docs/designs/ai-lecturer-canvas.md`) and `hooks/useLecturerSession.ts` triggers `POST /api/lecturer/sessions/[sessionId]/prewarm` (`maxDuration = 60`) in the background immediately upon session start.

- **Critical Constraint:** Do **not** block `POST /api/lecturer/sessions` (Beat 0) on raster image generation, and do **not** run 3–4 sequential image requests inside a single `maxDuration = 60` route.
- **Recommended Preload Execution Pattern:**
  1. `POST /api/lecturer/sessions/[sessionId]/prewarm` (~2–4s): Runs one fast structured LLM call (`gemini-4-hydrogen`) that plans the `roadmap` plus **2–4 `Visual Exhibit` specs** (`exhibitSpecs[]` containing `id`, `visualKind`, `layout`: `"1x3" | "2x2" | "single"`, `aspectRatio`, `textFreePrompt`, and per-language `comicPanels` / `calloutHints`). Returns immediately with `status: "loading"` exhibits (or hydrated cache hits!).
  2. **Cache Lookup First:** Compute `exhibitHash = sha256(PIPELINE_VERSION + modelId + aspectRatio + canonicalTextFreePrompt)` and check MongoDB (`LessonBoard` / `VisualExhibitCache` index) before calling Gemini.
  3. **Parallel Fan-Out Inside the Preload Window:** For cache misses, fan out **1 HTTP request / background job per exhibit** in parallel (either client-orchestrated parallel calls to `POST .../generate-visual` with `maxDuration = 60` per route, or a durable queue/worker such as QStash/Inngest if generating before the student enters the `Lecture Stage`).
  4. **Latency Fit:** At `image_size: "1K"` and `thinking_level: "minimal"`/`"medium"`, interactive Gemini image generation averages **~9–36s** (whereas `4K`/`8K` or `layer_decomposition` can take up to 300s). Running 2–4 `1K` exhibits **in parallel** completes in **~15–40s wall-clock**—well inside a pre-lecture preload window or while Dr. Ascleon delivers Beat 0–1 (typically 45–90s).
  5. **Rate Limits:** Gemini Tier 1 allows **100 RPM / 500K TPM / 1,000 RPD** on `gemini-nano-banana-3`; Tier 2 scales to **1,000 RPM / 15,000 RPD** ([Rate Limits](https://aistudio.google.com/docs/rate-limits.md)).
  6. **Graceful Degradation:** While `status === "loading"`, `VisualSketchComicNode` shows the prewarmed `comicPanels` / caption text immediately with a skeleton shimmer; if an exhibit hits a 45s timeout or 429, fall back to `gemini-nano-banana-2.1` or `gemini-3.1-flash-lite-image` (`<2s`) or render `BoardOp` / `SketchLayer`.

### 5.2 Cloudflare R2 Caching & Storage Architecture

Reuse `uploadWhiteboardAsset` in [`lib/whiteboard/blob.ts`](../../lib/whiteboard/blob.ts) (`r2Client`, `R2_BUCKET`, `R2_PUBLIC_BASE`) with sharp/WebP transcoding (optional server-side `sharp` conversion from returned PNG/JPEG to compressed WebP `q=82`, reducing payload from ~1 MB PNG to ~120–250 KB WebP for fast mobile loading):

1. **Canonical Keying & Cross-Language Sharing:**
   - **Shared Catalog Books (`!book.clerkId || book.clerkId === "sample" || book.clerkId === "system"`):**
     `exhibits/v${PIPELINE_VERSION}/${bookContentHash}/${scopeHash}/${exhibitHash}.webp`
     *Key invariant:* `exhibitHash` hashes the **English canonical visual prompt + layout + model + aspect ratio**, **not** `clerkId` or `language`. An `ar` student benefits from an exhibit pre-generated by an `en` student (and vice versa), serving only the localized `comicPanels` / `calloutOverlays` text from `LessonBoard`.
   - **Private User PDFs:** Scope keys under `exhibits/private/${ownerClerkId}/${bookId}/${scopeHash}/${exhibitHash}.webp` and serve via signed R2 GET URLs (`@aws-sdk/s3-request-presigner`, already in `lib/storage/index.ts`) or Ascleon's authenticated storage proxy (`/api/storage/file`) to prevent cross-tenant exposure on public `*.r2.dev` URLs.
   - **HTTP Cache Headers:** Upload with `CacheControl: "public, max-age=31536000, immutable"` (content-addressed hash key means objects never mutate in place).
2. **Cloudflare R2 Pricing & Economics** (per [Cloudflare R2 Pricing](https://developers.cloudflare.com/r2/pricing/), updated December 8, 2026):
   - **Monthly Free Tier (Standard Storage):** `10 GB-month` storage, `1,000,000` Class A ops (`PutObject`), `10,000,000` Class B ops (`GetObject`), **unlimited `$0.00` egress**.
   - **Paid Overage Rates:** Storage `$0.015/GB-month` (`$0.0185/GB-month` effective Jan 1, 2027 for new pay-as-you-go / Mar 15, 2027 for existing); Class A `$4.50/1M`; Class B `$0.36/1M`; Egress **`$0.00`**.
   - **Capacity Example:** At ~200 KB per WebP exhibit, the 10 GB R2 Free Tier stores **~50,000 unique exhibits** at **$0.00/month** with zero bandwidth charges.
   - **Lifecycle Cleanup:** Pair with `LessonBoard.lastAccessedAt` (90-day TTL sweep) and/or R2 bucket lifecycle expiration rules on stale unpinned exhibits.

---

## 6. Latency & Cost Budget per Lecture

Assumptions for one `Lecture Scope` (10–25 textbook pages, 6–12 `Lecture Beats`, containing **2 to 4 generated `Visual Exhibits`**: e.g., 1–2 NotebookLM-style multi-panel analogy comics + 1–2 clinical/conceptual medical illustrations; remaining beats use deterministic `BoardOp`, `pdf_figure`, `clinical_card`, and `quiz` nodes):

| Item | Unit Spec / Model | Cache Miss Cost (2 Exhibits) | Cache Miss Cost (4 Exhibits) | Cache Hit Cost | Batch API Offline Seeding (4 Exhibits) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Exhibit Pre-Plan (Prompt + Captions)** | `gemini-4-hydrogen` (~3K in / 1.5K out) | `$0.0158` | `$0.0158` | `$0.00` | `$0.0079` |
| **Raster Image Generation (1K)** | `gemini-nano-banana-3` (`1,120` img tok + ~300 in tok) | **`$0.0681`** (`2 × $0.0341`) | **`$0.1362`** (`4 × $0.0341`) | `$0.00` | **`$0.0681`** (`generateContent` Batch 50% off) |
| **Multimodal QA + Callout Coordinates** | `gemini-3.5-flash-lite` (~1.2K in / 200 out per exhibit) | `$0.0017` | `$0.0034` | `$0.00` | `$0.0017` |
| **R2 Storage & Egress** | ~200 KB WebP × exhibits (`$0.00` egress) | `~$0.00` | `~$0.00` | `~$0.00` | `~$0.00` |
| **Total Visual Pipeline Cost / Lecture** | | **`~$0.086`** | **`~$0.155`** | **`$0.00`** | **`~$0.078`** |

- **Image-only API cost:** **`$0.067` (2 exhibits) to `$0.134` (4 exhibits)** per uncached lecture (`gemini-nano-banana-3` @ 1K). Using `gemini-3-pro-image` (`$0.134`/1K) would cost **`$0.268`–`$0.536`** for the image calls alone (4× higher).
- **Offline Batch Seeding Note:** The Gemini Batch API (`50%` discount, 24h target turnaround) supports `generateContent` only ([Batch API](https://aistudio.google.com/docs/batch-api.md)), not `/v1beta/interactions`. Ascleon can run an overnight Batch API script via `generateContent` to pre-seed popular catalog medical textbooks at `$0.0168/exhibit`, while using `/v1beta/interactions` (with `gemini-nano-banana-3`) for interactive pre-lecture preloads.
- **Latency Summary:**
  - **Beat 0 Time-to-First-Voice:** Unchanged (`<8s` miss / `<1.5s` hit) because image generation is decoupled from session start.
  - **Pre-Lecture Preload Wall-Clock (Parallel 1K, `thinking_level: "minimal"`/`"medium"`):** **~15–40 seconds** for 2–4 exhibits (plus ~1–2s `gemini-3.5-flash-lite` anchor pass and `<0.5s` R2 `PutObject`), finishing comfortably before the student advances past Beats 0–1.

---

## 7. Recommended Implementation Deltas (For Follow-On Tickets)

1. **`types/lecturer.ts`:** Add optional fields to `LiveCanvasArtifact`:
   - `imageUrl?: string` (R2 CDN or signed proxy URL)
   - `imageAspectRatio?: "16:9" | "4:3" | "1:1" | "4:1"`
   - `panelLayout?: "single" | "1x3" | "2x2"`
   - `comicPanels?: Array<{ badge?: string; caption: string; speechBubble?: string; speaker?: string }>`
   - `calloutOverlays?: Array<{ id: string; xPct: number; yPct: number; labelX?: number; labelY?: number; label: string; tone?: "normal" | "pathology" | "neutral" }>`
2. **`lib/whiteboard/image-exhibit.ts` (New):** Implement `generateMedicalVisualExhibit()` calling `POST /v1beta/interactions` with `model: "gemini-nano-banana-3"`, `response_format: { type: "image", mime_type: "image/png", aspect_ratio, image_size: "1K" }`, `generation_config: { thinking_level: "medium" }` (omitting `max_output_tokens`, `temperature`, `top_p`), optional `gemini-3.5-flash-lite` QA + coordinate anchor pass, WebP optimization, and canonical R2 upload via `uploadWhiteboardAsset()`.
3. **`app/api/lecturer/sessions/[sessionId]/prewarm/route.ts` & `generate-visual/route.ts`:** Extend `prewarm` to plan 2–4 `exhibitSpecs` (and return cached R2 URLs immediately on hit); update `generate-visual` (`maxDuration = 60`) to invoke `generateMedicalVisualExhibit()` for `analogy_comic` / `medical_illustration` (preserving `sketch.ts` only as an offline/instant fallback).
4. **`components/lecturer/nodes/VisualSketchComicNode.tsx`:** Render `artifact.imageUrl` inside a responsive container with:
   - RTL-aware (`resolveTextDirection`) 1×3 or 2×2 speech-bubble overlays using `<BiDiText />` for `analogy_comic`,
   - SVG leader-line callout pins (`calloutOverlays`) with an interactive "Hide/Show Labels" recall toggle for medical illustrations, and
   - Clean fallback to `pdf_figure` or `SketchLayer`.

---

## 8. Primary Sources & Local Files Inspected

### Official Primary Documentation
- Google AI Studio — Nano Banana Image Generation Guide: https://ai.google.com/gemini-api/docs/image-generation (Markdown spec: https://aistudio.google.com/docs/image-generation.md)
- Google AI Studio — Gemini Nano Banana 3 Model & Pricing: https://aistudio.google.com/docs/models/gemini-nano-banana-3.md
- Google AI Studio — Gemini Nano Banana 2.1 Model & Pricing: https://aistudio.google.com/docs/models/gemini-nano-banana-2.1.md
- Google AI Studio — Gemini 3.1 Flash Lite Image Model & Pricing: https://aistudio.google.com/docs/models/gemini-3.1-flash-lite-image.md
- Google AI Studio — Gemini 3.1 Flash Image Model & Pricing: https://aistudio.google.com/docs/models/gemini-3.1-flash-image.md
- Google AI Studio — Gemini 3 Pro Image Model & Pricing: https://aistudio.google.com/docs/models/gemini-3-pro-image.md
- Google AI Studio — Gemini API Pricing: https://ai.google.dev/gemini-api/docs/pricing
- Google AI Studio — Latest Gemini Models: https://aistudio.google.com/docs/latest-model.md
- Google AI Studio — Model Deprecations & Shutdowns (Imagen 3/4, Gemini legacy): https://aistudio.google.com/docs/deprecations.md
- Google AI Studio — Rate Limits: https://aistudio.google.com/docs/rate-limits.md
- Google AI Studio — Batch API: https://aistudio.google.com/docs/batch-api.md
- Cloudflare R2 — Official Pricing (updated Dec 8, 2026): https://developers.cloudflare.com/r2/pricing/
- Recraft — Official Pricing: https://www.recraft.ai/pricing
- Black Forest Labs — Official Pricing: https://bfl.ai/pricing

### Repository Files Inspected
- `lib/whiteboard/sketch.ts`
- `lib/whiteboard/ai-client.ts`
- `lib/whiteboard/blob.ts`
- `lib/storage/index.ts`
- `app/api/lecturer/sessions/[sessionId]/generate-visual/route.ts`
- `app/api/lecturer/sessions/[sessionId]/prewarm/route.ts`
- `app/api/lecturer/sessions/route.ts`
- `components/lecturer/nodes/VisualSketchComicNode.tsx`
- `components/ui/BiDiText.tsx`
- `hooks/useLecturerSession.ts`
- `lib/lecturer/live-director.ts`
- `database/models/lecture-session.model.ts`
- `types/lecturer.ts`
- `next.config.ts`
- `GLOSSARY.md`
- `docs/designs/ai-lecturer-canvas.md`
- `docs/whiteboard-decision.md`
