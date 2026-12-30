"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Email links carry their token in the URL fragment (`#token=…`) so it never
 * reaches server/proxy access logs (§4). The page reads it once, then strips
 * it from the address bar. Legacy `?token=` links still work during the
 * transition: the query value is accepted as a fallback.
 */
function readUrlToken(): string {
  const { hash, search, pathname } = window.location;
  const hashToken = new URLSearchParams(hash.replace(/^#/, "")).get("token");
  if (hashToken) {
    window.history.replaceState(null, "", pathname);
    return hashToken;
  }
  return new URLSearchParams(search).get("token") ?? "";
}

/** The token of an email link: null until it has been read, empty when the link has none. */
export function useUrlToken(): string | null {
  // It can be read only once, while React may run an effect twice.
  const known = useRef("");
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      known.current = readUrlToken() || known.current;
      setToken(known.current);
    };
    read();
    // A newer link opened in the same tab changes only the part after the #: the page is not loaded again.
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  return token;
}
