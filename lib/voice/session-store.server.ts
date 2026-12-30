import "server-only";
import crypto from "node:crypto";

interface StoredVoiceSessionContext {
  userId: string;
  bookId?: string;
  systemInstruction: string;
  activePageText: string;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 15 * 60 * 1000;
const MAX_ENTRIES = 200;

const GLOBAL_STORE_KEY = "__ascleonVoiceSessionStore";

function getStore(): Map<string, StoredVoiceSessionContext> {
  const g = globalThis as typeof globalThis & {
    [GLOBAL_STORE_KEY]?: Map<string, StoredVoiceSessionContext>;
  };
  if (!g[GLOBAL_STORE_KEY]) {
    g[GLOBAL_STORE_KEY] = new Map<string, StoredVoiceSessionContext>();
  }
  return g[GLOBAL_STORE_KEY];
}

function pruneExpired(store: Map<string, StoredVoiceSessionContext>, now: number): void {
  for (const [id, entry] of store.entries()) {
    if (entry.expiresAt <= now) {
      store.delete(id);
    }
  }
}

export function saveVoiceSessionContext(params: {
  userId: string;
  bookId?: string;
  systemInstruction: string;
  activePageText?: string;
  ttlMs?: number;
}): string {
  const store = getStore();
  const now = Date.now();
  pruneExpired(store, now);

  while (store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }

  const sessionId = crypto.randomUUID();
  const ttlMs = params.ttlMs ?? DEFAULT_TTL_MS;
  store.set(sessionId, {
    userId: params.userId,
    bookId: params.bookId ? params.bookId.trim() || undefined : undefined,
    systemInstruction: params.systemInstruction,
    activePageText: params.activePageText ?? "",
    expiresAt: now + ttlMs,
  });

  return sessionId;
}

export function getVoiceSessionContext(
  sessionId: string,
  userId: string
): { systemInstruction: string; activePageText: string } | null {
  const cleanId = sessionId.trim();
  if (!cleanId) return null;

  const store = getStore();
  const entry = store.get(cleanId);
  if (!entry) return null;

  if (entry.expiresAt <= Date.now()) {
    store.delete(cleanId);
    return null;
  }

  if (entry.userId !== userId) {
    return null;
  }

  return {
    systemInstruction: entry.systemInstruction,
    activePageText: entry.activePageText,
  };
}
