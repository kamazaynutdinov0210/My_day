import { describe, expect, it, vi } from 'vitest';
import { ReminderChannel, ReminderStatus } from '@prisma/client';
import { processDueReminders, sendPushToUser, type ReminderMailer } from '../src/index';

type Reminder = {
  id: string;
  userId: string;
  title: string;
  remindAt: Date;
  channel: ReminderChannel;
  status: ReminderStatus;
  retryCount: number;
  user: { id: string; email: string | null; timezone: string | null };
  task: { id: string; title: string } | null;
  event: { id: string; title: string } | null;
};

function reminder(overrides: Partial<Reminder> = {}): Reminder {
  return {
    id: 'r-1',
    userId: 'u-1',
    title: 'Stand up',
    remindAt: new Date('2026-12-05T09:00:00Z'),
    channel: ReminderChannel.BROWSER,
    status: ReminderStatus.PROCESSING,
    retryCount: 0,
    user: { id: 'u-1', email: 'user@example.com', timezone: 'Asia/Tashkent' },
    task: null,
    event: null,
    ...overrides,
  };
}

function createPrisma(rows: Reminder[], claimCounts?: number[]) {
  let call = 0;
  return {
    $executeRaw: vi.fn().mockResolvedValue(0),
    $queryRaw: vi.fn().mockImplementation(async () => {
      const count = claimCounts ? (claimCounts[call++] ?? 0) : rows.length;
      return rows.slice(0, count).map((r) => ({ id: r.id }));
    }),
    reminder: {
      findMany: vi.fn().mockResolvedValue(rows),
      update: vi.fn().mockResolvedValue({}),
    },
    notification: { create: vi.fn().mockResolvedValue({}) },
    $transaction: vi.fn().mockImplementation(async (ops: unknown[]) => Promise.all(ops)),
  };
}

function createMailer(overrides: Partial<ReminderMailer> = {}): ReminderMailer {
  return {
    sendReminderEmail: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const now = new Date('2026-12-05T09:00:01Z');

describe('processDueReminders', () => {
  it('creates exactly one notification and marks the reminder SENT', async () => {
    const prisma = createPrisma([reminder()]);
    const mailer = createMailer();

    const delivered = await processDueReminders(prisma as never, mailer, now);

    expect(delivered).toBe(1);
    expect(prisma.notification.create).toHaveBeenCalledTimes(1);
    expect(prisma.reminder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'r-1' },
        data: expect.objectContaining({ status: ReminderStatus.SENT }),
      }),
    );
  });

  it('sends an email before writing the notification for EMAIL reminders', async () => {
    const order: string[] = [];
    const prisma = createPrisma([reminder({ channel: ReminderChannel.EMAIL })]);
    const mailer = createMailer({
      sendReminderEmail: vi.fn().mockImplementation(async () => {
        order.push('email');
      }),
    });
    prisma.notification.create.mockImplementation(async () => {
      order.push('notification');
      return {};
    });

    await processDueReminders(prisma as never, mailer, now);

    expect(order).toEqual(['email', 'notification']);
    expect(mailer.sendReminderEmail).toHaveBeenCalledWith(
      'user@example.com',
      'Stand up',
      expect.any(Date),
      'Asia/Tashkent',
    );
  });

  it('does nothing when no reminders are due', async () => {
    const prisma = createPrisma([]);
    const mailer = createMailer();

    const delivered = await processDueReminders(prisma as never, mailer, now);

    expect(delivered).toBe(0);
    expect(prisma.notification.create).not.toHaveBeenCalled();
    expect(mailer.sendReminderEmail).not.toHaveBeenCalled();
  });

  it('delivers a reminder only once when two workers race for it', async () => {
    // The first caller claims the row; the second gets nothing because
    // SELECT ... FOR UPDATE SKIP LOCKED skipped the locked row.
    const prisma = createPrisma([reminder()], [1, 0]);
    const mailer = createMailer();

    const results = await Promise.all([
      processDueReminders(prisma as never, mailer, now),
      processDueReminders(prisma as never, mailer, now),
    ]);

    expect(results.reduce((sum, n) => sum + n, 0)).toBe(1);
    expect(prisma.notification.create).toHaveBeenCalledTimes(1);
  });

  it('retries with backoff when email delivery fails, without creating a notification', async () => {
    const prisma = createPrisma([reminder({ channel: ReminderChannel.EMAIL })]);
    const mailer = createMailer({
      sendReminderEmail: vi.fn().mockRejectedValue(new Error('SMTP down')),
    });

    const delivered = await processDueReminders(prisma as never, mailer, now);

    expect(delivered).toBe(0);
    expect(prisma.notification.create).not.toHaveBeenCalled();
    expect(prisma.reminder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: ReminderStatus.SCHEDULED,
          retryCount: 1,
        }),
      }),
    );
  });

  it('marks the reminder FAILED after the retry budget is exhausted', async () => {
    const prisma = createPrisma([reminder({ channel: ReminderChannel.EMAIL, retryCount: 2 })]);
    const mailer = createMailer({
      sendReminderEmail: vi.fn().mockRejectedValue(new Error('SMTP down')),
    });

    await processDueReminders(prisma as never, mailer, now);

    expect(prisma.reminder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: ReminderStatus.FAILED,
          retryCount: 3,
          lastError: 'SMTP down',
        }),
      }),
    );
  });

  it('fans out Web Push for BROWSER reminders via the injected sender', async () => {
    const prisma = createPrisma([reminder()]);
    const mailer = createMailer();
    const pushSender = vi.fn().mockResolvedValue(2);

    const delivered = await processDueReminders(prisma as never, mailer, now, 100, pushSender);

    expect(delivered).toBe(1);
    expect(pushSender).toHaveBeenCalledWith(
      prisma,
      'u-1',
      expect.objectContaining({ title: 'Stand up', url: '/today' }),
    );
  });

  it('does not push for EMAIL reminders', async () => {
    const prisma = createPrisma([reminder({ channel: ReminderChannel.EMAIL })]);
    const pushSender = vi.fn().mockResolvedValue(0);

    await processDueReminders(prisma as never, createMailer(), now, 100, pushSender);

    expect(pushSender).not.toHaveBeenCalled();
  });

  it('sendPushToUser is a no-op without VAPID keys', async () => {
    const savedPublic = process.env.VAPID_PUBLIC_KEY;
    const savedPrivate = process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    try {
      const prisma = { pushSubscription: { findMany: vi.fn() } };
      await expect(sendPushToUser(prisma as never, 'u-1', { title: 't', body: 'b', url: '/' })).resolves.toBe(0);
      expect(prisma.pushSubscription.findMany).not.toHaveBeenCalled();
    } finally {
      if (savedPublic !== undefined) process.env.VAPID_PUBLIC_KEY = savedPublic;
      if (savedPrivate !== undefined) process.env.VAPID_PRIVATE_KEY = savedPrivate;
    }
  });

  it('rejects unsupported channels instead of pretending to deliver', async () => {
    const prisma = createPrisma([reminder({ channel: ReminderChannel.TELEGRAM })]);
    const mailer = createMailer();

    await processDueReminders(prisma as never, mailer, now);

    expect(prisma.notification.create).not.toHaveBeenCalled();
    expect(mailer.sendReminderEmail).not.toHaveBeenCalled();
    expect(prisma.reminder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: ReminderStatus.SCHEDULED }),
      }),
    );
  });
});
