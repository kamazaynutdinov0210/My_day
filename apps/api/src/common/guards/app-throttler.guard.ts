import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate-limit key that follows the real client.
 *
 * Behind a trusted reverse proxy `req.ip` is derived from `X-Forwarded-For`
 * (see TRUST_PROXY in main.ts). For the credential endpoints we additionally
 * include the submitted email, so one attacker cannot exhaust the shared IP
 * bucket and lock every user out, and a single account cannot be brute-forced
 * from many IPs.
 */
interface ThrottlerRequest {
  ip?: string;
  ips?: string[];
  route?: { path?: string };
  path?: string;
  body?: { email?: unknown };
}

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: ThrottlerRequest): Promise<string> {
    const ip = req.ip || req.ips?.[0] || 'unknown';
    const path: string = req.route?.path || req.path || '';
    if (path.endsWith('/auth/login') || path.endsWith('/auth/forgot-password')) {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (email) return `${ip}:${email}`;
    }
    return ip;
  }
}
