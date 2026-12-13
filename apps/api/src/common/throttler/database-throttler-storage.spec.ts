import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DatabaseThrottlerStorage,
  type RateLimitDatabase,
} from './database-throttler-storage';

const NOW = new Date('2026-12-11T12:00:00.000Z');

function makeStorage(row: {
  count: number;
  windowStart?: Date;
  expiresAt?: Date;
  blockedUntil?: Date | null;
}) {
  const queryRaw = vi.fn(async () => [
    {
      count: row.count,
      windowStart: row.windowStart ?? NOW,
      expiresAt: row.expiresAt ?? new Date(NOW.getTime() + 60_000),
      blockedUntil: row.blockedUntil ?? null,
    },
  ]);
  const executeRaw = vi.fn(async () => 0);
  const db = { $queryRaw: queryRaw, $executeRaw: executeRaw } as unknown as RateLimitDatabase;
  const storage = new DatabaseThrottlerStorage(db, () => NOW);
  return { storage, queryRaw, executeRaw };
}

describe('DatabaseThrottlerStorage', () => {
  let storage: DatabaseThrottlerStorage | undefined;

  afterEach(() => {
    storage?.stopCleanup();
    storage = undefined;
  });

  it('counts a hit inside the window and reports the remaining TTL', async () => {
    const fake = makeStorage({ count: 3 });
    storage = fake.storage;

    const record = await storage.increment('hashed-key', 60_000, 100, 60_000, 'default');

    expect(record).toEqual({
      totalHits: 3,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  });

  it('reports blocked with the remaining block time once blockedUntil is set', async () => {
    const fake = makeStorage({
      count: 101,
      blockedUntil: new Date(NOW.getTime() + 30_000),
    });
    storage = fake.storage;

    const record = await storage.increment('hashed-key', 60_000, 100, 60_000, 'default');

    expect(record.totalHits).toBe(101);
    expect(record.isBlocked).toBe(true);
    expect(record.timeToBlockExpire).toBe(30);
  });

  it('stores only the SHA-256 hash of the throttler name and key', async () => {
    const fake = makeStorage({ count: 1 });
    storage = fake.storage;

    await storage.increment('203.0.113.7:alice@example.com', 60_000, 100, 60_000, 'default');

    const values = fake.queryRaw.mock.calls[0] as unknown[];
    const expectedHash = createHash('sha256')
      .update('default:203.0.113.7:alice@example.com')
      .digest('hex');
    expect(values).toContain(expectedHash);
    expect(values).not.toContain('203.0.113.7:alice@example.com');
    expect(values).not.toContain('alice@example.com');
  });

  it('passes limit and block horizon to the atomic upsert', async () => {
    const fake = makeStorage({ count: 1 });
    storage = fake.storage;

    await storage.increment('hashed-key', 60_000, 5, 15_000, 'strict');

    const values = fake.queryRaw.mock.calls[0] as unknown[];
    expect(values).toContain(5);
    const dates = values.filter((v): v is Date => v instanceof Date).map((d) => d.getTime());
    expect(dates).toContain(NOW.getTime() + 15_000);
    expect(dates).toContain(NOW.getTime() + 60_000);
  });

  it('cleanupExpired deletes only expired, unblocked rows', async () => {
    const fake = makeStorage({ count: 1 });
    storage = fake.storage;

    await storage.cleanupExpired(new Date(NOW.getTime() + 120_000));

    expect(fake.executeRaw).toHaveBeenCalledTimes(1);
    const cleanupValues = fake.executeRaw.mock.calls[0] as unknown[];
    expect(
      cleanupValues.some(
        (v) => v instanceof Date && v.getTime() === NOW.getTime() + 120_000,
      ),
    ).toBe(true);
  });
});
