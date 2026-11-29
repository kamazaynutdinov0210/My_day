import { NestFactory } from '@nestjs/core';
import { Module, Injectable, Logger } from '@nestjs/common';
import { PrismaClient, ReminderStatus, ReminderChannel, NotificationType, NotificationPriority } from '@prisma/client';

const prisma = new PrismaClient();
const POLL_INTERVAL_MS = 30_000;
const BATCH_SIZE = 100;

@Injectable()
class MailService {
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
      this.logger.log(`[MAIL DEV] Reminder email queued for ${email} (SMTP not configured)`);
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

async function processDueReminders(mailService: MailService) {
  const now = new Date();

  // Atomically claim up to BATCH_SIZE due reminders using SKIP LOCKED.
  // Raw parameters arrive as text, so both enum comparisons need an explicit
  // cast to "ReminderStatus" or Postgres rejects enum = text.
  const claimed = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE "reminders"
    SET "status" = ${ReminderStatus.PROCESSING}::"ReminderStatus"
    WHERE id IN (
      SELECT id FROM "reminders"
      WHERE "status" = ${ReminderStatus.SCHEDULED}::"ReminderStatus"
        AND "remindAt" <= ${now}
      ORDER BY "remindAt"
      LIMIT ${BATCH_SIZE}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id
  `;

  if (claimed.length === 0) return;

  // Fetch full reminder details
  const reminders = await prisma.reminder.findMany({
    where: { id: { in: claimed.map((r) => r.id) } },
    include: {
      user: { select: { id: true, email: true, timezone: true } },
      task: { select: { id: true, title: true } },
      event: { select: { id: true, title: true } },
    },
  });

  await Promise.all(reminders.map(async (reminder) => {
    try {
      // Create in-app notification
      await prisma.notification.create({
        data: {
          userId: reminder.userId,
          type: NotificationType.REMINDER,
          title: reminder.title,
          message: `Reminder: ${reminder.title}`,
          priority: NotificationPriority.NORMAL,
          entityType: 'REMINDER',
          entityId: reminder.id,
        },
      });

      // Send email if channel is EMAIL
      if (reminder.channel === ReminderChannel.EMAIL && reminder.user.email) {
        await mailService.sendReminderEmail(
          reminder.user.email,
          reminder.title,
          reminder.remindAt,
          reminder.user.timezone || 'Asia/Tashkent'
        );
      }

      // Mark as sent
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: { status: ReminderStatus.SENT, sentAt: now },
      });

      console.log(`[reminders-worker] Delivered reminder ${reminder.id}`);
    } catch (err) {
      // Mark as failed with error, will be retried
      console.error(`[reminders-worker] Failed to deliver reminder ${reminder.id}:`, err);
      // In a production system, you'd want a retryCount field on the reminder
      // For now, just set back to SCHEDULED so it gets retried next poll
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: { status: ReminderStatus.SCHEDULED },
      });
    }
  }));
}

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  const mailService = app.get(MailService);

  console.log('[reminders-worker] Starting');
  await processDueReminders(mailService);
  setInterval(() => {
    void processDueReminders(mailService);
  }, POLL_INTERVAL_MS);
}

void bootstrap();

process.on('SIGTERM', async () => {
  await prisma.$disconnect();
  process.exit(0);
});