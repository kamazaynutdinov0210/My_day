import {
  Controller,
  Get,
  Header,
  Headers,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { MetricsService } from '../common/metrics/metrics.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly metrics: MetricsService,
  ) {}

  @Get()
  async health() {
    let db: 'ok' | 'error' = 'error';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      db = 'ok';
    } catch {
      db = 'error';
    }

    return { success: true, data: { status: db, db } };
  }

  /**
   * Prometheus exposition (V2-13). Never public: requires METRICS_TOKEN via
   * `Authorization: Bearer …` or `X-Metrics-Token`, and returns 503 when no
   * token is configured so an unset deployment cannot leak metrics.
   */
  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  async metricsEndpoint(
    @Headers('authorization') authorization?: string,
    @Headers('x-metrics-token') headerToken?: string,
  ): Promise<string> {
    const expected = process.env.METRICS_TOKEN;
    if (!expected) {
      throw new ServiceUnavailableException('Metrics endpoint is not configured');
    }
    const presented =
      headerToken ?? (authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined);
    if (!presented || !tokensEqual(presented, expected)) {
      throw new UnauthorizedException('Invalid metrics token');
    }

    if (this.prisma.isSqlite) {
      // SQLite has no EXTRACT(EPOCH …)/now(); compute the same figures via models.
      const now = new Date();
      const [due, failed, outboundPending, outboundFailed] = await Promise.all([
        this.prisma.reminder.findFirst({
          where: { status: 'SCHEDULED', remindAt: { lte: now } },
          orderBy: { remindAt: 'asc' },
          select: { remindAt: true },
        }),
        this.prisma.reminder.count({ where: { status: 'FAILED' } }),
        this.prisma.outboundEmail.count({ where: { status: { in: ['PENDING', 'PROCESSING'] } } }),
        this.prisma.outboundEmail.count({ where: { status: 'FAILED' } }),
      ]);
      return this.metrics.render({
        dueLagSeconds: due ? Math.max(0, (now.getTime() - new Date(due.remindAt).getTime()) / 1000) : 0,
        failed,
        outboundPending,
        outboundFailed,
      });
    }

    const [lagRows, failedRows, outboundPendingRows, outboundFailedRows] = await Promise.all([
      this.prisma.$queryRaw<{ lag: number }[]>`
        SELECT COALESCE(EXTRACT(EPOCH FROM (now() - MIN("remindAt"))), 0)::float8 AS lag
        FROM "reminders"
        WHERE "status" = 'SCHEDULED' AND "remindAt" <= now()
      `,
      this.prisma.$queryRaw<{ failed: number }[]>`
        SELECT count(*)::int AS failed FROM "reminders" WHERE "status" = 'FAILED'
      `,
      this.prisma.$queryRaw<{ pending: number }[]>`
        SELECT count(*)::int AS pending FROM "outbound_emails"
        WHERE "status" IN ('PENDING', 'PROCESSING')
      `,
      this.prisma.$queryRaw<{ failed: number }[]>`
        SELECT count(*)::int AS failed FROM "outbound_emails" WHERE "status" = 'FAILED'
      `,
    ]);

    return this.metrics.render({
      dueLagSeconds: Number(lagRows[0]?.lag ?? 0),
      failed: Number(failedRows[0]?.failed ?? 0),
      outboundPending: Number(outboundPendingRows[0]?.pending ?? 0),
      outboundFailed: Number(outboundFailedRows[0]?.failed ?? 0),
    });
  }
}

function tokensEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}
