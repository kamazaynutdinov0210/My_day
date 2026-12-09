import { BadRequestException } from '@nestjs/common';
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
});
