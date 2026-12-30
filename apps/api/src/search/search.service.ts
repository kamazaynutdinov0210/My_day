import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { searchFilters } from '../common/search-filter';

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async searchQuery(userId: string, q: string) {
    const term = q.trim();
    if (!term) {
      return { tasks: [], projects: [], events: [], notes: [], messages: [], emails: [] };
    }

    const [tasks, projects, events, notes, messages, emails] = await Promise.all([
      this.prisma.task.findMany({
        where: {
          userId,
          OR: searchFilters(['title', 'description'], term, this.prisma.isSqlite),
        },
        take: 20,
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.project.findMany({
        where: {
          OR: [
            { ownerId: userId },
            { members: { some: { userId } } },
          ],
          AND: {
            OR: searchFilters(['name', 'description'], term, this.prisma.isSqlite),
          },
        },
        take: 20,
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.calendarEvent.findMany({
        where: {
          userId,
          OR: searchFilters(['title', 'description', 'location'], term, this.prisma.isSqlite),
        },
        take: 20,
        orderBy: { startAt: 'desc' },
      }),
      this.prisma.note.findMany({
        where: {
          userId,
          OR: searchFilters(['title', 'content'], term, this.prisma.isSqlite),
        },
        take: 20,
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.message.findMany({
        where: {
          userId,
          OR: searchFilters(['body'], term, this.prisma.isSqlite),
        },
        take: 20,
        orderBy: { receivedAt: 'desc' },
      }),
      this.prisma.emailMessage.findMany({
        where: {
          userId,
          OR: searchFilters(['subject', 'bodyPreview', 'from'], term, this.prisma.isSqlite),
        },
        take: 20,
        orderBy: { receivedAt: 'desc' },
      }),
    ]);

    return { tasks, projects, events, notes, messages, emails };
  }
}