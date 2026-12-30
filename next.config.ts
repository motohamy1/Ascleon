import type { NextConfig } from "next";

function buildLiveKitConnectSources(): string[] {
  const sources = new Set<string>([
    "https://*.livekit.cloud",
    "wss://*.livekit.cloud",
  ]);
  if (process.env.NODE_ENV !== "production") {
    sources.add("http://localhost:7880");
    sources.add("ws://localhost:7880");
    sources.add("http://127.0.0.1:7880");
    sources.add("ws://127.0.0.1:7880");
  }
  const rawUrl = (process.env.LIVEKIT_URL || "").trim();
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      const isSecure = parsed.protocol === "wss:" || parsed.protocol === "https:";
      sources.add(`${isSecure ? "wss:" : "ws:"}//${parsed.host}`);
      sources.add(`${isSecure ? "https:" : "http:"}//${parsed.host}`);
    } catch {
      // Ignore invalid URL in env
    }
  }
  return Array.from(sources);
}

const liveKitConnectSources = buildLiveKitConnectSources().join(" ");

const ContentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.clerk.accounts.dev https://*.clerk.com https://clerk.ascleon.app https://challenges.cloudflare.com https://unpkg.com https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.clerk.com https://img.clerk.com https://covers.openlibrary.org https://*.public.blob.vercel-storage.com https://*.blob.vercel-storage.com https://*.r2.dev https://*.backblazeb2.com https://res.cloudinary.com",
  "media-src 'self' data: blob: https://*.public.blob.vercel-storage.com https://*.blob.vercel-storage.com https://*.r2.dev https://*.backblazeb2.com https://res.cloudinary.com",
  "worker-src 'self' blob: https://unpkg.com",
  `connect-src 'self' blob: https://*.clerk.accounts.dev https://*.clerk.com https://clerk.ascleon.app https://challenges.cloudflare.com https://api.vapi.ai wss://*.vapi.ai https://generativelanguage.googleapis.com wss://generativelanguage.googleapis.com ${liveKitConnectSources} https://*.public.blob.vercel-storage.com https://*.blob.vercel-storage.com https://*.r2.dev https://*.backblazeb2.com https://res.cloudinary.com https://unpkg.com`,
  "frame-src 'self' https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com",
  "upgrade-insecure-requests",
].join("; ");

const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "SAMEORIGIN",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)",
  },
  {
    key: "X-DNS-Prefetch-Control",
    value: "on",
  },
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin-allow-popups",
  },
  {
    key: "Content-Security-Policy",
    value: ContentSecurityPolicy,
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  experimental: {
    memoryBasedWorkersCount: true,
    ...(process.env.NEXT_BUILD_CPUS ? { cpus: Number(process.env.NEXT_BUILD_CPUS) } : {}),
    serverActions: {
      bodySizeLimit: '50mb',
    },
    proxyClientMaxBodySize: '50mb',
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'covers.openlibrary.org' },
      { protocol: 'https', hostname: '**.public.blob.vercel-storage.com' },
      { protocol: 'https', hostname: '**.r2.dev' },
      { protocol: 'https', hostname: '**.backblazeb2.com' },
      { protocol: 'https', hostname: 'res.cloudinary.com' },
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
