import { ThrottlerException } from '@nestjs/throttler';
import { describe, expect, it, vi } from 'vitest';
import {
  AppThrottlerGuard,
  accountGetTracker,
  accountThrottlerOptions,
  skipAccountUnlessCredential,
} from './app-throttler.guard';

function makeGuard() {
  const guard = new AppThrottlerGuard({} as never, {} as never, {} as never);
  // `getTracker` is protected; read it through the instance for unit tests.
  return (guard as unknown as { getTracker: (req: unknown) => Promise<string> }).getTracker.bind(guard);
}

describe('AppThrottlerGuard', () => {
  it('tracks by IP for regular endpoints', async () => {
    const getTracker = makeGuard();
    const tracker = await getTracker({ ip: '203.0.113.7', body: { email: 'a@example.com' } });
    expect(tracker).toBe('203.0.113.7');
  });

  it('falls back to the first proxy address when the IP is missing', async () => {
    const getTracker = makeGuard();
    const tracker = await getTracker({ ips: ['198.51.100.9'], body: {} });
    expect(tracker).toBe('198.51.100.9');
  });

  it('falls back to a placeholder when no address is known', async () => {
    const getTracker = makeGuard();
    const tracker = await getTracker({ body: {} });
    expect(tracker).toBe('unknown');
  });

  it('adds the normalized email to the key for login attempts', async () => {
    const getTracker = makeGuard();
    const tracker = await getTracker({
      ip: '203.0.113.7',
      route: { path: '/auth/login' },
      body: { email: '  Alice@Example.COM ' },
    });
    expect(tracker).toBe('203.0.113.7:alice@example.com');
  });

  it('adds the normalized email to the key for password reset requests', async () => {
    const getTracker = makeGuard();
    const tracker = await getTracker({
      ip: '203.0.113.7',
      route: { path: '/auth/forgot-password' },
      body: { email: 'alice@example.com' },
    });
    expect(tracker).toBe('203.0.113.7:alice@example.com');
  });

  it('keeps plain IP tracking for other auth endpoints', async () => {
    const getTracker = makeGuard();
    const tracker = await getTracker({
      ip: '203.0.113.7',
      route: { path: '/auth/register' },
      body: { email: 'alice@example.com' },
    });
    expect(tracker).toBe('203.0.113.7');
  });
});

describe('account throttler (per-email, across IPs)', () => {
  it('tracks the normalized email alone, identical from every IP', async () => {
    const a = await accountGetTracker({ ip: '203.0.113.1', body: { email: '  Victim@Example.COM ' } });
    const b = await accountGetTracker({ ip: '198.51.100.9', body: { email: 'victim@example.com' } });
    expect(a).toBe('victim@example.com');
    expect(a).toBe(b);
  });

  it('skips non-credential routes and credential requests without an email', () => {
    const ctx = (req: unknown) =>
      ({ switchToHttp: () => ({ getRequest: () => req }) }) as never;
    expect(skipAccountUnlessCredential(ctx({
      ip: '203.0.113.1', route: { path: '/tasks' }, body: { email: 'a@example.com' },
    }))).toBe(true);
    expect(skipAccountUnlessCredential(ctx({
      ip: '203.0.113.1', route: { path: '/auth/login' }, body: {},
    }))).toBe(true);
    expect(skipAccountUnlessCredential(ctx({
      ip: '203.0.113.1', route: { path: '/auth/login' }, body: { email: 'a@example.com' },
    }))).toBe(false);
    expect(skipAccountUnlessCredential(ctx({
      ip: '203.0.113.1', route: { path: '/auth/forgot-password' }, body: { email: 'a@example.com' },
    }))).toBe(false);
  });

  it('blocks the 21st login for one email across different IPs within the window', async () => {
    const counts = new Map<string, number>();
    const storage = {
      increment: vi.fn(async (key: string, ttl: number, limit: number) => {
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        const blocked = count > limit;
        return {
          totalHits: count,
          timeToExpire: Math.ceil(ttl / 1000),
          isBlocked: blocked,
          timeToBlockExpire: blocked ? Math.ceil(ttl / 1000) : 0,
        };
      }),
    };
    const reflector = { getAllAndOverride: () => undefined };
    const guard = new AppThrottlerGuard(
      {
        throttlers: [{ name: 'default', ttl: 60_000, limit: 1000 }, accountThrottlerOptions()],
        storage,
      } as never,
      storage as never,
      reflector as never,
    );
    await guard.onModuleInit();

    const contextFor = (req: Record<string, unknown>) => {
      const res = { header: vi.fn(), setHeader: vi.fn() };
      async function handler() { return undefined; }
      class FakeController { }
      return {
        getHandler: () => handler,
        getClass: () => FakeController,
        getType: () => 'http',
        switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
      } as never;
    };
    const loginReq = (ip: string, email: string) => ({
      ip,
      route: { path: '/auth/login' },
      path: '/auth/login',
      headers: {},
      body: { email },
    });

    // 20 attempts from 20 different IPs: each IP bucket is fresh, but the
    // account bucket accumulates.
    for (let i = 0; i < 20; i += 1) {
      await expect(
        guard.canActivate(contextFor(loginReq(`198.51.100.${i + 1}`, 'victim@example.com'))),
      ).resolves.toBe(true);
    }
    // 21st attempt (yet another IP, mixed-case email) is blocked account-wide.
    await expect(
      guard.canActivate(contextFor(loginReq('192.0.2.55', 'Victim@Example.com'))),
    ).rejects.toBeInstanceOf(ThrottlerException);
    // A different account from a previously used IP is unaffected.
    await expect(
      guard.canActivate(contextFor(loginReq('198.51.100.1', 'other@example.com'))),
    ).resolves.toBe(true);
    // The account throttler does not apply to non-credential routes at all.
    for (let i = 0; i < 25; i += 1) {
      await expect(
        guard.canActivate(contextFor({
          ip: '198.51.100.1',
          route: { path: '/tasks' },
          path: '/tasks',
          headers: {},
          body: { email: 'victim@example.com' },
        })),
      ).resolves.toBe(true);
    }
  });
});
