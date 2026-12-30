import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { HabitsService } from './habits.service';

function makeService() {
  const prisma = {
    habit: { findMany: vi.fn(), count: vi.fn(), create: vi.fn(), findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
    habitLog: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    user: { findUnique: vi.fn().mockResolvedValue({ timezone: 'Asia/Tashkent' }) },
    notification: { create: vi.fn().mockResolvedValue({ id: 'notif-1' }) },
  };
  const activity = { create: vi.fn().mockResolvedValue({}) };
  const ownership = { assertOwned: vi.fn().mockResolvedValue({}) };
  const service = new HabitsService(prisma as never, activity as never, ownership as never);
  return { service, prisma, activity, ownership };
}

describe('HabitsService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('keeps the reminder time of a new habit and gives no note for it yet', async () => {
    const { service, prisma } = makeService();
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

    expect(prisma.habit.create).toHaveBeenCalledWith({ data: expect.objectContaining({ name: 'Meditation', reminderTime: '08:00' }) });
    expect(prisma.notification.create).not.toHaveBeenCalled();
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

  describe('current streak', () => {
    afterEach(() => vi.useRealTimers());

    /** The streak of a daily habit that was completed on the given days, as seen at `now`. */
    async function streakAt(now: string, completed: string[]) {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
      const { service, prisma } = makeService();
      const day = new Date('2026-11-01T00:00:00.000Z');
      prisma.habit.findMany.mockResolvedValue([{
        id: 'h-1', userId: 'u-1', name: 'Read', icon: 'star', color: '#8b5cf6', scheduleDays: [], reminderTime: null, position: 0,
        startDate: day, archivedAt: null, createdAt: day, updatedAt: day,
      }]);
      const logs = completed.map((date) => ({ habitId: 'h-1', date: new Date(`${date}T00:00:00.000Z`), status: 'COMPLETED' }));
      prisma.habitLog.findMany.mockImplementation(({ where }: { where: { date: { gte: Date; lt: Date } } }) =>
        Promise.resolve(logs.filter((log) => log.date >= where.date.gte && log.date < where.date.lt)));
      const month = now.slice(0, 7);
      const matrix = await service.matrix('u-1', month);
      const stats = await service.stats('u-1', month);
      expect(stats.streaks['h-1']!.current).toBe(matrix.perHabit['h-1']!.currentStreak);
      expect(matrix.perHabit['h-1']!.longestStreak).toBeGreaterThanOrEqual(matrix.perHabit['h-1']!.currentStreak);
      return matrix.perHabit['h-1']!.currentStreak;
    }

    it('ends today: the days still to come do not break it', async () => {
      expect(await streakAt('2026-12-26T07:00:00Z', ['2026-12-24', '2026-12-25', '2026-12-26'])).toBe(3);
    });

    it('is not broken by today while today is still open', async () => {
      expect(await streakAt('2026-12-26T07:00:00Z', ['2026-12-24', '2026-12-25'])).toBe(2);
    });

    it('goes on over the first day of a month', async () => {
      expect(await streakAt('2027-01-02T07:00:00Z', ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])).toBe(4);
    });

    it('is over after a missed day', async () => {
      expect(await streakAt('2026-12-26T07:00:00Z', ['2026-12-22', '2026-12-23', '2026-12-24'])).toBe(0);
    });
  });

  it('ends every week of a month on its Sunday', async () => {
    const { service, prisma } = makeService();
    prisma.habit.findMany.mockResolvedValue([]);
    prisma.habitLog.findMany.mockResolvedValue([]);
    const { weekly } = await service.stats('u-1', '2026-12');
    expect(weekly.map((week) => [week.from, week.to])).toEqual([
      ['2026-11-30', '2026-12-06'],
      ['2026-12-07', '2026-12-13'],
      ['2026-12-14', '2026-12-20'],
      ['2026-12-21', '2026-12-27'],
      ['2026-12-28', '2027-01-03'],
    ]);
  });

  it('enforces the 50-habit cap', async () => {
    const { service, prisma } = makeService();
    prisma.habit.count.mockResolvedValue(50);

    await expect(service.create('u-1', { name: 'Too many' } as never)).rejects.toThrow(BadRequestException);
  });
});
