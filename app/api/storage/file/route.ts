import { NextRequest, NextResponse } from "next/server";
import { buildSafeErrorResponse } from "@/lib/security/error-handler";
import { isAllowedStorageUrl } from "@/lib/security/sanitize";

const VALID_RANGE_RE = /^bytes=\d*-\d*$/i;
const REDIRECT_STATUSES = new Set([301, 302, 307, 308]);

function isPrivateVercelBlobHost(hostname: string): boolean {
  return hostname.toLowerCase().endsWith(".private.blob.vercel-storage.com");
}

function getPrivateBlobToken(): string {
  const token =
    process.env.BLOB_READ_WRITE_TOKEN ||
    process.env.BLOB_ASCLEON_READ_WRITE_TOKEN;
  if (!token) {
    throw new Error("Blob storage token is not configured for private blob access.");
  }
  return token;
}

function buildUpstreamHeaders(
  targetParsedUrl: URL,
  method: "GET" | "HEAD",
  rangeHeader: string | null
): Headers {
  const headers = new Headers();
  if (isPrivateVercelBlobHost(targetParsedUrl.hostname)) {
    headers.set("Authorization", `Bearer ${getPrivateBlobToken()}`);
  }
  if (method === "GET" && rangeHeader) {
    headers.set("Range", rangeHeader);
  }
  return headers;
}

async function fetchAllowlistedUpstream(
  initialUrl: URL,
  method: "GET" | "HEAD",
  rangeHeader: string | null,
  signal?: AbortSignal
): Promise<{ response: Response; finalParsedUrl: URL }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop < 2; hop++) {
    const upstreamHeaders = buildUpstreamHeaders(currentUrl, method, rangeHeader);
    const res = await fetch(currentUrl.toString(), {
      method,
      headers: upstreamHeaders,
      redirect: "manual",
      signal,
    });

    if (!REDIRECT_STATUSES.has(res.status)) {
      return { response: res, finalParsedUrl: currentUrl };
    }

    const location = res.headers.get("location");
    res.body?.cancel().catch(() => {});

    if (!location || hop === 1) {
      throw new Error(`Unexpected redirect response (${res.status}) from storage upstream.`);
    }

    let resolvedRedirect: URL;
    try {
      resolvedRedirect = new URL(location, currentUrl);
    } catch {
      throw new Error("Invalid redirect URL returned from storage upstream.");
    }

    const redirectCheck = isAllowedStorageUrl(resolvedRedirect.toString());
    if (!redirectCheck.allowed || !redirectCheck.parsed) {
      throw new Error("Storage upstream redirected to a disallowed host.");
    }

    currentUrl = redirectCheck.parsed;
  }

  throw new Error("Storage upstream exceeded redirect limit.");
}

function copyCommonProxyHeaders(
  sourceHeaders: Headers,
  isPrivateBlob: boolean
): Headers {
  const headers = new Headers();
  headers.set(
    "Content-Type",
    sourceHeaders.get("content-type") || "application/octet-stream"
  );
  headers.set(
    "Accept-Ranges",
    sourceHeaders.get("accept-ranges") || "bytes"
  );

  for (const name of ["content-length", "content-range", "etag", "last-modified"] as const) {
    const val = sourceHeaders.get(name);
    if (val) {
      headers.set(name, val);
    }
  }

  headers.set(
    "Cache-Control",
    isPrivateBlob
      ? "private, max-age=3600"
      : "public, max-age=31536000, immutable"
  );
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set(
    "Access-Control-Expose-Headers",
    "Accept-Ranges, Content-Length, Content-Range, Content-Encoding"
  );
  return headers;
}

async function handleStorageProxy(
  req: NextRequest,
  method: "GET" | "HEAD"
): Promise<Response> {
  try {
    const { searchParams } = new URL(req.url);
    const targetUrl = searchParams.get("url") || searchParams.get("key");

    if (!targetUrl) {
      return NextResponse.json({ error: "Missing url parameter" }, { status: 400 });
    }

    const urlCheck = isAllowedStorageUrl(targetUrl);
    if (!urlCheck.allowed || !urlCheck.parsed) {
      return NextResponse.json(
        { error: "Invalid or disallowed storage URL" },
        { status: 400 }
      );
    }

    const rawRange = req.headers.get("range")?.trim() || null;
    const rangeHeader =
      rawRange && VALID_RANGE_RE.test(rawRange) ? rawRange : null;

    let { response: upstream, finalParsedUrl } = await fetchAllowlistedUpstream(
      urlCheck.parsed,
      method,
      rangeHeader,
      req.signal
    );

    // Defensive fallback if an upstream storage endpoint rejects HEAD with 405
    if (method === "HEAD" && upstream.status === 405) {
      upstream.body?.cancel().catch(() => {});
      const probeResult = await fetchAllowlistedUpstream(
        urlCheck.parsed,
        "GET",
        "bytes=0-0",
        req.signal
      );
      upstream = probeResult.response;
      finalParsedUrl = probeResult.finalParsedUrl;

      if (upstream.status === 206 || upstream.ok) {
        const contentRange = upstream.headers.get("content-range") || "";
        const totalMatch = /bytes\s+\d+-\d+\/(\d+)/i.exec(contentRange);
        const isPrivate = isPrivateVercelBlobHost(finalParsedUrl.hostname);
        const headers = copyCommonProxyHeaders(upstream.headers, isPrivate);
        headers.delete("content-range");
        if (totalMatch?.[1]) {
          headers.set("Content-Length", totalMatch[1]);
        }
        headers.set("Accept-Ranges", "bytes");
        upstream.body?.cancel().catch(() => {});
        return new Response(null, { status: 200, headers });
      }
    }

    if (upstream.status === 404) {
      upstream.body?.cancel().catch(() => {});
      return NextResponse.json({ error: "File not found in store" }, { status: 404 });
    }

    if (upstream.status === 416) {
      const contentRange = upstream.headers.get("content-range") || "bytes */*";
      upstream.body?.cancel().catch(() => {});
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": contentRange },
      });
    }

    if (!upstream.ok && upstream.status !== 206) {
      const status =
        upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
      upstream.body?.cancel().catch(() => {});
      return NextResponse.json(
        { error: "File unavailable from storage" },
        { status }
      );
    }

    const isPrivate = isPrivateVercelBlobHost(finalParsedUrl.hostname);
    const headers = copyCommonProxyHeaders(upstream.headers, isPrivate);

    if (method === "HEAD") {
      upstream.body?.cancel().catch(() => {});
      return new Response(null, { status: 200, headers });
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch (error) {
    return buildSafeErrorResponse(`${method} /api/storage/file`, error, {
      fallbackMessage: "Failed to load storage file.",
    });
  }
}

export async function HEAD(req: NextRequest) {
  return handleStorageProxy(req, "HEAD");
}

export async function GET(req: NextRequest) {
  return handleStorageProxy(req, "GET");
}
