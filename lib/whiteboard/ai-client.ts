const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

const COOLDOWN_MS = 180_000;
const DAILY_QUOTA_COOLDOWN_MS = 1_800_000;
const modelCooldownUntil = new Map<string, number>();

export function getGeminiApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    throw new Error("GEMINI_API_KEY is missing or unconfigured on the server.");
  }
  return apiKey;
}

/**
 * Strips markdown code fences and extracts the top-level JSON payload.
 */
export function parseJsonStrict(raw: string): unknown {
  let clean = raw.trim();
  clean = clean.replace(/^```json\s*/i, "").replace(/^```\s*/i, "");
  clean = clean.replace(/\s*```$/i, "").trim();

  try {
    return JSON.parse(clean);
  } catch {
    const objStart = clean.indexOf("{");
    const objEnd = clean.lastIndexOf("}");
    if (objStart !== -1 && objEnd > objStart) {
      return JSON.parse(clean.slice(objStart, objEnd + 1));
    }
    throw new Error("Model output did not contain valid JSON.");
  }
}

interface InteractionOutputPart {
  type?: string;
  text?: string;
  data?: string;
}

interface InteractionStep {
  type?: string;
  content?: InteractionOutputPart[];
}

interface InteractionRestResponse {
  output_text?: string;
  output_audio?: { data?: string };
  outputs?: InteractionOutputPart[];
  steps?: InteractionStep[];
  error?: { message?: string; code?: number };
}

function findInteractionPart(
  payload: InteractionRestResponse | undefined,
  partType: "text" | "audio"
): InteractionOutputPart | undefined {
  if (!payload) return undefined;
  const fromSteps = payload.steps
    ?.flatMap((step) => step.content || [])
    .find((part) => part?.type === partType);
  if (fromSteps) return fromSteps;
  return payload.outputs?.find((part) => part?.type === partType);
}

interface GenerateContentRestResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: { message?: string; code?: number };
}

function isCoolingDown(key: string): boolean {
  const until = modelCooldownUntil.get(key);
  return typeof until === "number" && until > Date.now();
}

function markCooldown(key: string, durationMs = COOLDOWN_MS): void {
  modelCooldownUntil.set(key, Date.now() + durationMs);
}

function markCooldownFromError(key: string, errMsg: string): void {
  const lower = errMsg.toLowerCase();
  if (lower.includes("perday") || lower.includes("per_day") || lower.includes("limit: 20") || lower.includes("limit: 0")) {
    markCooldown(key, DAILY_QUOTA_COOLDOWN_MS);
  } else if (
    lower.includes("429") ||
    lower.includes("503") ||
    lower.includes("500") ||
    lower.includes("timeout") ||
    lower.includes("aborted")
  ) {
    markCooldown(key, COOLDOWN_MS);
  }
}

function clearCooldown(key: string): void {
  modelCooldownUntil.delete(key);
}

async function callGeminiGenerateContentJson(params: {
  apiKey: string;
  model: string;
  prompt: string;
  schema: Record<string, unknown>;
  temperature: number;
  timeoutMs: number;
  thinkingConfig?: Record<string, unknown>;
}): Promise<string> {
  const { apiKey, model, prompt, schema, temperature, timeoutMs, thinkingConfig } = params;
  const resp = await fetch(`${GEMINI_BASE}/models/${model}:generateContent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature,
        responseMimeType: "application/json",
        responseJsonSchema: schema,
        ...(thinkingConfig ? { thinkingConfig } : {}),
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const payload = (await resp.json().catch(() => ({}))) as GenerateContentRestResponse;
  if (!resp.ok) {
    if (resp.status === 429 || resp.status === 503 || resp.status === 500) {
      markCooldown(`gc:${model}`);
    }
    const msg = payload?.error?.message || `HTTP ${resp.status}`;
    throw new Error(`Gemini ${model} failed (${resp.status}): ${msg}`);
  }

  clearCooldown(`gc:${model}`);
  const text =
    payload?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || "")
      .join("")
      .trim() || "";
  if (!text) {
    throw new Error(`Gemini ${model} returned empty text.`);
  }
  return text;
}

async function callGeminiInteractionJson(params: {
  apiKey: string;
  model: string;
  prompt: string;
  schema: Record<string, unknown>;
  timeoutMs: number;
}): Promise<string> {
  const { apiKey, model, prompt, schema, timeoutMs } = params;
  const resp = await fetch(`${GEMINI_BASE}/interactions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      model,
      input: prompt,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema,
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const payload = (await resp.json().catch(() => ({}))) as InteractionRestResponse;
  if (!resp.ok) {
    if (resp.status === 429 || resp.status === 503 || resp.status === 500) {
      markCooldown(`ix:${model}`);
    }
    const msg = payload?.error?.message || `HTTP ${resp.status}`;
    throw new Error(`Gemini interaction ${model} failed (${resp.status}): ${msg}`);
  }

  clearCooldown(`ix:${model}`);
  const fromParts = findInteractionPart(payload, "text")?.text || "";
  const text = (payload?.output_text || fromParts).trim();
  if (!text) {
    throw new Error(`Gemini interaction ${model} returned empty text.`);
  }
  return text;
}

async function callGroqJson(params: {
  apiKey: string;
  model: string;
  prompt: string;
  schema: Record<string, unknown>;
  temperature: number;
  timeoutMs: number;
}): Promise<string> {
  const { apiKey, model, prompt, schema, temperature, timeoutMs } = params;
  const resp = await fetch(GROQ_CHAT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `Return ONLY valid JSON conforming strictly to this JSON Schema:\n${JSON.stringify(schema)}`,
        },
        {
          role: "user",
          content: prompt,
        },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const payload = (await resp.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };

  if (!resp.ok) {
    if (resp.status === 429 || resp.status >= 500) {
      markCooldown(`groq:${model}`);
    }
    const msg = payload?.error?.message || `HTTP ${resp.status}`;
    throw new Error(`Groq ${model} failed (${resp.status}): ${msg}`);
  }

  clearCooldown(`groq:${model}`);
  const text = (payload?.choices?.[0]?.message?.content || "").trim();
  if (!text) {
    throw new Error(`Groq ${model} returned empty JSON.`);
  }
  return text;
}

type ProviderAttempt = {
  key: string;
  baseTimeoutMs: number;
  run: (effectiveTimeoutMs: number) => Promise<string>;
};

/**
 * Runs a structured JSON completion across Gemini REST + Groq with bounded per-provider timeouts
 * (avoiding @google/genai's silent 300s backoff hangs on transient 429/503 responses).
 */
export async function callStructuredJson<T>(params: {
  prompt: string;
  schema: Record<string, unknown>;
  validate: (parsed: unknown) => T;
  temperature?: number;
  timeoutMs?: number;
  totalTimeoutMs?: number;
  reasoningTier?: "fast" | "deep";
}): Promise<{ data: T; model: string }> {
  const {
    prompt,
    schema,
    validate,
    temperature = 0.25,
    timeoutMs = 18_000,
    totalTimeoutMs,
    reasoningTier = "fast",
  } = params;
  const deadline = typeof totalTimeoutMs === "number" ? Date.now() + totalTimeoutMs : null;
  const geminiKey = process.env.GEMINI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;

  const hasGemini = Boolean(geminiKey && geminiKey !== "your_gemini_api_key_here");
  const hasGroq = Boolean(groqKey && groqKey.trim().length > 0);
  if (!hasGemini && !hasGroq) {
    throw new Error("Neither GEMINI_API_KEY nor GROQ_API_KEY is configured on the server.");
  }

  const attempts: ProviderAttempt[] = [];
  if (hasGemini && geminiKey) {
    const primaryGeminiModels: Array<{
      model: string;
      thinkingConfig: Record<string, unknown>;
      capMs: number;
    }> =
      reasoningTier === "deep"
        ? [
            {
              model: "gemini-4-helium",
              thinkingConfig: { thinkingLevel: "low" },
              capMs: 12_000,
            },
            {
              model: "gemini-4-hydrogen",
              thinkingConfig: { thinkingLevel: "low" },
              capMs: 10_000,
            },
            {
              model: "gemini-3-flash-preview",
              thinkingConfig: { thinkingLevel: "medium" },
              capMs: 14_000,
            },
          ]
        : [
            {
              model: "gemini-4-helium",
              thinkingConfig: { thinkingLevel: "minimal" },
              capMs: 9_000,
            },
            {
              model: "gemini-4-hydrogen",
              thinkingConfig: { thinkingLevel: "low" },
              capMs: 9_000,
            },
          ];
    for (const entry of primaryGeminiModels) {
      attempts.push({
        key: `gc:${entry.model}`,
        baseTimeoutMs: Math.min(timeoutMs, entry.capMs),
        run: (effectiveTimeoutMs) =>
          callGeminiGenerateContentJson({
            apiKey: geminiKey,
            model: entry.model,
            prompt,
            schema,
            temperature,
            timeoutMs: effectiveTimeoutMs,
            thinkingConfig: entry.thinkingConfig,
          }),
      });
    }
  }

  // Verified fast Gemini fallback models run BEFORE Groq for large prompts (Groq on_demand caps at ~8k TPM)
  const approxSchemaAndPromptChars = prompt.length + JSON.stringify(schema).length;
  const allowGroqBeforeGeminiFlash = approxSchemaAndPromptChars <= 16_000;

  if (hasGroq && groqKey && allowGroqBeforeGeminiFlash) {
    for (const model of ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"]) {
      attempts.push({
        key: `groq:${model}`,
        baseTimeoutMs: Math.min(timeoutMs, 8_000),
        run: (effectiveTimeoutMs) =>
          callGroqJson({
            apiKey: groqKey,
            model,
            prompt,
            schema,
            temperature,
            timeoutMs: effectiveTimeoutMs,
          }),
      });
    }
  }

  if (hasGemini && geminiKey) {
    const secondaryTimeout = Math.min(timeoutMs, 10_000);
    for (const model of [
      "gemini-3-flash-preview",
      "gemini-3.1-flash-lite",
      "gemini-flash-lite-latest",
      "gemini-3.5-flash-lite",
      "gemini-3.6-flash",
      "gemini-3.5-flash",
      "gemini-3.8-flash",
    ]) {
      if (attempts.some((a) => a.key === `gc:${model}`)) continue;
      attempts.push({
        key: `gc:${model}`,
        baseTimeoutMs: secondaryTimeout,
        run: (effectiveTimeoutMs) =>
          callGeminiGenerateContentJson({
            apiKey: geminiKey,
            model,
            prompt,
            schema,
            temperature,
            timeoutMs: effectiveTimeoutMs,
          }),
      });
    }
    attempts.push({
      key: "ix:gemini-3.8-flash",
      baseTimeoutMs: secondaryTimeout,
      run: (effectiveTimeoutMs) =>
        callGeminiInteractionJson({
          apiKey: geminiKey,
          model: "gemini-3.8-flash",
          prompt,
          schema,
          timeoutMs: effectiveTimeoutMs,
        }),
    });
  }

  // Try non-cooled candidates first, then cooled ones if every model hit recent 429/503
  const ordered = [
    ...attempts.filter((a) => !isCoolingDown(a.key)),
    ...attempts.filter((a) => isCoolingDown(a.key)),
  ];

  const errors: string[] = [];
  for (const candidate of ordered) {
    let effectiveTimeoutMs = candidate.baseTimeoutMs;
    if (deadline !== null) {
      const remaining = deadline - Date.now();
      if (remaining < 2_500) {
        errors.push(`budget_exhausted_before:${candidate.key}`);
        break;
      }
      effectiveTimeoutMs = Math.min(effectiveTimeoutMs, remaining);
    }
    try {
      const raw = await candidate.run(effectiveTimeoutMs);
      const parsed = parseJsonStrict(raw);
      const validated = validate(parsed);
      clearCooldown(candidate.key);
      return { data: validated, model: candidate.key };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      markCooldownFromError(candidate.key, msg);
      errors.push(`${candidate.key}: ${msg}`);
    }
  }

  throw new Error(`All AI JSON providers failed (${errors.slice(0, 6).join(" | ")})`);
}

function pcmToWav(pcmBuffer: Buffer, sampleRate = 24000): Buffer {
  const wavHeader = Buffer.alloc(44);
  const dataSize = pcmBuffer.length;
  const fileSize = dataSize + 36;
  wavHeader.write("RIFF", 0);
  wavHeader.writeUInt32LE(fileSize, 4);
  wavHeader.write("WAVE", 8);
  wavHeader.write("fmt ", 12);
  wavHeader.writeUInt32LE(16, 16);
  wavHeader.writeUInt16LE(1, 20);
  wavHeader.writeUInt16LE(1, 22);
  wavHeader.writeUInt32LE(sampleRate, 24);
  wavHeader.writeUInt32LE(sampleRate * 2, 28);
  wavHeader.writeUInt16LE(2, 32);
  wavHeader.writeUInt16LE(16, 34);
  wavHeader.write("data", 36);
  wavHeader.writeUInt32LE(dataSize, 40);
  return Buffer.concat([wavHeader, pcmBuffer]);
}

export class PinnedTtsModelError extends Error {
  model: string;
  constructor(model: string, causeMessage: string) {
    super(`Pinned TTS model ${model} failed: ${causeMessage}`);
    this.name = "PinnedTtsModelError";
    this.model = model;
  }
}

export const TTS_MODEL_PRIORITY = [
  "gemini-3.8-flash-lite-tts",
  "gemini-3.8-flash-tts",
  "gemini-3.1-flash-tts-preview",
  "gemini-2.5-flash-preview-tts",
] as const;

async function requestGeminiGenerateContentTts(params: {
  apiKey: string;
  model: string;
  text: string;
  style: string;
  voiceId: string;
  timeoutMs: number;
}): Promise<Buffer> {
  const { apiKey, model, text, voiceId, timeoutMs } = params;
  // Direct Gemini TTS models (including gemini-3.8-flash-lite-tts & gemini-3.8-flash-tts)
  // reject systemInstruction and speak contents[0].parts[0].text VERBATIM.
  // Never wrap the transcript in English "Director's Notes" or "Audio Profile" prose,
  // otherwise the narrator literally reads those instructions aloud.
  const spokenOnlyText = text.trim();

  const resp = await fetch(`${GEMINI_BASE}/models/${model}:generateContent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: spokenOnlyText }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voiceId },
          },
        },
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = payload?.error?.message || `HTTP ${resp.status}`;
    if (resp.status === 429 || resp.status === 503 || resp.status === 500) {
      markCooldown(`tts:${model}`, 60_000);
    }
    throw new Error(`HTTP ${resp.status}: ${msg}`);
  }

  const inlineData = payload?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inlineData?.data) {
    throw new Error("TTS generateContent returned no audio data.");
  }

  const pcmBuffer = Buffer.from(inlineData.data, "base64");
  return pcmToWav(pcmBuffer, 24000);
}

async function requestGeminiTtsModel(params: {
  apiKey: string;
  model: string;
  text: string;
  style: string;
  voiceId: string;
  timeoutMs: number;
}): Promise<Buffer> {
  const { apiKey, model, text, style, voiceId, timeoutMs } = params;

  if (model.includes("-tts")) {
    return requestGeminiGenerateContentTts({ apiKey, model, text, style, voiceId, timeoutMs });
  }

  const resp = await fetch(`${GEMINI_BASE}/interactions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      model,
      input: [
        {
          type: "user_input",
          content: [
            {
              type: "text",
              text,
              annotations: [{ type: "speech_metadata", style }],
            },
          ],
        },
      ],
      response_format: {
        type: "audio",
        mime_type: "audio/wav",
        sample_rate: 24000,
      },
      generation_config: {
        speech_config: [{ voice: voiceId }],
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const payload = (await resp.json().catch(() => ({}))) as InteractionRestResponse;
  if (!resp.ok) {
    const msg = payload?.error?.message || `HTTP ${resp.status}`;
    if (resp.status === 404 || resp.status === 400) {
      markCooldown(`tts:${model}`, DAILY_QUOTA_COOLDOWN_MS);
    } else if (resp.status === 503 || resp.status === 500 || resp.status === 429) {
      markCooldown(`tts:${model}`, 35_000);
    }
    throw new Error(`HTTP ${resp.status}: ${msg}`);
  }

  clearCooldown(`tts:${model}`);
  const base64 =
    payload?.output_audio?.data ||
    findInteractionPart(payload, "audio")?.data;

  if (!base64) {
    throw new Error("TTS response contained no audio payload.");
  }

  const wavBuffer = Buffer.from(base64, "base64");
  if (wavBuffer.length <= 44) {
    throw new Error("TTS returned an empty WAV payload.");
  }
  return wavBuffer;
}

/**
 * Synthesizes 24kHz mono WAV speech via Gemini TTS while respecting a lesson-pinned model.
 * When preferredModel is set with strictPin=true, never silently mixes a different model into the same voice track.
 */
export async function callGeminiTtsAudioWithMeta(params: {
  text: string;
  style: string;
  voiceId: string;
  preferredModel?: string;
  strictPin?: boolean;
  allowFallbackOnPinFailure?: boolean;
  timeoutMs?: number;
}): Promise<{ buffer: Buffer; model: string }> {
  const {
    text,
    style,
    voiceId,
    preferredModel,
    strictPin = false,
    allowFallbackOnPinFailure = false,
    timeoutMs = 24_000,
  } = params;
  const apiKey = getGeminiApiKey();

  if (preferredModel && strictPin && !allowFallbackOnPinFailure) {
    try {
      const buffer = await requestGeminiTtsModel({
        apiKey,
        model: preferredModel,
        text,
        style,
        voiceId,
        timeoutMs,
      });
      return { buffer, model: preferredModel };
    } catch (firstErr) {
      const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      if (firstMsg.includes("429") || firstMsg.includes("503")) {
        await new Promise((r) => setTimeout(r, 2200));
        try {
          const buffer = await requestGeminiTtsModel({
            apiKey,
            model: preferredModel,
            text,
            style,
            voiceId,
            timeoutMs,
          });
          return { buffer, model: preferredModel };
        } catch (retryErr) {
          const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          throw new PinnedTtsModelError(preferredModel, retryMsg);
        }
      }
      throw new PinnedTtsModelError(preferredModel, firstMsg);
    }
  }

  const models = [...TTS_MODEL_PRIORITY];
  const baseOrder =
    preferredModel &&
    models.includes(preferredModel as (typeof TTS_MODEL_PRIORITY)[number])
      ? [preferredModel, ...models.filter((m) => m !== preferredModel)]
      : preferredModel
        ? [preferredModel, ...models]
        : models;
  // Respect session voice pin first so transient cooldowns don't silently shift timbre mid-lecture
  const ordered = preferredModel
    ? baseOrder
    : [
        ...baseOrder.filter((m) => !isCoolingDown(`tts:${m}`)),
        ...baseOrder.filter((m) => isCoolingDown(`tts:${m}`)),
      ];

  const deadline = Date.now() + timeoutMs;
  const errors: string[] = [];
  let sawRateLimit = false;
  for (const model of ordered) {
    const isPinnedAttempt = Boolean(preferredModel && model === preferredModel);
    const maxTries = isPinnedAttempt ? 2 : 1;
    for (let attempt = 0; attempt < maxTries; attempt++) {
      const remaining = deadline - Date.now();
      if (remaining < 3_000) {
        errors.push(`budget_exhausted_before:${model}`);
        break;
      }
      try {
        const buffer = await requestGeminiTtsModel({
          apiKey,
          model,
          text,
          style,
          voiceId,
          timeoutMs: remaining,
        });
        return { buffer, model };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("429")) sawRateLimit = true;
        errors.push(`${model}${attempt > 0 ? "-retry" : ""}: ${msg}`);
        if (
          attempt < maxTries - 1 &&
          (msg.includes("429") || msg.includes("503") || msg.includes("500")) &&
          deadline - Date.now() >= 6_000
        ) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        break;
      }
    }
  }

  if (sawRateLimit && deadline - Date.now() >= 6_000) {
    await new Promise((r) => setTimeout(r, 2500));
    for (const model of ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"]) {
      const remaining = deadline - Date.now();
      if (remaining < 3_000) {
        errors.push(`budget_exhausted_before:${model}-retry`);
        break;
      }
      try {
        const buffer = await requestGeminiTtsModel({
          apiKey,
          model,
          text,
          style,
          voiceId,
          timeoutMs: remaining,
        });
        return { buffer, model };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${model}-retry: ${msg}`);
      }
    }
  }

  throw new Error(`TTS synthesis failed (${errors.join(" | ")})`);
}

export async function callGeminiTtsAudio(params: {
  text: string;
  style: string;
  voiceId: string;
  preferredModel?: string;
  strictPin?: boolean;
  timeoutMs?: number;
}): Promise<Buffer> {
  const { buffer } = await callGeminiTtsAudioWithMeta(params);
  return buffer;
}
