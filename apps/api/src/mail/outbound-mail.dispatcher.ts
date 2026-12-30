import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {OutboundEmailStatus} from '../common/enums';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from './mail.service';

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 20;
/** PROCESSING rows older than this are reclaimed (dispatcher crashed mid-send). */
const STALE_PROCESSING_MS = 5 * 60_000;

function backoffMs(attempts: number): number {
  // 30s, 60s, 120s, 240s, ... capped at 30 minutes.
  return Math.min(30_000 * 2 ** attempts, 30 * 60_000);
}

/**
 * Polls the outbound_emails outbox (V2-16) and delivers due messages via
 * MailService. Claims are conditional updates (PENDING -> PROCESSING), so
 * several API instances can run dispatchers without double-sending (a crash
 * between SMTP accept and the SENT mark can still duplicate — accepted and
 * documented; tokens are single-use, so a duplicate link is harmless).
 * Failures back off exponentially; after MAX_ATTEMPTS the row is FAILED and
 * visible via the outbound_emails_failed metric for operator follow-up.
 */
@Injectable()
export class OutboundMailDispatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboundMailDispatcher.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  onModuleInit() {
    const intervalMs = Number(process.env.OUTBOUND_MAIL_INTERVAL_MS ?? 15_000);
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) return;
    this.timer = setInterval(() => {
      void this.pollOnce();
    }, intervalMs);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async pollOnce(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      await this.reclaimStale(now);
      const due = await this.prisma.outboundEmail.findMany({
        where: { status: OutboundEmailStatus.PENDING, nextAttemptAt: { lte: now } },
        orderBy: { createdAt: 'asc' },
        take: BATCH_SIZE,
      });
      let attempted = 0;
      for (const row of due) {
        attempted += 1;
        await this.deliver(row, now);
      }
      return attempted;
    } finally {
      this.running = false;
    }
  }

  private async reclaimStale(now: Date) {
    await this.prisma.outboundEmail.updateMany({
      where: {
        status: OutboundEmailStatus.PROCESSING,
        updatedAt: { lt: new Date(now.getTime() - STALE_PROCESSING_MS) },
      },
      data: { status: OutboundEmailStatus.PENDING },
    });
  }

  private async deliver(
    row: { id: string; toEmail: string; subject: string; bodyText: string; bodyHtml: string | null; attempts: number },
    now: Date,
  ) {
    const claim = await this.prisma.outboundEmail.updateMany({
      where: { id: row.id, status: OutboundEmailStatus.PENDING },
      data: { status: OutboundEmailStatus.PROCESSING },
    });
    if (claim.count === 0) return; // Another instance claimed it first.

    try {
      await this.mail.sendOutboundEmail({
        to: row.toEmail,
        subject: row.subject,
        text: row.bodyText,
        html: row.bodyHtml,
      });
      await this.prisma.outboundEmail.update({
        where: { id: row.id },
        data: { status: OutboundEmailStatus.SENT, sentAt: now, lastError: null },
      });
    } catch (err) {
      const attempts = row.attempts + 1;
      const message = err instanceof Error ? err.message : 'Unknown mail error';
      // Never persist the body (it may contain a token link) — error text only.
      const lastError = message.slice(0, 300);
      if (attempts >= MAX_ATTEMPTS) {
        // The text of a mail server may repeat the address or the link, so only its codes are logged.
        const { code, responseCode } = err as { code?: string; responseCode?: number };
        const kind = [code, responseCode].filter(Boolean).join(' ') || 'no code';
        this.logger.warn(`Outbound email ${row.id} failed permanently after ${attempts} attempts: ${kind} (more in its lastError)`);
        await this.prisma.outboundEmail.update({
          where: { id: row.id },
          data: { status: OutboundEmailStatus.FAILED, attempts, lastError },
        });
      } else {
        await this.prisma.outboundEmail.update({
          where: { id: row.id },
          data: {
            status: OutboundEmailStatus.PENDING,
            attempts,
            lastError,
            nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)),
          },
        });
      }
    }
  }
}
