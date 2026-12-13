/**
 * Cookie names with `__Host-` support (V2 §4): in production (Secure cookies)
 * the API sets `__Host-`-prefixed names, which browsers only accept with
 * Secure + Path=/ and no Domain. Dev (http) keeps the legacy names, so both
 * are read here. AuthService owns the write side; readers go through these.
 */

export const SESSION_COOKIE = 'my_day_session';
export const CSRF_COOKIE = 'my_day_csrf';
export const HOST_SESSION_COOKIE = '__Host-my_day_session';
export const HOST_CSRF_COOKIE = '__Host-my_day_csrf';

export function sessionCookieName(secure: boolean): string {
  return secure ? HOST_SESSION_COOKIE : SESSION_COOKIE;
}

export function csrfCookieName(secure: boolean): string {
  return secure ? HOST_CSRF_COOKIE : CSRF_COOKIE;
}

type CookieReader = { cookies?: Record<string, unknown> } | undefined | null;

function readCookie(request: CookieReader, names: string[]): string | undefined {
  const cookies = request?.cookies;
  if (!cookies) return undefined;
  for (const name of names) {
    const value = cookies[name];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

export function readSessionCookie(request: CookieReader): string | undefined {
  return readCookie(request, [HOST_SESSION_COOKIE, SESSION_COOKIE]);
}

export function readCsrfCookie(request: CookieReader): string | undefined {
  return readCookie(request, [HOST_CSRF_COOKIE, CSRF_COOKIE]);
}
