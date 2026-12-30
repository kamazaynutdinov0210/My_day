import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { OutboundMailDispatcher } from './outbound-mail.dispatcher';

function makeRow(overrides = {}) {
  return {
    id: 'mail-1',
    toEmail: 'user@example.com',
    subject: 'Verify',
    bodyText: 'open https://example.test/verify#token=secret',
    bodyHtml: null,
    attempts: 0,
    status: 'PENDING',
    ...overrides,
  };
}

describe('OutboundMailDispatcher', () => {
  it('claims a due row, sends it, and marks it SENT', async () => {
    const row = makeRow();
    const prisma = {
      outboundEmail: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([row]),
        update: vi.fn().mockResolvedValue({}),
      },
    };
    const mail = { sendOutboundEmail: vi.fn().mockResolvedValue(true) };
    const dispatcher = new OutboundMailDispatcher(prisma as never, mail as never);

    await expect(dispatcher.pollOnce(new Date())).resolves.toBe(1);

    // Reclaim pass first, then the atomic claim.
    expect(prisma.outboundEmail.updateMany).toHaveBeenCalledTimes(2);
    expect(mail.sendOutboundEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'user@example.com', subject: 'Verify' }),
    );
    expect(prisma.outboundEmail.update).toHaveBeenCalledWith({
      where: { id: 'mail-1' },
      data: expect.objectContaining({ status: 'SENT', lastError: null }),
    });
  });

  it('skips a row another instance claimed first (count 0)', async () => {
    const prisma = {
      outboundEmail: {
        updateMany: vi.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }),
        findMany: vi.fn().mockResolvedValue([makeRow()]),
        update: vi.fn(),
      },
    };
    const mail = { sendOutboundEmail: vi.fn() };
    const dispatcher = new OutboundMailDispatcher(prisma as never, mail as never);

    await dispatcher.pollOnce();
    expect(mail.sendOutboundEmail).not.toHaveBeenCalled();
    expect(prisma.outboundEmail.update).not.toHaveBeenCalled();
  });

  it('reschedules with backoff on failure and never stores the body in lastError', async () => {
    const prisma = {
      outboundEmail: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([makeRow()]),
        update: vi.fn().mockResolvedValue({}),
      },
    };
    const mail = {
      sendOutboundEmail: vi.fn().mockRejectedValue(new Error('SMTP connection refused')),
    };
    const dispatcher = new OutboundMailDispatcher(prisma as never, mail as never);
    const now = new Date('2026-12-12T00:00:00Z');

    await dispatcher.pollOnce(now);

    const updateArg = prisma.outboundEmail.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateArg.data.status).toBe('PENDING');
    expect(updateArg.data.attempts).toBe(1);
    expect(updateArg.data.lastError).toBe('SMTP connection refused');
    expect((updateArg.data.nextAttemptAt as Date).getTime()).toBe(now.getTime() + 60_000);
  });

  it('marks the row FAILED after the maximum attempts', async () => {
    const prisma = {
      outboundEmail: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([makeRow({ attempts: 4 })]),
        update: vi.fn().mockResolvedValue({}),
      },
    };
    const mail = { sendOutboundEmail: vi.fn().mockRejectedValue(new Error('boom')) };
    const dispatcher = new OutboundMailDispatcher(prisma as never, mail as never);

    await dispatcher.pollOnce();

    const updateArg = prisma.outboundEmail.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateArg.data).toEqual(expect.objectContaining({ status: 'FAILED', attempts: 5 }));
  });

  it.each([
    [{ code: 'EENVELOPE', responseCode: 550 }, 'EENVELOPE 550'],
    [{ code: 'ECONNREFUSED' }, 'ECONNREFUSED'],
    [{}, 'no code'],
  ])('logs the kind of failure %o, but not what the mail server wrote', async (codes, kind) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const prisma = {
      outboundEmail: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([makeRow({ attempts: 4 })]),
        update: vi.fn().mockResolvedValue({}),
      },
    };
    // A mail server may repeat the address, or a link it does not like.
    const text = '550 5.1.1 <user@example.com>: https://example.test/verify#token=secret';
    const mail = { sendOutboundEmail: vi.fn().mockRejectedValue(Object.assign(new Error(text), codes)) };

    await new OutboundMailDispatcher(prisma as never, mail as never).pollOnce();
    const logged = [...warn.mock.calls];
    warn.mockRestore();

    expect(logged).toEqual([[`Outbound email mail-1 failed permanently after 5 attempts: ${kind} (more in its lastError)`]]);
    expect(prisma.outboundEmail.update.mock.calls[0][0]).toMatchObject({ data: { lastError: text } });
  });
});
