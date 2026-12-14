/** @type {import('next').NextConfig} */
import path from "path";

// The Content-Security-Policy is set per-request by src/middleware.ts with a
// fresh nonce (no 'unsafe-inline' for scripts in production). It must NOT
// also be set here: duplicate CSP headers intersect and would re-introduce
// the weaker policy. Google origins are granted only when
// NEXT_PUBLIC_GOOGLE_CLIENT_ID is set (V2-10).
const nextConfig = {
  // Desktop packaging builds a standalone server bundle; the Docker/server
  // deployment keeps its existing non-standalone output.
  ...(process.env.NEXT_OUTPUT_STANDALONE === "1" ? { output: "standalone" } : {}),
  outputFileTracingRoot: path.resolve(process.cwd()),
  experimental: {
    optimizePackageImports: ["@my-day/ui", "@my-day/types", "@my-day/api-client"],
  },
  poweredByHeader: false,
  // Security headers
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      ...(process.env.NODE_ENV === 'production'
        ? [
            {
              source: '/:path*',
              headers: [
                { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains; preload' },
              ],
            },
          ]
        : []),
    ];
  },
  // Workspace packages ship TypeScript sources.
  transpilePackages: ["@my-day/types", "@my-day/api-client", "@my-day/ui"],

  // The shared packages import their own files as "./x.js" (TypeScript ESM style) while the
  // sources are .ts/.tsx, so webpack must try the TypeScript extensions first.
  webpack(config) {
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js"],
      ".mjs": [".mts", ".mjs"],
    };
    return config;
  },

  // Same-origin /api keeps the HTTP-only session cookie off any cross-site path (no CORS, no tokens in JS).
  async rewrites() {
    const api = process.env.API_URL ?? "http://localhost:3001";
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
};
export default nextConfig;