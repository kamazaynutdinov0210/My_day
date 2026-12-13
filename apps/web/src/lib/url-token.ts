/**
 * Email links carry their token in the URL fragment (`#token=…`) so it never
 * reaches server/proxy access logs (§4). The page reads it once, then strips
 * it from the address bar. Legacy `?token=` links still work during the
 * transition — the query value is accepted as a fallback.
 */
export function readUrlToken(queryToken: string | null): string {
  if (typeof window === "undefined") return queryToken ?? "";
  const hashToken = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("token");
  if (hashToken) {
    window.history.replaceState(null, "", window.location.pathname);
    return hashToken;
  }
  return queryToken ?? "";
}
