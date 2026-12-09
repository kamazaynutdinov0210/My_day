import { Injectable } from '@nestjs/common';
import { zonedDayRange } from '@my-day/types';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class BriefingService {
  constructor(private readonly prisma: PrismaService) {}

  private async getUserTimezone(userId: string): Promise<string> {
    const user = await this.prisma.user?.findUnique?.({ where: { id: userId }, select: { timezone: true } });
    return user?.timezone ?? 'Asia/Tashkent';
  }

  async generate(userId: string, useAI = false) {
    const now = new Date();
    const timezone = await this.getUserTimezone(userId);
    const { from, to } = zonedDayRange(timezone, now);
    const start = new Date(from);
    const end = new Date(to);
    // The instant just before local midnight belongs to the previous local day;
    // resolving it through the same helper keeps DST days correct.
    const yesterdayStart = new Date(zonedDayRange(timezone, new Date(start.getTime() - 1)).from);

    const [meetingsCount, activeTasks, overdueTasks, yesterdayCompleted, timeEntries] = await Promise.all([
      this.prisma.calendarEvent.count({ where: { userId, startAt: { gte: start, lt: end } } }),
      this.prisma.task.count({ where: { userId, status: { not: 'COMPLETED' } } }),
      this.prisma.task.count({ where: { userId, status: { not: 'COMPLETED' }, dueDate: { lt: now } } }),
      this.prisma.task.count({ where: { userId, status: 'COMPLETED', completedAt: { gte: yesterdayStart, lt: start } } }),
      this.prisma.timeEntry.findMany({ where: { userId, startedAt: { gte: start, lt: end } }, select: { durationMinutes: true } }),
    ]);

    const focusMinutes = timeEntries.reduce((acc, e) => acc + (e.durationMinutes ?? 0), 0);

    const stats = {
      meetingsCount,
      activeTasks,
      overdueTasks,
      yesterdayCompleted,
      focusMinutes,
    };

    const briefing = await this.prisma.dailyBriefing.upsert({
      where: { userId_date: { userId, date: start } },
      create: {
        userId,
        date: start,
        summary: `You have ${meetingsCount} meetings and ${activeTasks} active tasks today.`,
        stats,
        generatedBy: useAI ? 'ai' : 'template',
      },
      update: {
        summary: `You have ${meetingsCount} meetings and ${activeTasks} active tasks today.`,
        stats,
        generatedBy: useAI ? 'ai' : 'template',
      },
    });

    return briefing;
  }

  async today(userId: string) {
    const now = new Date();
    const timezone = await this.getUserTimezone(userId);
    const { from } = zonedDayRange(timezone, now);
    const start = new Date(from);
    const existing = await this.prisma.dailyBriefing.findUnique({
      where: { userId_date: { userId, date: start } },
    });
    if (existing) return existing;
    return this.generate(userId);
  }
}
