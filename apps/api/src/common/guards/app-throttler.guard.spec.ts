import { describe, expect, it } from 'vitest';
import { AppThrottlerGuard } from './app-throttler.guard';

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
