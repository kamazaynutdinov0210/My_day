import { INestApplication, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Force the PostgreSQL session timezone to UTC (F7 invariant): instants are
 * stored/computed in UTC, calendar-day boundaries use the user's timezone in
 * application code. Prisma 5 honors the libpq `options` startup parameter,
 * verified against a server whose default timezone was made non-UTC.
 */
function urlWithUtcTimezone(url: string | undefined): string | undefined {
  if (!url || /[?&]options=/.test(url)) return url;
  // SQLite (desktop) URLs are local files; libpq options do not apply.
  if (url.startsWith('file:')) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}options=-c%20timezone%3DUTC`;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  /** True when running against the desktop SQLite database (see common/sqlite-compat.ts). */
  readonly isSqlite: boolean;

  constructor() {
    const url = urlWithUtcTimezone(process.env.DATABASE_URL);
    super(url ? { datasources: { db: { url } } } : undefined);
    this.isSqlite = (process.env.DATABASE_URL ?? '').startsWith('file:');
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  async enableShutdownHooks(app: INestApplication) {
    process.on('beforeExit', async () => {
      app.close();
    });
  }
}
