import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

interface HealthCacheEntry {
  available: boolean;
  configured: boolean;
  reason: string;
  checkedAt: number;
}

const CACHE_TTL_MS = 15_000;
const globalForLkHealth = globalThis as typeof globalThis & {
  __ascleonLiveKitHealth?: HealthCacheEntry;
};

/**
 * Lightweight LiveKit readiness check.
 * Checks env configuration and TCP/HTTP reachability of the LiveKit control endpoint
 * (never blocks the UI for 22-45s waiting for an offline worker).
 */
export async function GET() {
  const livekitUrl = (process.env.LIVEKIT_URL || "").trim();
  const apiKey = (process.env.LIVEKIT_API_KEY || "").trim();
  const apiSecret = (process.env.LIVEKIT_API_SECRET || "").trim();
  const workerEnabled = (process.env.LIVEKIT_WORKER_ENABLED || "").trim().toLowerCase();

  if (!livekitUrl || !apiKey || !apiSecret) {
    return NextResponse.json(
      { available: false, configured: false, reason: "livekit_not_configured" },
      { status: 200 }
    );
  }

  // Explicitly disabled unless operator opts in or confirms worker is running
  if (workerEnabled === "false" || workerEnabled === "0") {
    return NextResponse.json(
      { available: false, configured: true, reason: "livekit_worker_disabled" },
      { status: 200 }
    );
  }

  const now = Date.now();
  const cached = globalForLkHealth.__ascleonLiveKitHealth;
  if (cached && now - cached.checkedAt < CACHE_TTL_MS) {
    return NextResponse.json(
      {
        available: cached.available,
        configured: cached.configured,
        reason: cached.reason,
        cached: true,
      },
      { status: 200 }
    );
  }

  // Probe explicit worker health URL first, then local dev worker port, then explicit env flag
  const workerHealthUrl = (process.env.LIVEKIT_WORKER_HEALTH_URL || "").trim();
  const isDev = process.env.NODE_ENV !== "production";
  const localWorkerPort = Number(process.env.LIVEKIT_WORKER_PORT || 7891);
  const probeUrl =
    workerHealthUrl ||
    (isDev && Number.isFinite(localWorkerPort) && localWorkerPort > 0
      ? `http://127.0.0.1:${localWorkerPort}/`
      : "");

  let available = false;
  let reason = "livekit_worker_offline";

  if (probeUrl) {
    try {
      const res = await fetch(probeUrl, {
        method: "GET",
        signal: AbortSignal.timeout(750),
      });
      available = res.ok;
      reason = res.ok
        ? workerHealthUrl
          ? "worker_healthy"
          : "local-worker"
        : `worker_http_${res.status}`;
    } catch {
      available = false;
      reason = workerHealthUrl ? "worker_unreachable" : "livekit_worker_offline";
    }
  } else if (workerEnabled === "true" || workerEnabled === "1") {
    available = true;
    reason = "worker_enabled_env";
  } else {
    reason = "livekit_worker_unconfirmed";
  }

  globalForLkHealth.__ascleonLiveKitHealth = {
    available,
    configured: true,
    reason,
    checkedAt: now,
  };

  return NextResponse.json(
    { available, configured: true, reason },
    { status: 200 }
  );
}
