import { isIP } from 'node:net';

/** Upper bound for a hop-count value; real deployments sit behind 1–3 proxies. */
export const MAX_TRUST_PROXY_HOPS = 100;

/**
 * Parse and validate the TRUST_PROXY setting.
 *
 * Accepted forms (anything else throws — fail fast at startup):
 * - unset / empty / `false` → `false` (do not trust X-Forwarded-For)
 * - `true` → `true` (trust every hop; prefer a hop count — see below)
 * - a non-negative integer hop count, e.g. `TRUST_PROXY=1` — preferred when
 *   the API sits behind a known number of reverse proxies (the Docker /
 *   desktop deployments use `1`)
 * - a single IP or CIDR subnet, e.g. `10.0.0.0/8` or `::1`
 *
 * Malformed values (negative/float numbers, arbitrary strings, hostnames,
 * invalid IPs, out-of-range prefixes, and the trust-everyone `/0` CIDRs)
 * throw instead of being passed untouched to Express: a silently ignored or
 * over-permissive `trust proxy` value lets clients spoof `X-Forwarded-For`
 * and bypass IP-based rate limiting.
 */
export function parseTrustProxy(value: string | undefined): boolean | number | string {
  const raw = value?.trim();
  if (!raw) return false;

  const lower = raw.toLowerCase();
  if (lower === 'false') return false;
  if (lower === 'true') return true;

  if (/^\d+$/.test(raw)) {
    const hops = Number(raw);
    if (hops === 0) return false;
    if (hops <= MAX_TRUST_PROXY_HOPS) return hops;
    throw invalidTrustProxy(value);
  }

  const ipVersion = isIP(raw);
  if (ipVersion) return raw;

  const parts = raw.split('/');
  if (parts.length === 2) {
    const [address, prefixText] = parts;
    const version = isIP(address);
    if (version && /^\d+$/.test(prefixText)) {
      const prefix = Number(prefixText);
      const maxPrefix = version === 4 ? 32 : 128;
      // Reject /0: trusting every possible proxy defeats rate limiting.
      if (prefix >= 1 && prefix <= maxPrefix) return raw;
    }
  }

  throw invalidTrustProxy(value);
}

function invalidTrustProxy(value: string | undefined): Error {
  return new Error(
    `Invalid TRUST_PROXY value ${JSON.stringify(value)}: expected 'false', 'true', ` +
      `a non-negative integer hop count (1-${MAX_TRUST_PROXY_HOPS}, preferred — e.g. TRUST_PROXY=1), ` +
      `or a single IP/CIDR (e.g. 10.0.0.0/8).`,
  );
}
