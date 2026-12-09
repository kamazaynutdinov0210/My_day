import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { TimeEntriesService } from './time-entries.service';

function makeService() {
  const prisma = {
    timeEntry: {
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'entry-1' }),
      update: vi.fn().mockResolvedValue({ id: 'entry-1' }),
    },
  };
  const ownership = { assertOwnedTask: vi.fn().mockResolvedValue(undefined) };
  const service = new TimeEntriesService(prisma as never, ownership as never);
  return { service, prisma, ownership };
}

describe('TimeEntriesService', () => {
  describe('list', () => {
    it('scopes to the user and applies the date window', async () => {
      const { service, prisma } = makeService();

      await service.list('u-1', 'task-1', '2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z');

      const where = {
        userId: 'u-1',
        taskId: 'task-1',
        startedAt: {
          gte: new Date('2026-12-01T00:00:00.000Z'),
          lte: new Date('2026-12-02T00:00:00.000Z'),
        },
      };
      expect(prisma.timeEntry.count).toHaveBeenCalledWith({ where });
      expect(prisma.timeEntry.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where, orderBy: { startedAt: 'desc' } }),
      );
    });
  });

  describe('create', () => {
    it('rejects an invalid startedAt', async () => {
      const { service, prisma } = makeService();

      await expect(service.create('u-1', { startedAt: 'not-a-date' })).rejects.toThrow(BadRequestException);
      expect(prisma.timeEntry.create).not.toHaveBeenCalled();
    });

    it('rejects an endedAt that is not after startedAt', async () => {
      const { service } = makeService();

      await expect(
        service.create('u-1', {
          startedAt: '2026-12-05T10:00:00.000Z',
          endedAt: '2026-12-05T09:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a second running timer', async () => {
      const { service, prisma } = makeService();
      prisma.timeEntry.findFirst.mockResolvedValue({ id: 'active-1' });

      await expect(
        service.create('u-1', { startedAt: '2026-12-05T10:00:00.000Z' }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.timeEntry.create).not.toHaveBeenCalled();
    });

    it('checks task ownership and stores the computed duration', async () => {
      const { service, prisma, ownership } = makeService();

      await service.create('u-1', {
        taskId: 'task-1',
        startedAt: '2026-12-05T10:00:00.000Z',
        endedAt: '2026-12-05T10:45:00.000Z',
        note: '  focus  ',
      });

      expect(ownership.assertOwnedTask).toHaveBeenCalledWith('u-1', 'task-1');
      expect(prisma.timeEntry.create).toHaveBeenCalledWith({
        data: {
          userId: 'u-1',
          taskId: 'task-1',
          startedAt: new Date('2026-12-05T10:00:00.000Z'),
          endedAt: new Date('2026-12-05T10:45:00.000Z'),
          durationMinutes: 45,
          source: 'MANUAL',
          note: 'focus',
        },
      });
    });

    it('does not treat a completed entry as a running timer', async () => {
      const { service, prisma } = makeService();

      await service.create('u-1', {
        startedAt: '2026-12-05T10:00:00.000Z',
        endedAt: '2026-12-05T10:30:00.000Z',
      });

      expect(prisma.timeEntry.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('stop', () => {
    it('rejects an entry that is not the user\'s', async () => {
      const { service, prisma } = makeService();
      prisma.timeEntry.findFirst.mockResolvedValue(null);

      await expect(service.stop('u-1', 'other')).rejects.toThrow(NotFoundException);
      expect(prisma.timeEntry.update).not.toHaveBeenCalled();
    });

    it('returns an already-stopped entry unchanged', async () => {
      const { service, prisma } = makeService();
      const existing = { id: 'entry-1', endedAt: new Date('2026-12-05T10:30:00.000Z') };
      prisma.timeEntry.findFirst.mockResolvedValue(existing);

      await expect(service.stop('u-1', 'entry-1')).resolves.toBe(existing);
      expect(prisma.timeEntry.update).not.toHaveBeenCalled();
    });

    it('stops a running timer and records the duration', async () => {
      const { service, prisma } = makeService();
      prisma.timeEntry.findFirst.mockResolvedValue({
        id: 'entry-1',
        endedAt: null,
        startedAt: new Date(Date.now() - 30 * 60_000),
      });

      await service.stop('u-1', 'entry-1');

      expect(prisma.timeEntry.update).toHaveBeenCalledWith({
        where: { id: 'entry-1' },
        data: { endedAt: expect.any(Date), durationMinutes: 30 },
      });
    });
  });
});
