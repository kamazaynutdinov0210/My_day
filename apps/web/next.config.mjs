/** @type {import('next').NextConfig} */
import path from "path";

// Next.js dev mode (React Refresh / webpack HMR) evaluates modules with
// `eval`, so the CSP must allow 'unsafe-eval' outside production — without
// it, hydration silently fails in `pnpm dev` and no client JS runs.
const isDev = process.env.NODE_ENV !== "production";
const scriptSrc = `'self' https://accounts.google.com 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`;
const contentSecurityPolicy = `default-src 'self'; script-src ${scriptSrc}; style-src 'self' 'unsafe-inline' https://accounts.google.com; frame-src https://accounts.google.com; connect-src 'self' https://accounts.google.com; img-src 'self' data: https://*.googleusercontent.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`;

const nextConfig = {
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
          { key: 'Content-Security-Policy', value: contentSecurityPolicy },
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