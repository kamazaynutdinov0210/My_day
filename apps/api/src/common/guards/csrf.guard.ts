import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from '../../auth/auth.service';
import { readSessionCookie } from '../cookies';

@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly unsafeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    if (!this.unsafeMethods.has(request.method)) return true;

    // Defense in depth on top of the double-submit token (§4): when the
    // browser sends Origin, it must match this API's public origin (the web
    // app origin in APP_URL, or the Host the request arrived on).
    this.assertOriginAllowed(request);

    const sessionToken = readSessionCookie(request);
    const csrfToken = request.headers['x-csrf-token'];
    if (!sessionToken || typeof csrfToken !== 'string') {
      throw new ForbiddenException('CSRF token required');
    }
    if (!(await this.authService.validateCsrf(sessionToken, csrfToken))) {
      throw new ForbiddenException('Invalid CSRF token');
    }
    return true;
  }

  private assertOriginAllowed(request: Request): void {
    const origin = request.headers.origin;
    if (typeof origin !== 'string' || origin.length === 0) return; // non-browser client
    if (origin === 'null') throw new ForbiddenException('Invalid Origin header');

    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new ForbiddenException('Invalid Origin header');
    }

    const allowedHosts = new Set<string>();
    const host = request.headers.host;
    if (typeof host === 'string' && host.length > 0) allowedHosts.add(host);
    const appUrl = process.env.APP_URL;
    if (appUrl) {
      try {
        allowedHosts.add(new URL(appUrl).host);
      } catch {
        // Misconfigured APP_URL: Host matching above still applies.
      }
    }
    if (!allowedHosts.has(originHost)) {
      throw new ForbiddenException('Invalid Origin header');
    }
  }
}
