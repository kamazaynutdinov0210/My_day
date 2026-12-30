import { Injectable } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate-limit keys that follow the real client and, for credential endpoints,
 * the targeted account.
 *
 * Two complementary buckets guard login/forgot-password:
 * - the default throttler tracks `ip:email` (see `getTracker` below), so one
 *   attacker cannot exhaust a shared IP bucket and lock every user out;
 * - the `account` throttler tracks the email alone (see
 *   `accountThrottlerOptions`), so one account cannot be brute-forced from
 *   many IPs — each IP being its own `ip:email` bucket.
 *
 * Behind a trusted reverse proxy `req.ip` is derived from `X-Forwarded-For`
 * (see TRUST_PROXY in main.ts).
 */
interface ThrottlerRequest {
  ip?: string;
  ips?: string[];
  route?: { path?: string };
  path?: string;
  body?: { email?: unknown };
}

export const ACCOUNT_THROTTLER_NAME = 'account';
/** Max credential attempts per account (all IPs) per window. */
export const ACCOUNT_THROTTLER_LIMIT = 20;
/** 15 minutes. */
export const ACCOUNT_THROTTLER_TTL_MS = 900_000;

const CREDENTIAL_PATH_SUFFIXES = ['/auth/login', '/auth/forgot-password'] as const;

export function isCredentialPath(path: string): boolean {
  return CREDENTIAL_PATH_SUFFIXES.some((suffix) => path.endsWith(suffix));
}

function normalizedEmail(req: ThrottlerRequest): string {
  return typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
}

function requestPath(req: ThrottlerRequest): string {
  return req.route?.path || req.path || '';
}

/**
 * Email-only tracker for the account bucket: the same account from any IP
 * shares one counter. Only invoked on credential routes (see `skipIf` in
 * `accountThrottlerOptions`), where a missing email falls back to a shared
 * placeholder bucket instead of failing open.
 */
export async function accountGetTracker(req: ThrottlerRequest): Promise<string> {
  return normalizedEmail(req) || 'unknown';
}

/**
 * The `account` throttler applies only to credential endpoints carrying an
 * email; everywhere else it must not count (an IP-only bucket at this limit
 * would throttle ordinary traffic).
 */
export function skipAccountUnlessCredential(context: ExecutionContext): boolean {
  const req = context.switchToHttp().getRequest<ThrottlerRequest>();
  return !(isCredentialPath(requestPath(req)) && normalizedEmail(req));
}

/** Throttler registration for the per-account credential-attempt limit. */
export function accountThrottlerOptions() {
  return {
    name: ACCOUNT_THROTTLER_NAME,
    ttl: ACCOUNT_THROTTLER_TTL_MS,
    limit: ACCOUNT_THROTTLER_LIMIT,
    skipIf: skipAccountUnlessCredential,
    getTracker: accountGetTracker,
  };
}

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: ThrottlerRequest): Promise<string> {
    const ip = req.ip || req.ips?.[0] || 'unknown';
    if (isCredentialPath(requestPath(req))) {
      const email = normalizedEmail(req);
      if (email) return `${ip}:${email}`;
    }
    return ip;
  }
}
