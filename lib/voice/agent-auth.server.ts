import "server-only";
import crypto from "node:crypto";

export interface VoiceAgentTokenPayload {
  userId: string;
  bookId?: string;
  exp: number;
}

function getSigningSecret(): string | null {
  const secret = (process.env.LIVEKIT_API_SECRET || "").trim();
  return secret.length > 0 ? secret : null;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(input: string): Buffer | null {
  if (!input || !/^[A-Za-z0-9\-_]+$/.test(input)) return null;
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const withPad = mod === 0 ? padded : padded + "=".repeat(4 - mod);
  try {
    return Buffer.from(withPad, "base64");
  } catch {
    return null;
  }
}

export function signVoiceAgentToken(params: {
  userId: string;
  bookId?: string;
  ttlSeconds?: number;
}): string {
  const secret = getSigningSecret();
  if (!secret) {
    throw new Error("LIVEKIT_API_SECRET is required to sign voice agent tokens.");
  }
  const ttlMs = Math.max(60, params.ttlSeconds ?? 1800) * 1000;
  const payload: VoiceAgentTokenPayload = {
    userId: params.userId,
    bookId: params.bookId ? params.bookId.trim() || undefined : undefined,
    exp: Date.now() + ttlMs,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest();
  return `${encodedPayload}.${base64UrlEncode(sig)}`;
}

export function verifyVoiceAgentToken(
  token: string | null | undefined
): { userId: string; bookId?: string } | null {
  if (!token || typeof token !== "string") return null;
  const secret = getSigningSecret();
  if (!secret) return null;

  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf(".")) return null;

  const encodedPayload = token.slice(0, dotIdx);
  const encodedSig = token.slice(dotIdx + 1);
  const actualSig = base64UrlDecode(encodedSig);
  if (!actualSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest();

  if (actualSig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(actualSig, expectedSig)) return null;

  const payloadBuf = base64UrlDecode(encodedPayload);
  if (!payloadBuf) return null;

  try {
    const parsed = JSON.parse(payloadBuf.toString("utf8")) as Partial<VoiceAgentTokenPayload>;
    if (!parsed || typeof parsed.userId !== "string" || !parsed.userId.trim()) {
      return null;
    }
    if (typeof parsed.exp !== "number" || !Number.isFinite(parsed.exp) || parsed.exp <= Date.now()) {
      return null;
    }
    return {
      userId: parsed.userId,
      bookId: typeof parsed.bookId === "string" && parsed.bookId.trim() ? parsed.bookId.trim() : undefined,
    };
  } catch {
    return null;
  }
}
