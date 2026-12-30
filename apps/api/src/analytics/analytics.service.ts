import { BadRequestException, Injectable } from '@nestjs/common';
import { habitScheduledOn, zonedDayRange } from '@my-day/types';
import { CalendarService } from '../calendar/calendar.service';
import { decodeNumberArray } from '../common/sqlite-compat';
import { PrismaService } from '../prisma/prisma.service';

const MINUTE = 60_000;
const DAY = 86_400_000;
/** Longer ranges would only make one request expensive. */
const MAX_RANGE = 366 * DAY;

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calendar: CalendarService,
  ) {}

  private async getUserTimezone(userId: string): Promise<string> {
    const user = await this.prisma.user?.findUnique?.({ where: { id: userId }, select: { timezone: true } });
    return user?.timezone ?? 'Asia/Tashkent';
  }

  /** Numbers for [from, to), the last seven days of the user unless told otherwise. The totals are the sums of the days in `trend`. */
  async overview(userId: string, from?: string, to?: string) {
    const now = new Date();
    const tz = await this.getUserTimezone(userId);
    const toDate = to ? new Date(to) : now;
    const fromDate = new Date(from ?? zonedDayRange(tz, new Date(now.getTime() - 6 * DAY)).from);
    const length = toDate.getTime() - fromDate.getTime();
    if (!(length > 0 && length <= MAX_RANGE)) throw new BadRequestException('from and to must be dates in this order, at most a year apart');

    const [totalTasks, completed, tasksOverdue, projects, entries, events] = await Promise.all([
      this.prisma.task.count({ where: { userId } }),
      this.prisma.task.findMany({
        where: { userId, status: 'COMPLETED', completedAt: { gte: fromDate, lt: toDate } },
        select: { completedAt: true },
      }),
      this.prisma.task.count({ where: { userId, status: { notIn: ['COMPLETED', 'CANCELLED'] }, dueDate: { lt: now } } }),
      this.prisma.project.findMany({ where: { ownerId: userId }, select: { id: true, name: true, tasks: { select: { status: true } } } }),
      this.prisma.timeEntry.findMany({
        where: { userId, startedAt: { lt: toDate }, OR: [{ endedAt: null }, { endedAt: { gt: fromDate } }] },
        select: { startedAt: true, endedAt: true },
      }),
      this.calendar.list(userId, { from: fromDate.toISOString(), to: toDate.toISOString() }),
    ]);

    const calendarDay = new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    const ymd = (instant: number | Date) => calendarDay.format(instant);

    const tasksOn = new Map<string, number>();
    for (const { completedAt } of completed) {
      if (completedAt) tasksOn.set(ymd(completedAt), (tasksOn.get(ymd(completedAt)) ?? 0) + 1);
    }

    // A session over midnight counts on both days, a running one up to now.
    const trackedOn = new Map<string, number>();
    for (const { startedAt, endedAt } of entries) {
      const end = Math.min((endedAt ?? now).getTime(), toDate.getTime());
      let at = Math.max(startedAt.getTime(), fromDate.getTime());
      while (at < end) {
        const day = ymd(at);
        // At least a minute further: where clocks change at midnight, a day can seem to end before it begins.
        const next = ymd(end - 1) === day ? end : Math.min(end, Math.max(at + MINUTE, Date.parse(zonedDayRange(tz, new Date(at)).to)));
        trackedOn.set(day, (trackedOn.get(day) ?? 0) + next - at);
        at = next;
      }
    }

    const trend: { date: string; completedTasks: number; focusMinutes: number }[] = [];
    const lastDay = ymd(toDate.getTime() - 1);
    for (let date = ymd(fromDate); date <= lastDay; date = new Date(Date.parse(date) + DAY).toISOString().slice(0, 10)) {
      trend.push({ date, completedTasks: tasksOn.get(date) ?? 0, focusMinutes: Math.round((trackedOn.get(date) ?? 0) / MINUTE) });
    }
    const tasksCompleted = sum(trend.map((day) => day.completedTasks));
    const focusMinutes = sum(trend.map((day) => day.focusMinutes));

    // Events of a day or longer (holidays, trips) say nothing about how the hours went.
    const booked = events
      .map((e) => ({ category: e.category, status: e.status, start: new Date(e.startAt as string).getTime(), end: new Date(e.endAt as string).getTime() }))
      .filter((e) => e.status !== 'CANCELLED' && e.end - e.start < DAY)
      .map((e) => ({ ...e, minutes: Math.round((Math.min(e.end, toDate.getTime()) - Math.max(e.start, fromDate.getTime())) / MINUTE) }));

    const projectProgress = projects.map((p) => {
      const total = p.tasks.length;
      const done = p.tasks.filter((t) => t.status === 'COMPLETED').length;
      return { projectId: p.id, name: p.name, progressPercent: total > 0 ? Math.round((done / total) * 100) : 0 };
    });

    // Habit figures for today, from real HabitLog rows. Those are kept at 00:00 UTC of their calendar day, whatever the timezone.
    const today = ymd(now);
    const habits = (await this.prisma.habit.findMany({ where: { userId, archivedAt: null } })).map((h) => ({
      ...h,
      scheduleDays: decodeNumberArray(h.scheduleDays),
    }));
    const logs = await this.prisma.habitLog.findMany({
      where: { userId, status: 'COMPLETED', date: new Date(`${today}T00:00:00.000Z`) },
      select: { habitId: true },
    });
    const isDone = ({ id }: { id: string }) => logs.some((log) => log.habitId === id);
    const planned = habits.filter((h) => habitScheduledOn(h, today));

    return {
      range: { from: fromDate.toISOString(), to: toDate.toISOString() },
      tasksCompleted,
      tasksOverdue,
      completionRate: totalTasks > 0 ? tasksCompleted / totalTasks : 0,
      scheduledMinutes: sum(booked.map((e) => e.minutes)),
      actualMinutes: focusMinutes,
      meetingMinutes: sum(booked.filter((e) => e.category === 'MEETING').map((e) => e.minutes)),
      focusMinutes,
      projectProgress,
      trend,
      habitsActive: habits.length,
      habitsCompletedToday: habits.filter(isDone).length,
      habitCompletionRate: planned.length > 0 ? planned.filter(isDone).length / planned.length : null,
    };
  }
}
