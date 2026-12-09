import { describe, expect, it, vi, beforeEach } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { HabitsService } from './habits.service';

function makeService() {
  const prisma = {
    habit: { findMany: vi.fn(), count: vi.fn(), create: vi.fn(), findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
    habitLog: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    user: { findUnique: vi.fn().mockResolvedValue({ timezone: 'Asia/Tashkent' }) },
  };
  const activity = { create: vi.fn().mockResolvedValue({}) };
  const notifications = { create: vi.fn().mockResolvedValue({ id: 'notif-1' }) };
  const ownership = { assertOwned: vi.fn().mockResolvedValue({}) };
  const service = new HabitsService(prisma as never, activity as never, notifications as never, ownership as never);
  return { service, prisma, activity, notifications, ownership };
}

describe('HabitsService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates a habit and sends a notification when reminderTime is set', async () => {
    const { service, prisma, notifications } = makeService();
    prisma.habit.count.mockResolvedValue(0);
    prisma.habit.findFirst.mockResolvedValue(null);
    prisma.habit.create.mockResolvedValue({
      id: 'h-1',
      userId: 'u-1',
      name: 'Meditation',
      icon: 'star',
      color: '#8b5cf6',
      scheduleDays: [],
      reminderTime: '08:00',
      position: 0,
      startDate: new Date(),
      archivedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await service.create('u-1', { name: 'Meditation', reminderTime: '08:00' } as never);

    expect(notifications.create).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'u-1',
      title: 'Habit reminder: Meditation',
      entityType: 'HABIT',
      entityId: 'h-1',
    }));
  });

  it('rejects marking a future day completed', async () => {
    const { service, prisma } = makeService();
    prisma.habit.findFirst.mockResolvedValue({
      id: 'h-1',
      startDate: new Date('2026-01-01'),
      scheduleDays: [0, 1, 2, 3, 4, 5, 6],
      reminderTime: null,
    });
    prisma.user.findUnique.mockResolvedValue({ timezone: 'Asia/Tashkent' });

    await expect(service.setLog('u-1', 'h-1', '2099-01-01', { status: 'COMPLETED' } as never)).rejects.toThrow(BadRequestException);
  });

  it('rejects logging before startDate', async () => {
    const { service, prisma } = makeService();
    prisma.habit.findFirst.mockResolvedValue({
      id: 'h-1',
      startDate: new Date('2026-06-01'),
      scheduleDays: [],
      reminderTime: null,
    });

    await expect(service.setLog('u-1', 'h-1', '2026-01-01', { status: 'COMPLETED' } as never)).rejects.toThrow(BadRequestException);
  });

  it('throws NotFound for an unowned habit', async () => {
    const { service, prisma } = makeService();
    prisma.habit.findFirst.mockResolvedValue(null);

    await expect(service.update('u-1', 'nope', { name: 'X' } as never)).rejects.toThrow(NotFoundException);
  });

  it('enforces the 50-habit cap', async () => {
    const { service, prisma } = makeService();
    prisma.habit.count.mockResolvedValue(50);

    await expect(service.create('u-1', { name: 'Too many' } as never)).rejects.toThrow(BadRequestException);
  });
});
