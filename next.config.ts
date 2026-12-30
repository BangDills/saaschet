import type { NextConfig } from "next";

const contentSecurityPolicy = [
  "default-src 'self'",
  // Avatars + lobehub icons + GitHub + Supabase storage + user uploads.
  "img-src 'self' data: blob: https:",
  // Tailwind injects styles at runtime; Next also uses inline styles.
  "style-src 'self' 'unsafe-inline' https://*.zdassets.com",
  // Next hydration needs inline scripts in production.
  // Zendesk Web Widget loads its snippet from static.zdassets.com.
  "script-src 'self' 'unsafe-inline' https://*.zdassets.com https://*.zendesk.com https://*.smooch.io",
  // API + Supabase realtime + GitHub.
  "connect-src 'self' https://api.fireworks.ai https://*.supabase.co wss://*.supabase.co https://api.github.com https://*.zendesk.com https://*.zdassets.com https://*.zdusercontent.com https://*.smooch.io https://*.twilio.com https://*.sentry.io wss://*.zendesk.com wss://*.smooch.io wss://voice-js.roaming.twilio.com https://*.zopim.com wss://*.zopim.com",
  "frame-src https://*.zendesk.com https://*.zdassets.com https://*.smooch.io",
  "media-src 'self' https://static.zdassets.com",
  "worker-src 'self' blob: https://*.zdassets.com",
  "font-src 'self' data: https://*.zdassets.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders: { key: string; value: string }[] = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  { key: "X-DNS-Prefetch-Control", value: "on" },
];

const nextConfig: NextConfig = {
  // Build a self-contained server (.next/standalone) for Docker/Coolify deploys
  // — bundles only runtime deps so the image stays small and starts fast.
  output: "standalone",
  // Cap build workers. Default is one per CPU core; on a small builder
  // container that fans out into many memory-hungry workers and the build gets
  // OOM-killed with no stack trace (the log just stops after "Creating an
  // optimized production build ..."). Two workers keeps peak memory inside a
  // modest builder; NODE_OPTIONS in the Dockerfile caps the heap too.
  experimental: {
    cpus: 2,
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
