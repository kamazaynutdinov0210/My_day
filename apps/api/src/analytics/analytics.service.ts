import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { decodeNumberArray } from '../common/sqlite-compat';
import { zonedDayRange } from '@my-day/types';
import { habitScheduledOn } from '@my-day/types';

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  private async getUserTimezone(userId: string): Promise<string> {
    const user = await this.prisma.user?.findUnique?.({ where: { id: userId }, select: { timezone: true } });
    return user?.timezone ?? 'Asia/Tashkent';
  }

  async overview(userId: string, from?: string, to?: string) {
    const now = new Date();
    const toDate = to ? new Date(to) : now;
    const fromDate = from ? new Date(from) : new Date(now.getTime() - 7 * 86_400_000);
    const tz = await this.getUserTimezone(userId);

    const trendDays = Array.from({ length: 7 }, (_, idx) => {
      const i = 6 - idx;
      const dayDate = new Date(now.getTime() - i * 86_400_000);
      const { from: df, to: dt } = zonedDayRange(tz, dayDate);
      return { dayStart: new Date(df), dayEnd: new Date(dt) };
    });
    const trendFrom = trendDays[0]?.dayStart ?? fromDate;
    const trendTo = trendDays[6]?.dayEnd ?? toDate;

    const [totalTasks, completedTasks, overdueTasks, projects, timeEntries, events, trendCompleted] = await Promise.all([
      this.prisma.task.count({ where: { userId } }),
      this.prisma.task.count({ where: { userId, status: 'COMPLETED', completedAt: { gte: fromDate, lte: toDate } } }),
      this.prisma.task.count({ where: { userId, status: { not: 'COMPLETED' }, dueDate: { lt: now } } }),
      this.prisma.project.findMany({ where: { ownerId: userId }, select: { id: true, name: true, tasks: { select: { status: true } } } }),
      this.prisma.timeEntry.findMany({ where: { userId, startedAt: { gte: fromDate, lte: toDate } }, select: { durationMinutes: true } }),
      this.prisma.calendarEvent.findMany({ where: { userId, startAt: { gte: fromDate, lte: toDate } }, select: { startAt: true, endAt: true } }),
      // Single query for the 7-day trend instead of one count query per day.
      this.prisma.task.findMany({
        where: { userId, status: 'COMPLETED', completedAt: { gte: trendFrom, lt: trendTo } },
        select: { completedAt: true },
      }),
    ]);

    const completionRate = totalTasks > 0 ? completedTasks / totalTasks : 0;

    const projectProgress = projects.map((p) => {
      const total = p.tasks.length;
      const done = p.tasks.filter((t) => t.status === 'COMPLETED').length;
      return { projectId: p.id, name: p.name, progressPercent: total > 0 ? Math.round((done / total) * 100) : 0 };
    });

    const actualMinutes = timeEntries.reduce((acc, e) => acc + (e.durationMinutes ?? 0), 0);
    const scheduledMinutes = events.reduce((acc, e) => acc + Math.round((new Date(e.endAt).getTime() - new Date(e.startAt).getTime()) / 60000), 0);

    const counts = trendDays.map(({ dayStart, dayEnd }) =>
      trendCompleted.reduce((acc, task) => {
        const at = task.completedAt;
        return at && at >= dayStart && at < dayEnd ? acc + 1 : acc;
      }, 0),
    );
    const trend = trendDays.map(({ dayStart }, idx) => ({
      date: dayStart.toISOString().slice(0, 10),
      completedTasks: counts[idx] ?? 0,
      focusMinutes: 0,
    }));

    // Habit figures for today (additive; computed from real HabitLog rows).
    const todayRange = zonedDayRange(tz, now);
    const todayYmd = new Date(todayRange.from).toISOString().slice(0, 10);
    const habits = (await this.prisma.habit.findMany({ where: { userId, archivedAt: null } })).map((h) => ({
      ...h,
      scheduleDays: decodeNumberArray(h.scheduleDays),
    }));
    const habitsActive = habits.length;
    const habitsCompletedToday = await this.prisma.habitLog.count({
      where: { userId, status: 'COMPLETED', date: { gte: new Date(todayRange.from), lt: new Date(todayRange.to) } },
    });
    const habitsScheduledToday = habits.filter((h) => habitScheduledOn(h, todayYmd)).length;

    return {
      range: { from: fromDate.toISOString(), to: toDate.toISOString() },
      tasksCompleted: completedTasks,
      tasksOverdue: overdueTasks,
      completionRate,
      scheduledMinutes,
      actualMinutes,
      meetingMinutes: scheduledMinutes,
      focusMinutes: actualMinutes,
      projectProgress,
      trend,
      habitsActive,
      habitsCompletedToday,
      habitCompletionRate: habitsScheduledToday > 0 ? habitsCompletedToday / habitsScheduledToday : null,
    };
  }
}
