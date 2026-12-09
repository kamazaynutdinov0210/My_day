import { NestFactory } from '@nestjs/core';
import { Module, Injectable, Logger } from '@nestjs/common';
import { PrismaClient, ReminderStatus, ReminderChannel, NotificationType, NotificationPriority } from '@prisma/client';

const POLL_INTERVAL_MS = 30_000;
const BATCH_SIZE = 100;
const MAX_RETRIES = 3;
const STALE_AFTER_MS = 10 * 60_000;

export interface ReminderMailer {
  sendReminderEmail(email: string, title: string, remindAt: Date, userTimezone: string): Promise<void>;
}

@Injectable()
class MailService implements ReminderMailer {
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
): Promise<number> {
  // Recover rows whose worker died between claiming and finishing.
  await prisma.$executeRaw`
    UPDATE "reminders"
    SET "status" = ${ReminderStatus.SCHEDULED}::"ReminderStatus"
    WHERE "status" = ${ReminderStatus.PROCESSING}::"ReminderStatus"
      AND "updatedAt" < ${new Date(now.getTime() - STALE_AFTER_MS)}
  `;

  // Atomically claim up to `batchSize` due reminders using SKIP LOCKED.
  // Raw parameters arrive as text, so enum comparisons need an explicit cast.
  const claimed = await prisma.$queryRaw<{ id: string }[]>`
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
