import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BriefingService } from './briefing.service';

function makeService(timezone: string | null = 'Asia/Tashkent') {
  const prisma = {
    user: { findUnique: vi.fn().mockResolvedValue(timezone ? { timezone } : null) },
    calendarEvent: { count: vi.fn().mockResolvedValue(2) },
    task: { count: vi.fn().mockResolvedValue(3) },
    timeEntry: { findMany: vi.fn().mockResolvedValue([]) },
    dailyBriefing: {
      upsert: vi.fn().mockResolvedValue({ id: 'briefing-1' }),
      findUnique: vi.fn().mockResolvedValue(null),
    },
  };
  const service = new BriefingService(prisma as never);
  return { service, prisma };
}

describe('BriefingService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the user\'s timezone instead of the server day', async () => {
    // 18:00 UTC is already 23:00 on 5 Dec in Tashkent (UTC+5).
    vi.setSystemTime(new Date('2026-12-05T18:00:00.000Z'));
    const { service, prisma } = makeService('Asia/Tashkent');
    const start = new Date('2026-12-04T19:00:00.000Z');
    const end = new Date('2026-12-05T19:00:00.000Z');
    const yesterdayStart = new Date('2026-12-03T19:00:00.000Z');

    await service.generate('u-1');

    expect(prisma.calendarEvent.count).toHaveBeenCalledWith({
      where: { userId: 'u-1', startAt: { gte: start, lt: end } },
    });
    expect(prisma.task.count).toHaveBeenCalledWith({
      where: { userId: 'u-1', status: { not: 'COMPLETED' }, dueDate: { lt: new Date('2026-12-05T18:00:00.000Z') } },
    });
    expect(prisma.task.count).toHaveBeenCalledWith({
      where: {
        userId: 'u-1',
        status: 'COMPLETED',
        completedAt: { gte: yesterdayStart, lt: start },
      },
    });
    expect(prisma.timeEntry.findMany).toHaveBeenCalledWith({
      where: { userId: 'u-1', startedAt: { gte: start, lt: end } },
      select: { durationMinutes: true },
    });
    expect(prisma.dailyBriefing.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId_date: { userId: 'u-1', date: start } } }),
    );
  });

  it('ends the day at the next local midnight on a DST spring-forward day', async () => {
    // New York springs forward on 8 Mar 2026, so the local day is 23 hours long.
    vi.setSystemTime(new Date('2026-03-08T12:00:00.000Z'));
    const { service, prisma } = makeService('America/New_York');
    const start = new Date('2026-03-08T05:00:00.000Z');
    const end = new Date('2026-03-09T04:00:00.000Z');
    const yesterdayStart = new Date('2026-03-07T05:00:00.000Z');

    await service.generate('u-1');

    expect(prisma.calendarEvent.count).toHaveBeenCalledWith({
      where: { userId: 'u-1', startAt: { gte: start, lt: end } },
    });
    expect(prisma.task.count).toHaveBeenCalledWith({
      where: {
        userId: 'u-1',
        status: 'COMPLETED',
        completedAt: { gte: yesterdayStart, lt: start },
      },
    });
  });

  it('falls back to a safe timezone when the user has none', async () => {
    vi.setSystemTime(new Date('2026-12-05T18:00:00.000Z'));
    const { service, prisma } = makeService(null);

    await service.generate('u-1');

    expect(prisma.calendarEvent.count).toHaveBeenCalledWith({
      where: {
        userId: 'u-1',
        startAt: {
          gte: new Date('2026-12-04T19:00:00.000Z'),
          lt: new Date('2026-12-05T19:00:00.000Z'),
        },
      },
    });
  });

  it('sums only non-null focus minutes', async () => {
    vi.setSystemTime(new Date('2026-12-05T18:00:00.000Z'));
    const { service, prisma } = makeService('Asia/Tashkent');
    prisma.timeEntry.findMany.mockResolvedValue([{ durationMinutes: 30 }, { durationMinutes: null }, { durationMinutes: 15 }]);

    await service.generate('u-1');

    expect(prisma.dailyBriefing.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ stats: expect.objectContaining({ focusMinutes: 45 }) }),
      }),
    );
  });

  it('returns an existing briefing for today without regenerating', async () => {
    vi.setSystemTime(new Date('2026-12-05T18:00:00.000Z'));
    const { service, prisma } = makeService('Asia/Tashkent');
    const existing = { id: 'briefing-existing' };
    prisma.dailyBriefing.findUnique.mockResolvedValue(existing);

    await expect(service.today('u-1')).resolves.toBe(existing);
    expect(prisma.dailyBriefing.upsert).not.toHaveBeenCalled();
  });
});
