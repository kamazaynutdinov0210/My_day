import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CalendarService } from './calendar.service';

describe('CalendarService', () => {
  it('rejects an event whose end is not after its start', async () => {
    const prisma = { calendarEvent: { create: vi.fn() } };
    const service = new CalendarService(prisma as never, { create: vi.fn() } as never, {} as never);
    await expect(service.create('user-1', {
      title: 'Bad event',
      startAt: '2026-09-25T10:00:00.000Z',
      endAt: '2026-09-25T09:00:00.000Z',
      timezone: 'Asia/Tashkent',
    })).rejects.toThrow('endAt must be after startAt');
  });

  it('R7 inverted: rejects creating an event in a project the user is not a member of', async () => {
    const prisma = { calendarEvent: { create: vi.fn() } };
    const ownership = {
      assertProjectMembership: vi.fn().mockRejectedValue(new BadRequestException('Project not found or access denied')),
    } as never;
    const service = new CalendarService(prisma as never, { create: vi.fn() } as never, ownership);

    await expect(service.create('user-1', {
      title: 'Event in foreign project',
      startAt: '2026-12-05T10:00:00.000Z',
      endAt: '2026-12-05T11:00:00.000Z',
      timezone: 'Asia/Tashkent',
      projectId: 'someone-elses-project',
    })).rejects.toThrow(BadRequestException);
    expect(prisma.calendarEvent.create).not.toHaveBeenCalled();
  });

  // V2-08: recurrence expansion + per-occurrence overrides
  describe('occurrence overrides', () => {
    const seriesRow = {
      id: 'evt-1',
      userId: 'user-1',
      title: 'Standup',
      description: null,
      startAt: new Date('2026-01-05T09:00:00.000Z'),
      endAt: new Date('2026-01-05T09:30:00.000Z'),
      timezone: 'UTC',
      location: null,
      category: 'OTHER',
      priority: 'MEDIUM',
      status: 'CONFIRMED',
      recurrenceFreq: 'WEEKLY',
      recurrenceRule: 'FREQ=WEEKLY;COUNT=4',
      projectId: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    };

    function makeService(prismaOverrides: Record<string, unknown> = {}) {
      const prisma = {
        calendarEvent: {
          findMany: vi.fn(),
          findFirst: vi.fn().mockResolvedValue(seriesRow),
        },
        calendarEventOverride: { upsert: vi.fn(), deleteMany: vi.fn() },
        ...prismaOverrides,
      };
      const service = new CalendarService(
        prisma as never,
        { create: vi.fn().mockResolvedValue({}) } as never,
        { assertProjectMembership: vi.fn() } as never,
      );
      return { prisma, service };
    }

    it('list expands the series, omits cancelled occurrences and relocates moved ones', async () => {
      const { prisma, service } = makeService();
      (prisma.calendarEvent.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
        {
          ...seriesRow,
          overrides: [
            { occurrenceStartAt: new Date('2026-01-12T09:00:00.000Z'), cancelled: true },
            {
              occurrenceStartAt: new Date('2026-01-19T09:00:00.000Z'),
              cancelled: false,
              title: 'Moved standup',
              startAt: new Date('2026-01-20T15:00:00.000Z'),
              endAt: new Date('2026-01-20T15:30:00.000Z'),
            },
          ],
        },
      ]);

      const rows = (await service.list('user-1', {
        from: '2026-01-01T00:00:00.000Z',
        to: '2026-02-01T00:00:00.000Z',
      })) as unknown as Array<Record<string, unknown>>;

      expect(rows.map((r) => r.startAt)).toEqual([
        new Date('2026-01-05T09:00:00.000Z'),
        new Date('2026-01-20T15:00:00.000Z'),
        new Date('2026-01-26T09:00:00.000Z'),
      ]);
      expect(rows[1].occurrenceStartAt).toEqual(new Date('2026-01-19T09:00:00.000Z'));
      expect(rows[1].isOverride).toBe(true);
      expect(rows[1].title).toBe('Moved standup');
      expect(rows[0].isOverride).toBe(false);
    });

    it('rejects an override addressed at a non-occurrence instant', async () => {
      const { prisma, service } = makeService();
      await expect(
        service.setOccurrenceOverride('user-1', 'evt-1', '2026-01-06T09:00:00.000Z', { cancelled: true }),
      ).rejects.toThrow('Not an occurrence of this series');
      expect(prisma.calendarEventOverride.upsert).not.toHaveBeenCalled();
    });

    it('rejects overrides on non-recurring events', async () => {
      const prisma = {
        calendarEvent: {
          findFirst: vi.fn().mockResolvedValue({ ...seriesRow, recurrenceFreq: 'NONE', recurrenceRule: null }),
        },
        calendarEventOverride: { upsert: vi.fn() },
      };
      const service = new CalendarService(prisma as never, { create: vi.fn() } as never, {} as never);
      await expect(
        service.setOccurrenceOverride('user-1', 'evt-1', '2026-01-05T09:00:00.000Z', { cancelled: true }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.calendarEventOverride.upsert).not.toHaveBeenCalled();
    });

    it('never touches another user\'s series (owner-scoped lookup)', async () => {
      const prisma = {
        calendarEvent: { findFirst: vi.fn().mockResolvedValue(null) },
        calendarEventOverride: { upsert: vi.fn(), deleteMany: vi.fn() },
      };
      const service = new CalendarService(prisma as never, { create: vi.fn() } as never, {} as never);
      await expect(
        service.setOccurrenceOverride('attacker', 'evt-1', '2026-01-05T09:00:00.000Z', { cancelled: true }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.calendarEvent.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'evt-1', userId: 'attacker' } }),
      );
      expect(prisma.calendarEventOverride.upsert).not.toHaveBeenCalled();
    });

    it('upserts a skip-occurrence override scoped to the owner', async () => {
      const { prisma, service } = makeService();
      (prisma.calendarEventOverride.upsert as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'ov-1' });
      await service.setOccurrenceOverride('user-1', 'evt-1', '2026-01-12T09:00:00.000Z', { cancelled: true });
      expect(prisma.calendarEventOverride.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            seriesId_occurrenceStartAt: {
              seriesId: 'evt-1',
              occurrenceStartAt: new Date('2026-01-12T09:00:00.000Z'),
            },
          },
          create: expect.objectContaining({ userId: 'user-1', cancelled: true }),
        }),
      );
    });

    it('moves stored exceptions together with the series time', async () => {
      const update = vi.fn().mockResolvedValue({ id: 'evt-1' });
      const override = { id: 'ov-1', seriesId: 'evt-1', userId: 'user-1', cancelled: true, occurrenceStartAt: new Date('2026-01-12T09:00:00.000Z') };
      const { prisma, service } = makeService({
        calendarEvent: { findFirst: vi.fn().mockResolvedValue(seriesRow), update },
        calendarEventOverride: { findMany: vi.fn().mockResolvedValue([override]), deleteMany: vi.fn(), createMany: vi.fn() },
        $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
      });
      const overrides = prisma.calendarEventOverride as unknown as Record<string, ReturnType<typeof vi.fn>>;

      await service.update('user-1', 'evt-1', { startAt: '2026-01-05T11:00:00.000Z', endAt: '2026-01-05T11:30:00.000Z' });
      expect(overrides.createMany).toHaveBeenCalledWith({
        data: [{ ...override, occurrenceStartAt: new Date('2026-01-12T11:00:00.000Z') }],
      });

      overrides.createMany!.mockClear();
      await service.update('user-1', 'evt-1', { title: 'Renamed' });
      expect(overrides.createMany).not.toHaveBeenCalled();
    });

    it('removing an override restores the series occurrence', async () => {
      const { prisma, service } = makeService();
      (prisma.calendarEventOverride.deleteMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 1 });
      const res = await service.removeOccurrenceOverride('user-1', 'evt-1', '2026-01-12T09:00:00.000Z');
      expect(res).toEqual({ deleted: true });
    });

    it('removing a non-existent override is a 404', async () => {
      const { prisma, service } = makeService();
      (prisma.calendarEventOverride.deleteMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 0 });
      await expect(
        service.removeOccurrenceOverride('user-1', 'evt-1', '2026-01-12T09:00:00.000Z'),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
