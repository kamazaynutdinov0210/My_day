import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CsrfGuard } from './csrf.guard';

function contextFor(request: Record<string, unknown>) {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as never;
}

function makeAuth() {
  return { validateCsrf: vi.fn().mockResolvedValue(true) };
}

describe('CsrfGuard', () => {
  it('allows safe methods without tokens', async () => {
    const guard = new CsrfGuard(makeAuth() as never);
    await expect(guard.canActivate(contextFor({ method: 'GET', headers: {}, cookies: {} }))).resolves.toBe(true);
  });

  it('accepts a matching Origin (web proxy host) with a valid CSRF token', async () => {
    const auth = makeAuth();
    const guard = new CsrfGuard(auth as never);
    const request = {
      method: 'POST',
      headers: { origin: 'http://localhost:3100', host: 'localhost:3100', 'x-csrf-token': 'tok' },
      cookies: { my_day_session: 'sess' },
    };
    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(auth.validateCsrf).toHaveBeenCalledWith('sess', 'tok');
  });

  it('rejects a foreign Origin even with a valid CSRF token', async () => {
    const auth = makeAuth();
    const guard = new CsrfGuard(auth as never);
    const request = {
      method: 'POST',
      headers: { origin: 'https://evil.example', host: 'localhost:3100', 'x-csrf-token': 'tok' },
      cookies: { my_day_session: 'sess' },
    };
    await expect(guard.canActivate(contextFor(request))).rejects.toThrow(ForbiddenException);
    expect(auth.validateCsrf).not.toHaveBeenCalled();
  });

  it('accepts the APP_URL origin when the direct Host differs (proxied deploy)', async () => {
    const auth = makeAuth();
    process.env.APP_URL = 'https://app.example.com';
    try {
      const guard = new CsrfGuard(auth as never);
      const request = {
        method: 'PATCH',
        headers: { origin: 'https://app.example.com', host: 'api.internal:3001', 'x-csrf-token': 'tok' },
        cookies: { '__Host-my_day_session': 'sess' },
      };
      await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
      expect(auth.validateCsrf).toHaveBeenCalledWith('sess', 'tok');
    } finally {
      delete process.env.APP_URL;
    }
  });

  it('rejects the opaque "null" Origin and malformed values', async () => {
    const guard = new CsrfGuard(makeAuth() as never);
    for (const origin of ['null', 'not a url']) {
      const request = {
        method: 'DELETE',
        headers: { origin, host: 'localhost:3100', 'x-csrf-token': 'tok' },
        cookies: { my_day_session: 'sess' },
      };
      await expect(guard.canActivate(contextFor(request))).rejects.toThrow(ForbiddenException);
    }
  });
});
