import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { OwnershipService } from './ownership.service';

function makeService(overrides: Record<string, unknown> = {}) {
  const prisma = {
    task: { findFirst: vi.fn().mockResolvedValue(null) },
    calendarEvent: { findFirst: vi.fn().mockResolvedValue(null) },
    tag: { count: vi.fn().mockResolvedValue(0) },
    projectMember: { findFirst: vi.fn().mockResolvedValue(null) },
    ...overrides,
  };
  return new OwnershipService(prisma as never);
}

describe('OwnershipService', () => {
  describe('assertOwnedTask', () => {
    it('passes when the task belongs to the user', async () => {
      const service = makeService({
        task: { findFirst: vi.fn().mockResolvedValue({ id: 'task-1' }) },
      });
      await expect(service.assertOwnedTask('u-1', 'task-1')).resolves.toBeUndefined();
    });

    it('rejects a task owned by another user (R3 inverted)', async () => {
      const service = makeService();
      await expect(service.assertOwnedTask('u-1', 'someone-elses-task')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('assertOwnedEvent', () => {
    it('passes when the event belongs to the user', async () => {
      const service = makeService({
        calendarEvent: { findFirst: vi.fn().mockResolvedValue({ id: 'event-1' }) },
      });
      await expect(service.assertOwnedEvent('u-1', 'event-1')).resolves.toBeUndefined();
    });

    it('rejects an event owned by another user', async () => {
      const service = makeService();
      await expect(service.assertOwnedEvent('u-1', 'someone-elses-event')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('assertProjectMembership', () => {
    it('passes when the user is a project member', async () => {
      const service = makeService({
        projectMember: { findFirst: vi.fn().mockResolvedValue({ id: 'membership-1' }) },
      });
      await expect(service.assertProjectMembership('u-1', 'project-1')).resolves.toBeUndefined();
    });

    it('rejects a project the user is not a member of (R7 inverted)', async () => {
      const service = makeService();
      await expect(service.assertProjectMembership('u-1', 'someone-elses-project')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('assertOwnedTags', () => {
    it('passes when all tags belong to the user', async () => {
      const service = makeService({ tag: { count: vi.fn().mockResolvedValue(2) } });
      await expect(service.assertOwnedTags('u-1', ['tag-1', 'tag-2'])).resolves.toBeUndefined();
    });

    it('rejects a tag owned by another user', async () => {
      const service = makeService({ tag: { count: vi.fn().mockResolvedValue(1) } });
      await expect(service.assertOwnedTags('u-1', ['tag-1', 'someone-elses-tag'])).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('assertOwned', () => {
    it('rejects when any referenced entity is foreign', async () => {
      const service = makeService();
      await expect(
        service.assertOwned('u-1', { taskId: 'someone-elses-task' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('passes when all referenced entities are owned', async () => {
      const service = makeService({
        task: { findFirst: vi.fn().mockResolvedValue({ id: 'task-1' }) },
        calendarEvent: { findFirst: vi.fn().mockResolvedValue({ id: 'event-1' }) },
        projectMember: { findFirst: vi.fn().mockResolvedValue({ id: 'membership-1' }) },
      });
      await expect(
        service.assertOwned('u-1', { taskId: 'task-1', eventId: 'event-1', projectId: 'project-1' }),
      ).resolves.toBeUndefined();
    });
  });
});
