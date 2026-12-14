import { Logger } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { createHash } from 'node:crypto';

/** Structural subset of PrismaClient used here, so unit tests can fake it. */
export interface RateLimitDatabase {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<number>;
}

/** Return shape required by `@nestjs/throttler`'s storage contract. */
export type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

interface RateLimitRow {
  count: number;
  windowStart: Date;
  expiresAt: Date;
  blockedUntil: Date | null;
}

const CLEANUP_INTERVAL_MS = 60_000;

/**
 * PostgreSQL-backed {@link ThrottlerStorage} (V2-03).
 *
 * The built-in storage is per-process memory, so limits reset on restart and
 * are not shared between API instances. Here each (throttler, key) pair is a
 * row in `rate_limits` and every hit is a single atomic
 * `INSERT … ON CONFLICT DO UPDATE … RETURNING`, which makes the limit shared
 * across instances without a new service (no Redis needed).
 *
 * Semantics are a fixed window: at most `limit` hits pass per `ttl` window;
 * the next hit sets `blockedUntil = now + blockDuration` and is reported as
 * blocked. Blocked hits do not increment the counter. Keys are stored only
 * as SHA-256 hashes — trackers contain client IPs and login emails, which
 * must not be persisted in plaintext.
 */
export class DatabaseThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(DatabaseThrottlerStorage.name);
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: RateLimitDatabase,
    private readonly now: () => Date = () => new Date(),
    private readonly opts: { sqlite?: boolean } = {},
  ) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    this.ensureCleanupTimer();
    const now = this.now();
    const keyHash = createHash('sha256').update(`${throttlerName}:${key}`).digest('hex');
    const windowEnd = new Date(now.getTime() + ttl);
    const blockUntil = blockDuration > 0 ? new Date(now.getTime() + blockDuration) : null;

    if (this.opts.sqlite) {
      return this.incrementSqlite(keyHash, now, windowEnd, blockUntil, limit);
    }

    const rows = await this.db.$queryRaw<RateLimitRow[]>`
      INSERT INTO "rate_limits" ("keyHash", "windowStart", "expiresAt", "count", "blockedUntil", "updatedAt")
      VALUES (${keyHash}, ${now}, ${windowEnd}, 1, NULL, ${now})
      ON CONFLICT ("keyHash") DO UPDATE SET
        "windowStart" = CASE
          WHEN "rate_limits"."expiresAt" <= ${now} THEN ${now}
          ELSE "rate_limits"."windowStart"
        END,
        "expiresAt" = CASE
          WHEN "rate_limits"."expiresAt" <= ${now} THEN ${windowEnd}
          ELSE "rate_limits"."expiresAt"
        END,
        "count" = CASE
          WHEN "rate_limits"."expiresAt" <= ${now} THEN 1
          WHEN "rate_limits"."blockedUntil" > ${now} THEN "rate_limits"."count"
          ELSE "rate_limits"."count" + 1
        END,
        "blockedUntil" = CASE
          WHEN "rate_limits"."blockedUntil" > ${now} THEN "rate_limits"."blockedUntil"
          WHEN "rate_limits"."expiresAt" <= ${now} THEN
            CASE WHEN 1 > ${limit} AND ${blockUntil} IS NOT NULL THEN ${blockUntil} ELSE NULL END
          WHEN "rate_limits"."count" + 1 > ${limit} AND ${blockUntil} IS NOT NULL THEN ${blockUntil}
          ELSE NULL
        END,
        "updatedAt" = ${now}
      RETURNING "count", "windowStart", "expiresAt", "blockedUntil"
    `;

    const row = rows[0];
    if (!row) {
      throw new Error('Rate limit upsert returned no row');
    }

    const isBlocked = row.blockedUntil !== null && new Date(row.blockedUntil).getTime() > now.getTime();
    const timeToExpire = Math.max(0, Math.ceil((new Date(row.expiresAt).getTime() - now.getTime()) / 1000));
    const timeToBlockExpire = isBlocked
      ? Math.max(0, Math.ceil((new Date(row.blockedUntil as Date).getTime() - now.getTime()) / 1000))
      : 0;

    return { totalHits: row.count, timeToExpire, isBlocked, timeToBlockExpire };
  }

  /** Delete rows whose window and block have both expired. */
  async cleanupExpired(now: Date = this.now()): Promise<number> {
    if (this.opts.sqlite) {
      const rl = this.rateLimitModel();
      const res = await rl.deleteMany({
        where: { expiresAt: { lte: now }, OR: [{ blockedUntil: null }, { blockedUntil: { lte: now } }] },
      });
      return res.count;
    }
    return this.db.$executeRaw`
      DELETE FROM "rate_limits"
      WHERE "expiresAt" <= ${now}
        AND ("blockedUntil" IS NULL OR "blockedUntil" <= ${now})
    `;
  }

  /** Stop the periodic cleanup (used by tests and shutdown hooks). */
  stopCleanup(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  /**
   * SQLite path (desktop): same fixed-window semantics as the SQL upsert,
   * implemented with model operations. The desktop runs one API process, so
   * read-modify-write here cannot race another instance.
   */
  private async incrementSqlite(
    keyHash: string,
    now: Date,
    windowEnd: Date,
    blockUntil: Date | null,
    limit: number,
  ): Promise<ThrottlerStorageRecord> {
    const rl = this.rateLimitModel();
    const existing = await rl.findUnique({ where: { keyHash } });

    let row: { count: number; expiresAt: Date; blockedUntil: Date | null };
    if (!existing) {
      row = await rl.create({
        data: { keyHash, windowStart: now, expiresAt: windowEnd, count: 1, blockedUntil: null, updatedAt: now },
      });
    } else if (new Date(existing.expiresAt).getTime() <= now.getTime()) {
      row = await rl.update({
        where: { keyHash },
        data: {
          windowStart: now,
          expiresAt: windowEnd,
          count: 1,
          blockedUntil: 1 > limit && blockUntil ? blockUntil : null,
          updatedAt: now,
        },
      });
    } else if (existing.blockedUntil && new Date(existing.blockedUntil).getTime() > now.getTime()) {
      row = await rl.update({ where: { keyHash }, data: { updatedAt: now } });
    } else {
      const count = existing.count + 1;
      row = await rl.update({
        where: { keyHash },
        data: { count, blockedUntil: count > limit && blockUntil ? blockUntil : null, updatedAt: now },
      });
    }

    const isBlocked = row.blockedUntil !== null && new Date(row.blockedUntil).getTime() > now.getTime();
    const timeToExpire = Math.max(0, Math.ceil((new Date(row.expiresAt).getTime() - now.getTime()) / 1000));
    const timeToBlockExpire = isBlocked
      ? Math.max(0, Math.ceil((new Date(row.blockedUntil as Date).getTime() - now.getTime()) / 1000))
      : 0;
    return { totalHits: row.count, timeToExpire, isBlocked, timeToBlockExpire };
  }

  private rateLimitModel() {
    return (this.db as unknown as {
      rateLimit: {
        findUnique: (args: unknown) => Promise<RateLimitRow | null>;
        create: (args: unknown) => Promise<RateLimitRow>;
        update: (args: unknown) => Promise<RateLimitRow>;
        deleteMany: (args: unknown) => Promise<{ count: number }>;
      };
    }).rateLimit;
  }

  private ensureCleanupTimer(): void {
    if (this.cleanupTimer) return;
    this.cleanupTimer = setInterval(() => {
      void this.cleanupExpired().catch((err: unknown) => {
        // Never log keys or tracker values; the row set is hash-keyed anyway.
        this.logger.warn(
          `Rate limit cleanup failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
      });
    }, CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref?.();
  }
}
