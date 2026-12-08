import { GoogleGenAI } from "@google/genai";

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 256;

const EMBED_BATCH_SIZE = 20;
const QUERY_CACHE_MAX_ENTRIES = 200;
const QUERY_CACHE_TTL_MS = 10 * 60 * 1000;

interface QueryEmbeddingCacheEntry {
  vector: number[];
  expiresAt: number;
}

const globalForQueryEmbeds = globalThis as typeof globalThis & {
  __ascleonQueryEmbedCache?: Map<string, QueryEmbeddingCacheEntry>;
};

const queryEmbedCache =
  globalForQueryEmbeds.__ascleonQueryEmbedCache ??
  (globalForQueryEmbeds.__ascleonQueryEmbedCache = new Map<
    string,
    QueryEmbeddingCacheEntry
  >());

/**
 * L2-normalizes a vector safely; returns a zero-filled copy if magnitude is 0.
 */
export function normalizeVector(v: ReadonlyArray<number>): number[] {
  if (!Array.isArray(v) || v.length === 0) return [];
  let sumSq = 0;
  for (let i = 0; i < v.length; i++) {
    const val = Number(v[i]) || 0;
    sumSq += val * val;
  }
  const norm = Math.sqrt(sumSq);
  if (norm <= 1e-12) {
    return v.map(() => 0);
  }
  const out = new Array<number>(v.length);
  for (let i = 0; i < v.length; i++) {
    out[i] = (Number(v[i]) || 0) / norm;
  }
  return out;
}

/**
 * Computes cosine similarity between two vectors. Returns 0 on length mismatch or empty input.
 */
export function cosineSimilarity(
  a: ReadonlyArray<number> | undefined | null,
  b: ReadonlyArray<number> | undefined | null
): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = Number(a[i]) || 0;
    const vb = Number(b[i]) || 0;
    dot += va * vb;
    magA += va * va;
    magB += vb * vb;
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  if (denom <= 1e-12) return 0;
  return dot / denom;
}

function parseRetryDelayMs(errMsg: string): number {
  const m =
    errMsg.match(/retryDelay["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?)s/i) ||
    errMsg.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  const secs = m?.[1] ? Number(m[1]) : 20;
  const clamped = Math.max(5_000, Math.min(45_000, Math.ceil(secs * 1000)));
  return clamped + 1000;
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || "");
  return (
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.toLowerCase().includes("quota") ||
    msg.toLowerCase().includes("rate limit")
  );
}

/**
 * Generates normalized Gemini embeddings for an array of texts in batches of 20.
 * Optionally waits and retries once per batch on 429 rate-limit responses when `retryOn429` is true.
 * Returns null cleanly if GEMINI_API_KEY is missing or a batch fails permanently.
 */
export async function embedTexts(
  texts: ReadonlyArray<string>,
  taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY",
  opts?: { timeoutMs?: number; deadlineMs?: number; retryOn429?: boolean }
): Promise<number[][] | null> {
  if (!Array.isArray(texts) || texts.length === 0) return [];
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "your_gemini_api_key_here") return null;

  const ai = new GoogleGenAI({ apiKey });
  const timeoutMs = opts?.timeoutMs ?? 15_000;
  const maxChars = taskType === "RETRIEVAL_DOCUMENT" ? 1200 : 2000;
  const results: number[][] = [];
  let anySucceeded = false;

  for (let start = 0; start < texts.length; start += EMBED_BATCH_SIZE) {
    if (opts?.deadlineMs !== undefined && opts.deadlineMs - Date.now() < 1500) {
      return null;
    }

    const batch = texts
      .slice(start, start + EMBED_BATCH_SIZE)
      .map((t) => (String(t || "").trim() || " ").slice(0, maxChars));

    let attempt = 0;
    while (attempt < 2) {
      attempt++;
      const effectiveTimeout =
        opts?.deadlineMs !== undefined
          ? Math.min(timeoutMs, Math.max(1500, opts.deadlineMs - Date.now()))
          : timeoutMs;

      const abortCtrl = new AbortController();
      const timer = setTimeout(() => abortCtrl.abort(), effectiveTimeout);

      try {
        const resp: any = await Promise.race([
          ai.models.embedContent({
            model: EMBEDDING_MODEL,
            contents: batch,
            config: {
              outputDimensionality: EMBEDDING_DIMENSIONS,
              taskType,
              abortSignal: abortCtrl.signal,
            },
          }),
          new Promise<never>((_, reject) =>
            abortCtrl.signal.addEventListener("abort", () =>
              reject(new Error(`Embedding batch timed out after ${effectiveTimeout}ms`))
            )
          ),
        ]);

        const rawEmbeddings: any[] = Array.isArray(resp?.embeddings)
          ? resp.embeddings
          : resp?.embedding
            ? [resp.embedding]
            : [];

        if (rawEmbeddings.length !== batch.length) {
          return null;
        }

        for (const emb of rawEmbeddings) {
          const vals = Array.isArray(emb?.values) ? emb.values : [];
          if (vals.length === 0) return null;
          results.push(normalizeVector(vals));
        }
        anySucceeded = true;
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || "");
        if (attempt === 1 && opts?.retryOn429 && isRateLimitError(err)) {
          const waitMs = parseRetryDelayMs(msg);
          if (
            opts?.deadlineMs === undefined ||
            Date.now() + waitMs + 4000 < opts.deadlineMs
          ) {
            await new Promise((r) => setTimeout(r, waitMs));
            continue;
          }
        }
        console.warn("[embeddings] embedContent batch note:", msg);
        return null;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return anySucceeded ? results : null;
}

/**
 * Generates (with short in-memory LRU caching) a normalized query embedding vector.
 */
export async function embedQuery(
  query: string,
  opts?: { timeoutMs?: number }
): Promise<number[] | null> {
  const clean = (query || "").trim();
  if (!clean) return null;

  const cacheKey = clean.toLowerCase().slice(0, 500);
  const now = Date.now();
  const cached = queryEmbedCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    queryEmbedCache.delete(cacheKey);
    queryEmbedCache.set(cacheKey, cached);
    return cached.vector;
  }

  const vectors = await embedTexts([clean], "RETRIEVAL_QUERY", {
    timeoutMs: opts?.timeoutMs ?? 4000,
  });
  const vec = vectors?.[0];
  if (!vec || vec.length === 0) return null;

  if (queryEmbedCache.size >= QUERY_CACHE_MAX_ENTRIES) {
    const oldest = queryEmbedCache.keys().next().value;
    if (oldest) queryEmbedCache.delete(oldest);
  }
  queryEmbedCache.set(cacheKey, {
    vector: vec,
    expiresAt: now + QUERY_CACHE_TTL_MS,
  });

  return vec;
}
