import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class OwnershipService {
  constructor(private readonly prisma: PrismaService) {}

  /** Assert that the user owns the task. */
  async assertOwnedTask(userId: string, taskId: string): Promise<void> {
    const exists = await this.prisma.task.findFirst({
      where: { id: taskId, userId },
      select: { id: true },
    });
    if (!exists) throw new BadRequestException('Task not found');
  }

  /** Assert that the user owns the calendar event. */
  async assertOwnedEvent(userId: string, eventId: string): Promise<void> {
    const exists = await this.prisma.calendarEvent.findFirst({
      where: { id: eventId, userId },
      select: { id: true },
    });
    if (!exists) throw new BadRequestException('Calendar event not found');
  }

  /** Assert that every tag belongs to the user. */
  async assertOwnedTags(userId: string, tagIds: string[]): Promise<void> {
    const unique = [...new Set(tagIds)];
    if (!unique.length) return;
    const count = await this.prisma.tag.count({ where: { userId, id: { in: unique } } });
    if (count !== unique.length) throw new BadRequestException('Tag not found');
  }

  /** Assert that the user is a member of the project. */
  async assertProjectMembership(userId: string, projectId: string): Promise<void> {
    const exists = await this.prisma.projectMember.findFirst({
      where: { projectId, userId },
      select: { id: true },
    });
    if (!exists) throw new BadRequestException('Project not found or access denied');
  }

  /** Assert ownership of multiple related entities at once. */
  async assertOwned(userId: string, ids: { taskId?: string; eventId?: string; projectId?: string }): Promise<void> {
    await Promise.all([
      ids.taskId ? this.assertOwnedTask(userId, ids.taskId) : Promise.resolve(),
      ids.eventId ? this.assertOwnedEvent(userId, ids.eventId) : Promise.resolve(),
      ids.projectId ? this.assertProjectMembership(userId, ids.projectId) : Promise.resolve(),
    ]);
  }
}