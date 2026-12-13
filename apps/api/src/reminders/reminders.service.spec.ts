import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { RemindersService } from './reminders.service';

function makeService() {
  const prisma = {
    reminder: {
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: 'reminder-1' }),
      findFirst: vi.fn(),
      update: vi.fn().mockResolvedValue({ id: 'reminder-1' }),
      delete: vi.fn().mockResolvedValue({}),
    },
  };
  const ownership = {
    assertOwnedTask: vi.fn().mockResolvedValue(undefined),
    assertOwnedEvent: vi.fn().mockResolvedValue(undefined),
  };
  const service = new RemindersService(prisma as never, ownership as never);
  return { service, prisma, ownership };
}

describe('RemindersService', () => {
  describe('list', () => {
    it('scopes the query to the user and paginates', async () => {
      const { service, prisma } = makeService();

      await service.list('u-1', ['SCHEDULED'], 'task-1', undefined, 2, 10);

      expect(prisma.reminder.count).toHaveBeenCalledWith({
        where: { userId: 'u-1', status: { in: ['SCHEDULED'] }, taskId: 'task-1' },
      });
      expect(prisma.reminder.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 10, take: 10, orderBy: { remindAt: 'asc' } }),
      );
    });
  });

  describe('create', () => {
    it('normalizes the title, date and defaults', async () => {
      const { service, prisma } = makeService();

      await service.create('u-1', { title: '  Stand up  ', remindAt: '2026-12-05T09:00:00.000Z' });

      expect(prisma.reminder.create).toHaveBeenCalledWith({
        data: {
          userId: 'u-1',
          title: 'Stand up',
          remindAt: new Date('2026-12-05T09:00:00.000Z'),
          channel: 'BROWSER',
          taskId: null,
          eventId: null,
        },
      });
    });

    it('checks ownership of a linked task and event', async () => {
      const { service, prisma, ownership } = makeService();

      await service.create('u-1', {
        title: 'Review',
        remindAt: '2026-12-05T09:00:00.000Z',
        taskId: 'task-1',
        eventId: 'event-1',
      });

      expect(ownership.assertOwnedTask).toHaveBeenCalledWith('u-1', 'task-1');
      expect(ownership.assertOwnedEvent).toHaveBeenCalledWith('u-1', 'event-1');
      expect(prisma.reminder.create).toHaveBeenCalled();
    });

    it('does not create a reminder when the linked entity is not owned', async () => {
      const { service, prisma, ownership } = makeService();
      ownership.assertOwnedTask.mockRejectedValue(new NotFoundException('Task not found'));

      await expect(
        service.create('u-1', {
          title: 'Review',
          remindAt: '2026-12-05T09:00:00.000Z',
          taskId: 'someone-elses-task',
        }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.reminder.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('rejects a reminder that is not the user\'s', async () => {
      const { service, prisma } = makeService();
      prisma.reminder.findFirst.mockResolvedValue(null);

      await expect(service.update('u-1', 'other', { title: 'x' })).rejects.toThrow(NotFoundException);
      expect(prisma.reminder.update).not.toHaveBeenCalled();
    });

    it('updates only the provided fields', async () => {
      const { service, prisma } = makeService();
      prisma.reminder.findFirst.mockResolvedValue({ id: 'reminder-1' });

      await service.update('u-1', 'reminder-1', { title: '  Later  ', remindAt: '2026-12-06T09:00:00.000Z' });

      expect(prisma.reminder.update).toHaveBeenCalledWith({
        where: { id: 'reminder-1' },
        data: { title: 'Later', remindAt: new Date('2026-12-06T09:00:00.000Z') },
      });
    });
  });

  describe('remove', () => {
    it('rejects a reminder that is not the user\'s', async () => {
      const { service, prisma } = makeService();
      prisma.reminder.findFirst.mockResolvedValue(null);

      await expect(service.remove('u-1', 'other')).rejects.toThrow(NotFoundException);
      expect(prisma.reminder.delete).not.toHaveBeenCalled();
    });

    it('deletes an owned reminder', async () => {
      const { service, prisma } = makeService();
      prisma.reminder.findFirst.mockResolvedValue({ id: 'reminder-1' });

      await expect(service.remove('u-1', 'reminder-1')).resolves.toBeNull();
      expect(prisma.reminder.delete).toHaveBeenCalledWith({ where: { id: 'reminder-1' } });
    });
  });
});
