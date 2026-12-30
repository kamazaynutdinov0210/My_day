import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PushController } from './push.controller';

const user = { id: 'u-1', email: 'u1@example.com', timezone: 'Asia/Tashkent' };
const dto = {
  // A real browser push-service host (FCM) — non-allowlisted hosts are rejected.
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
  keys: { p256dh: 'B' + 'A'.repeat(86), auth: 'A'.repeat(22) },
};

function makePrisma(overrides: Record<string, unknown> = {}) {
  return {
    pushSubscription: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: 'sub-1', endpoint: dto.endpoint, createdAt: new Date() }),
      update: vi.fn().mockResolvedValue({ id: 'sub-1', endpoint: dto.endpoint, createdAt: new Date() }),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      ...overrides,
    },
  };
}

describe('PushController (V2-06)', () => {
  it('returns 503 for the VAPID public key when push is not configured', () => {
    const saved = process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PUBLIC_KEY;
    try {
      const controller = new PushController(makePrisma() as never);
      expect(() => controller.vapidPublicKey()).toThrow(ServiceUnavailableException);
    } finally {
      if (saved !== undefined) process.env.VAPID_PUBLIC_KEY = saved;
    }
  });

  it('creates a subscription scoped to the session user', async () => {
    const prisma = makePrisma();
    const controller = new PushController(prisma as never);
    const res = await controller.subscribe(user, dto);
    expect(res.success).toBe(true);
    expect(prisma.pushSubscription.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: 'u-1' }) }),
    );
  });

  it('rejects an endpoint already owned by a different account', async () => {
    const prisma = makePrisma({
      findUnique: vi.fn().mockResolvedValue({ id: 'sub-9', userId: 'someone-else' }),
    });
    const controller = new PushController(prisma as never);
    await expect(controller.subscribe(user, dto)).rejects.toThrow(ConflictException);
    expect(prisma.pushSubscription.create).not.toHaveBeenCalled();
    expect(prisma.pushSubscription.update).not.toHaveBeenCalled();
  });

  it('refreshes keys when the same user re-subscribes the same endpoint', async () => {
    const prisma = makePrisma({
      findUnique: vi.fn().mockResolvedValue({ id: 'sub-1', userId: 'u-1' }),
    });
    const controller = new PushController(prisma as never);
    await controller.subscribe(user, dto);
    expect(prisma.pushSubscription.update).toHaveBeenCalledTimes(1);
    expect(prisma.pushSubscription.create).not.toHaveBeenCalled();
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc123',
    'https://127.0.0.1:8443/admin',
    'https://192.168.1.10/push',
    'https://10.0.0.5/push',
    'https://172.16.0.9/push',
    'https://169.254.169.254/latest/meta-data/',
    'https://[::1]/push',
    'https://localhost/push',
    'https://push.example.com/abc',
    'https://fcm.googleapis.com.evil.example/fcm/send/abc',
    'https://evilpush.apple.com.evil.example/push',
    'https://user:pass@fcm.googleapis.com/fcm/send/abc',
    'not-a-url',
  ])('rejects a disallowed push endpoint at subscribe time: %s', async (endpoint) => {
    const prisma = makePrisma();
    const controller = new PushController(prisma as never);
    await expect(
      controller.subscribe(user, { endpoint, keys: dto.keys }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.pushSubscription.findUnique).not.toHaveBeenCalled();
    expect(prisma.pushSubscription.create).not.toHaveBeenCalled();
    expect(prisma.pushSubscription.update).not.toHaveBeenCalled();
  });

  it.each([
    'https://fcm.googleapis.com/fcm/send/abc123',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
    'https://web.push.apple.com/QWxhK2x',
    'https://wns2-db5.notify.windows.com/w/?token=AwYAA',
  ])('accepts a known browser push endpoint: %s', async (endpoint) => {
    const prisma = makePrisma({
      create: vi.fn().mockResolvedValue({ id: 'sub-1', endpoint, createdAt: new Date() }),
    });
    const controller = new PushController(prisma as never);
    const res = await controller.subscribe(user, { endpoint, keys: dto.keys });
    expect(res.success).toBe(true);
    expect(prisma.pushSubscription.create).toHaveBeenCalledTimes(1);
  });

  it('unsubscribe is owner-scoped: another user deleting the id gets 404', async () => {
    const prisma = makePrisma({
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    });
    const controller = new PushController(prisma as never);
    await expect(controller.unsubscribe(user, 'sub-of-other')).rejects.toThrow(NotFoundException);
    expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { id: 'sub-of-other', userId: 'u-1' },
    });
  });
});
