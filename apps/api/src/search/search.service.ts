import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { containsInsensitive } from '../common/sqlite-compat';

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
          OR: [
            { title: containsInsensitive(term, this.prisma.isSqlite) },
            { description: containsInsensitive(term, this.prisma.isSqlite) },
          ],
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
            OR: [
              { name: containsInsensitive(term, this.prisma.isSqlite) },
              { description: containsInsensitive(term, this.prisma.isSqlite) },
            ],
          },
        },
        take: 20,
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.calendarEvent.findMany({
        where: {
          userId,
          OR: [
            { title: containsInsensitive(term, this.prisma.isSqlite) },
            { description: containsInsensitive(term, this.prisma.isSqlite) },
            { location: containsInsensitive(term, this.prisma.isSqlite) },
          ],
        },
        take: 20,
        orderBy: { startAt: 'desc' },
      }),
      this.prisma.note.findMany({
        where: {
          userId,
          OR: [
            { title: containsInsensitive(term, this.prisma.isSqlite) },
            { content: containsInsensitive(term, this.prisma.isSqlite) },
          ],
        },
        take: 20,
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.message.findMany({
        where: {
          userId,
          body: containsInsensitive(term, this.prisma.isSqlite),
        },
        take: 20,
        orderBy: { receivedAt: 'desc' },
      }),
      this.prisma.emailMessage.findMany({
        where: {
          userId,
          OR: [
            { subject: containsInsensitive(term, this.prisma.isSqlite) },
            { bodyPreview: containsInsensitive(term, this.prisma.isSqlite) },
            { from: containsInsensitive(term, this.prisma.isSqlite) },
          ],
        },
        take: 20,
        orderBy: { receivedAt: 'desc' },
      }),
    ]);

    return { tasks, projects, events, notes, messages, emails };
  }
}