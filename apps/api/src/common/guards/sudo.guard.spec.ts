import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { SudoGuard } from './sudo.guard';

function contextFor(request: Record<string, unknown>) {
  return { switchToHttp: () => ({ getRequest: () => request }) } as never;
}

describe('SudoGuard', () => {
  const guard = new SudoGuard();

  it('allows a freshly verified sudo session', () => {
    const request = { user: { sudoVerifiedAt: new Date() }, body: {} };
    expect(guard.canActivate(contextFor(request))).toBe(true);
  });

  it('rejects a stale sudo verification', () => {
    const request = {
      user: { sudoVerifiedAt: new Date(Date.now() - 11 * 60_000) },
      body: {},
    };
    expect(() => guard.canActivate(contextFor(request))).toThrow(ForbiddenException);
  });

  it('rejects a session that never sudo-verified (e.g. 2FA setup)', () => {
    const request = { user: { sudoVerifiedAt: null }, body: {} };
    expect(() => guard.canActivate(contextFor(request))).toThrow(ForbiddenException);
  });

  it('allows an in-body password step-up (services still verify it)', () => {
    const request = { user: { sudoVerifiedAt: null }, body: { password: 'secret-password' } };
    expect(guard.canActivate(contextFor(request))).toBe(true);
  });

  it('allows the Google-only DELETE confirmation token', () => {
    const request = { user: { sudoVerifiedAt: null }, body: { confirm: 'DELETE' } };
    expect(guard.canActivate(contextFor(request))).toBe(true);
  });
});
