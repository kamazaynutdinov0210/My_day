// Content-Security-Policy builder for the web app (V2-10).
//
// Google Identity Services origins are included only when a Google client
// ID is configured (NEXT_PUBLIC_GOOGLE_CLIENT_ID, inlined at build time).
// Without Google sign-in there is nothing to load from accounts.google.com,
// so the policy must not grant it.
//
// Scripts: when the middleware supplies a per-request `nonce`, script-src
// uses `'nonce-…'` and never `'unsafe-inline'` (master-prompt invariant).
// The nonce-less fallback keeps `'unsafe-inline'` only so a static
// `next.config` header can still boot hydration if the middleware is ever
// removed — the middleware in `src/middleware.ts` is the production path.
// `'unsafe-eval'` is dev-only (React Refresh / webpack HMR).
export function buildContentSecurityPolicy({ isDev = false, googleClientId = '', nonce = '' } = {}) {
  const hasGoogle = typeof googleClientId === 'string' && googleClientId.trim().length > 0;
  const google = hasGoogle ? ' https://accounts.google.com' : '';
  const noncePart = typeof nonce === 'string' && nonce.length > 0 ? ` 'nonce-${nonce}'` : " 'unsafe-inline'";
  const scriptSrc = `'self'${google}${noncePart}${isDev ? " 'unsafe-eval'" : ''}`;
  const frameSrc = hasGoogle ? 'https://accounts.google.com' : "'none'";
  const imgSrc = hasGoogle
    ? "'self' data: https://*.googleusercontent.com"
    : "'self' data:";

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    `style-src 'self' 'unsafe-inline'${google}`,
    `frame-src ${frameSrc}`,
    `connect-src 'self'${google}`,
    `img-src ${imgSrc}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
}
