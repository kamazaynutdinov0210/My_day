import { NestFactory } from '@nestjs/core';
import { Module, Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

// Local mirrors of the Prisma enums (the desktop SQLite client has no enum
// exports; values are identical literals, so both builds behave the same).
const ReminderStatus = { SCHEDULED: 'SCHEDULED', PROCESSING: 'PROCESSING', SENT: 'SENT', FAILED: 'FAILED' } as const;
const ReminderChannel = { BROWSER: 'BROWSER', EMAIL: 'EMAIL', TELEGRAM: 'TELEGRAM' } as const;
const NotificationType = { REMINDER: 'REMINDER' } as const;
const NotificationPriority = { NORMAL: 'NORMAL' } as const;

const POLL_INTERVAL_MS = 30_000;
const BATCH_SIZE = 100;
const MAX_RETRIES = 3;
const STALE_AFTER_MS = 10 * 60_000;

/**
 * Allowlist mirror of apps/api/src/push/push-endpoint.ts (the worker is a
 * standalone package and cannot import the API). The worker POSTs to stored
 * endpoints, so re-validate here before sending: HTTPS only, known browser
 * push services only, never private/loopback/link-local/metadata hosts.
 * Rows stored before subscribe-time hardening are skipped and pruned.
 */
const PUSH_HOST_PATTERNS: readonly RegExp[] = [
  /(^|\.)push\.services\.mozilla\.com$/,
  /^fcm\.googleapis\.com$/,
  /(^|\.)notify\.windows\.com$/,
  /(^|\.)push\.apple\.com$/,
];

export function isAllowedPushEndpoint(value: unknown): boolean {
  if (typeof value !== 'string' || !value) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  if (url.port && url.port !== '443') return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^(0|10|127)\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^192\.168\./.test(host) ||
    host === '::1' ||
    (host.includes(':') &&
      (host.startsWith('fe8') ||
        host.startsWith('fe9') ||
        host.startsWith('fea') ||
        host.startsWith('feb') ||
        host.startsWith('fc') ||
        host.startsWith('fd') ||
        host.startsWith('ff')))
  ) {
    return false;
  }
  return PUSH_HOST_PATTERNS.some((pattern) => pattern.test(host));
}

export interface ReminderMailer {
  sendReminderEmail(email: string, title: string, remindAt: Date, userTimezone: string): Promise<void>;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

export type PushSender = (prisma: PrismaClient, userId: string, payload: PushPayload) => Promise<number>;

/**
 * Deliver a Web Push notification to every subscription of the user (V2-06).
 * No-ops (returns 0) when VAPID keys are not configured. Endpoints the push
 * service reports as gone (404/410) are deleted so retries stop hitting them.
 * Only subscription ids are logged — endpoints and keys never are.
 */
export const sendPushToUser: PushSender = async (prisma, userId, payload) => {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return 0;

  const subscriptions = await prisma.pushSubscription.findMany({
    where: { userId },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  });
  if (subscriptions.length === 0) return 0;

  // SSRF defense in depth: drop (and prune) any stored endpoint that is not
  // an allowlisted HTTPS push service BEFORE importing web-push / sending.
  const deliverable: typeof subscriptions = [];
  for (const sub of subscriptions) {
    if (isAllowedPushEndpoint(sub.endpoint)) {
      deliverable.push(sub);
    } else {
      console.error(`[reminders-worker] Skipped disallowed push endpoint for subscription ${sub.id}`);
      await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => undefined);
    }
  }
  if (deliverable.length === 0) return 0;

  const webpush = (await import('web-push')).default;
  const from = process.env.EMAIL_FROM ?? 'noreply@myday.local';
  const subject = process.env.VAPID_SUBJECT || (from.startsWith('mailto:') || from.startsWith('http') ? from : `mailto:${from}`);
  webpush.setVapidDetails(subject, publicKey, privateKey);

  let sent = 0;
  for (const sub of deliverable) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
      );
      sent += 1;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => undefined);
        console.log(`[reminders-worker] Pruned dead push subscription ${sub.id}`);
      } else {
        console.error(`[reminders-worker] Push send failed for subscription ${sub.id} (status ${status ?? 'unknown'})`);
      }
    }
  }
  return sent;
};

@Injectable()
export class MailService implements ReminderMailer {
  private readonly logger = new Logger(MailService.name);

  private async getTransporter() {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT ?? 587);
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASSWORD;
    const from = process.env.EMAIL_FROM ?? 'noreply@myday.local';

    if (!host) {
      return null;
    }

    const nodemailer = await import('nodemailer');
    return {
      transporter: nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: user && pass ? { user, pass } : undefined,
      }),
      from,
    };
  }

  async sendReminderEmail(email: string, title: string, remindAt: Date, userTimezone: string) {
    const transport = await this.getTransporter();
    if (!transport) {
      this.logger.log('[MAIL DEV] Reminder email skipped (SMTP not configured)');
      return;
    }
    const formattedTime = remindAt.toLocaleString('en-US', {
      timeZone: userTimezone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    await transport.transporter.sendMail({
      from: transport.from,
      to: email,
      subject: `Reminder: ${title}`,
      text: `Reminder: ${title}\nScheduled for: ${formattedTime} (${userTimezone})`,
      html: `<p>Reminder: <strong>${title}</strong></p><p>Scheduled for: ${formattedTime} (${userTimezone})</p>`,
    });
  }
}

@Module({
  providers: [MailService],
  exports: [MailService],
})
class WorkerModule {}

/**
 * Deliver every reminder that is due at `now`.
 *
 * Returns the number of reminders delivered. Safe to call concurrently: due
 * rows are claimed with `FOR UPDATE SKIP LOCKED`, so each reminder is handled
 * by exactly one worker instance.
 */
export async function processDueReminders(
  prisma: PrismaClient,
  mailService: ReminderMailer,
  now = new Date(),
  batchSize = BATCH_SIZE,
  pushSender: PushSender = sendPushToUser,
): Promise<number> {
  const sqlite = (process.env.DATABASE_URL ?? '').startsWith('file:');
  let claimed: { id: string }[];
  if (sqlite) {
    // SQLite has no FOR UPDATE SKIP LOCKED / enum casts. Claim row-by-row with
    // a conditional update (status must still be SCHEDULED); the desktop runs
    // exactly one worker, and the conditional update keeps this safe regardless.
    await prisma.reminder.updateMany({
      where: { status: ReminderStatus.PROCESSING, updatedAt: { lt: new Date(now.getTime() - STALE_AFTER_MS) } },
      data: { status: ReminderStatus.SCHEDULED },
    });
    const due = await prisma.reminder.findMany({
      where: { status: ReminderStatus.SCHEDULED, remindAt: { lte: now } },
      orderBy: { remindAt: 'asc' },
      take: batchSize,
      select: { id: true },
    });
    claimed = [];
    for (const row of due) {
      const res = await prisma.reminder.updateMany({
        where: { id: row.id, status: ReminderStatus.SCHEDULED },
        data: { status: ReminderStatus.PROCESSING, updatedAt: now },
      });
      if (res.count === 1) claimed.push({ id: row.id });
    }
  } else {
    // Recover rows whose worker died between claiming and finishing.
    await prisma.$executeRaw`
      UPDATE "reminders"
      SET "status" = ${ReminderStatus.SCHEDULED}::"ReminderStatus"
      WHERE "status" = ${ReminderStatus.PROCESSING}::"ReminderStatus"
        AND "updatedAt" < ${new Date(now.getTime() - STALE_AFTER_MS)}
    `;

    // Atomically claim up to `batchSize` due reminders using SKIP LOCKED.
    // Raw parameters arrive as text, so enum comparisons need an explicit cast.
    claimed = await prisma.$queryRaw<{ id: string }[]>`
      UPDATE "reminders"
      SET "status" = ${ReminderStatus.PROCESSING}::"ReminderStatus",
          "updatedAt" = ${now}
      WHERE id IN (
        SELECT id FROM "reminders"
        WHERE "status" = ${ReminderStatus.SCHEDULED}::"ReminderStatus"
          AND "remindAt" <= ${now}
        ORDER BY "remindAt"
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id
    `;
  }

  if (claimed.length === 0) return 0;

  const reminders = await prisma.reminder.findMany({
    where: { id: { in: claimed.map((r) => r.id) } },
    include: {
      user: { select: { id: true, email: true, timezone: true } },
      task: { select: { id: true, title: true } },
      event: { select: { id: true, title: true } },
    },
  });

  let delivered = 0;
  await Promise.all(
    reminders.map(async (reminder) => {
      const userTimezone = reminder.user.timezone || 'Asia/Tashkent';
      try {
        if (reminder.channel === ReminderChannel.TELEGRAM) {
          throw new Error('Telegram channel is not supported');
        }

        // Deliver email first. If it fails, no notification is written yet, so
        // the retry cannot create a duplicate in-app notification.
        if (reminder.channel === ReminderChannel.EMAIL && reminder.user.email) {
          await mailService.sendReminderEmail(
            reminder.user.email,
            reminder.title,
            reminder.remindAt,
            userTimezone,
          );
        }

        // Persist the in-app notification and the SENT status atomically.
        await prisma.$transaction([
          prisma.notification.create({
            data: {
              userId: reminder.userId,
              type: NotificationType.REMINDER,
              title: reminder.title,
              message: `Reminder: ${reminder.title}`,
              priority: NotificationPriority.NORMAL,
              entityType: 'REMINDER',
              entityId: reminder.id,
            },
          }),
          prisma.reminder.update({
            where: { id: reminder.id },
            data: { status: ReminderStatus.SENT, sentAt: now, lastError: null },
          }),
        ]);

        // Browser reminders also go out as Web Push (V2-06). A push failure
        // must not retry the reminder (the in-app notification already
        // landed), so errors are logged by id and swallowed here.
        if (reminder.channel === ReminderChannel.BROWSER) {
          try {
            await pushSender(prisma, reminder.userId, {
              title: reminder.title,
              body: `Reminder: ${reminder.title}`,
              url: '/today',
            });
          } catch (err) {
            console.error(`[reminders-worker] Push fan-out failed for reminder ${reminder.id}`, err instanceof Error ? err.message : err);
          }
        }

        delivered += 1;
        console.log(`[reminders-worker] Delivered reminder ${reminder.id}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const nextRetry = (reminder.retryCount ?? 0) + 1;
        // Log identifiers only: reminder titles and email addresses are personal data.
        console.error(`[reminders-worker] Failed to deliver reminder ${reminder.id} (attempt ${nextRetry})`);
        if (nextRetry >= MAX_RETRIES) {
          await prisma.reminder.update({
            where: { id: reminder.id },
            data: { status: ReminderStatus.FAILED, retryCount: nextRetry, lastError: message.slice(0, 500) },
          });
        } else {
          await prisma.reminder.update({
            where: { id: reminder.id },
            data: {
              status: ReminderStatus.SCHEDULED,
              retryCount: nextRetry,
              remindAt: new Date(now.getTime() + nextRetry * 60_000),
              lastError: message.slice(0, 500),
            },
          });
        }
      }
    }),
  );

  return delivered;
}

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  const mailService = app.get(MailService);
  const prisma = new PrismaClient();

  process.on('SIGTERM', async () => {
    await prisma.$disconnect();
    process.exit(0);
  });

  console.log('[reminders-worker] Starting');
  await processDueReminders(prisma, mailService);
  setInterval(() => {
    void processDueReminders(prisma, mailService).catch((err) => {
      console.error('[reminders-worker] Poll failed', err instanceof Error ? err.message : err);
    });
  }, POLL_INTERVAL_MS);
}

// Only start polling when run as a process; importing the module (e.g. from
// unit tests) must not open a database connection.
const isMain =
  typeof require !== 'undefined' &&
  typeof module !== 'undefined' &&
  require.main === module;
if (isMain) {
  void bootstrap();
}
