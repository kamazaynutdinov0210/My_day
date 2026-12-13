import { ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PushController } from './push.controller';

const user = { id: 'u-1', email: 'u1@example.com', timezone: 'Asia/Tashkent' };
const dto = {
  endpoint: 'https://push.example.com/abc',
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
