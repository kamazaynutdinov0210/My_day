import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseThrottlerStorage } from './database-throttler-storage';

/**
 * V2-03 acceptance test against a real PostgreSQL database: two storage
 * instances (two API processes) sharing one database must share the limit
 * for the same tracker key — here an `ip:email` login key.
 *
 * Skipped unless TEST_DATABASE_URL points at a database with migrations
 * applied (e.g. `TEST_DATABASE_URL=postgresql://… pnpm --filter @my-day/api exec vitest run database-throttler-storage.int.spec`).
 */
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DATABASE_URL)('DatabaseThrottlerStorage (integration)', () => {
  // Created in beforeAll: describe callbacks run during collection even for
  // skipped suites, and PrismaClient rejects an undefined datasource URL.
  let prisma: PrismaClient;
  let storageA: DatabaseThrottlerStorage;
  let storageB: DatabaseThrottlerStorage;
  const loginKey = '203.0.113.7:shared-limit@example.com';

  beforeAll(() => {
    prisma = new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } });
    storageA = new DatabaseThrottlerStorage(prisma);
    storageB = new DatabaseThrottlerStorage(prisma);
  });

  afterAll(async () => {
    storageA.stopCleanup();
    storageB.stopCleanup();
    await prisma.$executeRaw`DELETE FROM "rate_limits"`;
    await prisma.$disconnect();
  });

  it('shares the login bucket between two instances', async () => {
    const limit = 3;
    const ttl = 60_000;

    for (let i = 1; i <= limit; i++) {
      const record = await storageA.increment(loginKey, ttl, limit, ttl, 'default');
      expect(record.isBlocked).toBe(false);
      expect(record.totalHits).toBe(i);
    }

    // The second instance sees the same bucket: the next hit is blocked
    // without waiting for instance A's in-memory state.
    const blocked = await storageB.increment(loginKey, ttl, limit, ttl, 'default');
    expect(blocked.isBlocked).toBe(true);
    expect(blocked.totalHits).toBe(limit + 1);
    expect(blocked.timeToBlockExpire).toBeGreaterThan(0);

    // While blocked, further hits are rejected and do not grow the counter.
    const stillBlocked = await storageA.increment(loginKey, ttl, limit, ttl, 'default');
    expect(stillBlocked.isBlocked).toBe(true);
    expect(stillBlocked.totalHits).toBe(limit + 1);
  });

  it('resets after the window expires and cleanup removes stale rows', async () => {
    const shortKey = '203.0.113.7:short-window@example.com';
    const ttl = 60;

    const first = await storageA.increment(shortKey, ttl, 5, ttl, 'default');
    expect(first.totalHits).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 90));

    const afterWindow = await storageB.increment(shortKey, ttl, 5, ttl, 'default');
    expect(afterWindow.isBlocked).toBe(false);
    expect(afterWindow.totalHits).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 90));
    const deleted = await storageA.cleanupExpired();
    expect(deleted).toBeGreaterThanOrEqual(1);
  });
});
