import { createApiClient } from "@my-day/api-client";
import { pageText, type MessageKey } from "@/lib/i18n";

// Production cookies use the __Host- prefix (Secure); dev keeps legacy names.
const CSRF_COOKIE_NAMES = ["__Host-my_day_csrf", "my_day_csrf"];

/** The API sets a readable CSRF cookie at login/register (docs/API_CONTRACT.md section 4.3). */
function readCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const entry = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : undefined;
}

function readCsrfToken(): string | undefined {
  for (const name of CSRF_COOKIE_NAMES) {
    const token = readCookie(name);
    if (token) return token;
  }
  return undefined;
}

/** Can happen to any request, whatever it was for. All other errors keep the server's own message. */
const GENERAL: Record<number, MessageKey> = { 0: "error.network", 429: "error.tooMany", 500: "error.server", 502: "error.server", 504: "error.server" };

// The only API entry point for apps/web. No direct fetch() calls elsewhere.
export const api = createApiClient({
  baseUrl: "/api",
  headers: (): Record<string, string> => {
    // Echoed on every request; the API only enforces it on POST/PATCH/PUT/DELETE.
    const token = readCsrfToken();
    // Mails that a request causes are written in the language of the page.
    return { "Accept-Language": document.documentElement.lang, ...(token && { "X-CSRF-Token": token }) };
  },
  describe: (status) => {
    const key = GENERAL[status];
    return key && pageText(key);
  },
});
