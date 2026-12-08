const PROXYABLE_HOST_SUFFIXES = [
  ".blob.vercel-storage.com",
  ".r2.dev",
  ".backblazeb2.com",
];

/**
 * Resolves a study source PDF URL to a same-origin Range-capable proxy URL when hosted
 * on cross-origin object storage that omits CORS Expose-Headers / Range preflight headers.
 */
export function resolvePdfLoadUrl(rawUrl: string): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";

  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("data:")
  ) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (parsed.protocol !== "https:") {
    return trimmed;
  }

  const host = parsed.hostname.toLowerCase();
  const shouldProxy = PROXYABLE_HOST_SUFFIXES.some(
    (suffix) => host.endsWith(suffix) && host.length > suffix.length
  );

  if (!shouldProxy) {
    return trimmed;
  }

  return `/api/storage/file?url=${encodeURIComponent(trimmed)}`;
}
