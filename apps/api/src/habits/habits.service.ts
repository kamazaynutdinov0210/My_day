import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ActivityService } from '../activity/activity.service';
import { OwnershipService } from '../common/ownership.service';
import { PrismaService } from '../prisma/prisma.service';
import { decodeNumberArray, encodeNumberArray } from '../common/sqlite-compat';
import { NotificationsService } from '../notifications/notifications.service';
import { zonedLocalToUtc, zonedYmd } from '@my-day/types';
import {
  computeCompletionRate,
  computeStreaks,
  daysInMonth,
  habitScheduledOn,
  monthKeyOf,
  monthKeyToParts,
  type HabitDayRecord,
  type HabitLogStatus,
  type HabitMonthStats,
} from '@my-day/types';
import type { CreateHabitDto } from './dto/create-habit.dto';
import type { UpdateHabitDto } from './dto/update-habit.dto';
import type { ReorderHabitsDto } from './dto/reorder-habits.dto';
import type { SetHabitLogDto } from './dto/set-habit-log.dto';
import type { HabitCellStatus, HabitMatrixResponse, HabitStatsResponse } from '@my-day/types';

const MAX_HABITS_PER_USER = 50;
const DEFAULT_TIMEZONE = 'Asia/Tashkent';

@Injectable()
export class HabitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly notifications: NotificationsService,
    private readonly ownership: OwnershipService,
  ) {}

  async list(userId: string, includeArchived: boolean) {
    const habits = await this.prisma.habit.findMany({
      where: { userId, ...(includeArchived ? {} : { archivedAt: null }) },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    return habits.map((h) => this.withDecodedDays(h));
  }

  async create(userId: string, dto: CreateHabitDto) {
    const activeCount = await this.prisma.habit.count({ where: { userId, archivedAt: null } });
    if (activeCount >= MAX_HABITS_PER_USER) {
      throw new BadRequestException('Max habits per user reached');
    }

    const last = await this.prisma.habit.findFirst({
      where: { userId },
      orderBy: [{ position: 'desc' }],
      select: { position: true },
    });

    const habit = await this.prisma.habit.create({
      data: {
        userId,
        name: dto.name.trim(),
        icon: dto.icon ?? 'star',
        color: dto.color ?? '#8b5cf6',
        scheduleDays: encodeNumberArray(dto.scheduleDays ?? [], this.prisma.isSqlite) as never,
        reminderTime: dto.reminderTime ?? null,
        position: (last?.position ?? -1) + 1,
        startDate: dto.startDate ? new Date(dto.startDate) : new Date(),
      },
    });

    await this.activity.create({ userId, action: 'HABIT_CREATED', entityType: 'HABIT', entityId: habit.id });
    const decoded = this.withDecodedDays(habit);
    await this.scheduleReminderNotification(userId, decoded, dto.reminderTime);
    return decoded;
  }

  async update(userId: string, id: string, dto: UpdateHabitDto) {
    const habit = await this.prisma.habit.findFirst({ where: { id, userId } });
    if (!habit) throw new NotFoundException('Habit not found');

    const updated = await this.prisma.habit.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.icon !== undefined ? { icon: dto.icon } : {}),
        ...(dto.color !== undefined ? { color: dto.color } : {}),
        ...(dto.scheduleDays !== undefined ? { scheduleDays: encodeNumberArray(dto.scheduleDays ?? [], this.prisma.isSqlite) as never } : {}),
        ...(dto.reminderTime !== undefined ? { reminderTime: dto.reminderTime } : {}),
        ...(dto.position !== undefined ? { position: dto.position } : {}),
        ...(dto.archivedAt !== undefined ? { archivedAt: dto.archivedAt ? new Date(dto.archivedAt) : null } : {}),
      },
    });

    await this.activity.create({ userId, action: 'HABIT_UPDATED', entityType: 'HABIT', entityId: id });
    const decoded = this.withDecodedDays(updated);
    await this.scheduleReminderNotification(userId, decoded, dto.reminderTime);
    return decoded;
  }

  async remove(userId: string, id: string) {
    const habit = await this.prisma.habit.findFirst({ where: { id, userId } });
    if (!habit) throw new NotFoundException('Habit not found');
    await this.prisma.habit.delete({ where: { id } });
    await this.activity.create({ userId, action: 'HABIT_DELETED', entityType: 'HABIT', entityId: id });
  }

  async reorder(userId: string, dto: ReorderHabitsDto) {
    const orderedIds = [...new Set(dto.orderedIds)];
    const habits = await this.prisma.habit.findMany({ where: { userId, id: { in: orderedIds } }, select: { id: true } });
    if (habits.length !== orderedIds.length) throw new NotFoundException('Habit not found');

    for (let i = 0; i < orderedIds.length; i += 1) {
      await this.prisma.habit.update({ where: { id: orderedIds[i] }, data: { position: i } });
    }

    return this.list(userId, false);
  }

  async setLog(userId: string, habitId: string, date: string, dto: SetHabitLogDto) {
    const habit = await this.prisma.habit.findFirst({ where: { id: habitId, userId } });
    if (!habit) throw new NotFoundException('Habit not found');

    const tz = (await this.prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }))?.timezone ?? DEFAULT_TIMEZONE;
    const todayYmd = zonedYmd(new Date().toISOString(), tz);
    // Calendar dates are opaque YYYY-MM-DD keys in the user's timezone:
    // never shift them through UTC (that moves east-of-Greenwich days back
    // one day) and never derive them via String(Date) (not ISO).
    const startIso = habit.startDate instanceof Date ? habit.startDate.toISOString() : String(habit.startDate);
    const startYmd = zonedYmd(startIso, tz);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('date must be YYYY-MM-DD');
    if (date < startYmd) throw new BadRequestException('Cannot log before habit start date');
    if (dto.status === 'COMPLETED' && date > todayYmd) throw new BadRequestException('Cannot mark a future day completed');

    const storedDate = new Date(`${date}T00:00:00.000Z`);
    const completedAt = dto.status === 'COMPLETED' ? zonedLocalToUtc(`${date}T00:00`, tz) : null;

    const log = await this.prisma.habitLog.upsert({
      where: { habitId_date: { habitId, date: storedDate } },
      create: {
        habitId,
        userId,
        date: storedDate,
        status: dto.status as never,
        note: dto.note ?? null,
        completedAt,
      },
      update: {
        status: dto.status as never,
        note: dto.note ?? null,
        completedAt,
      },
    });

    return log;
  }

  async clearLog(userId: string, habitId: string, date: string) {
    const habit = await this.prisma.habit.findFirst({ where: { id: habitId, userId }, select: { id: true } });
    if (!habit) throw new NotFoundException('Habit not found');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('date must be YYYY-MM-DD');
    const deleted = await this.prisma.habitLog.deleteMany({ where: { habitId, date: new Date(`${date}T00:00:00.000Z`) } });
    return { deleted: deleted.count > 0 };
  }

  async matrix(userId: string, month: string): Promise<HabitMatrixResponse> {
    const { year, month: monthNumber } = monthKeyToParts(month);
    const dim = daysInMonth(year, monthNumber);
    const monthStart = new Date(Date.UTC(year, monthNumber - 1, 1));
    const monthEnd = new Date(Date.UTC(year, monthNumber, 1));
    const tz = (await this.prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }))?.timezone ?? DEFAULT_TIMEZONE;
    const todayYmd = zonedYmd(new Date().toISOString(), tz);

    const habits = (await this.prisma.habit.findMany({
      where: { userId, archivedAt: null },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    })).map((h) => this.withDecodedDays(h));

    const logs = await this.prisma.habitLog.findMany({
      where: { userId, date: { gte: monthStart, lt: monthEnd } },
      orderBy: { date: 'asc' },
    });

    const logsByHabit = new Map<string, Map<string, { status: HabitLogStatus }>>();
    for (const log of logs) {
      const map = logsByHabit.get(log.habitId) ?? new Map<string, { status: HabitLogStatus }>();
      map.set(new Date(log.date).toISOString().slice(0, 10), { status: log.status as HabitLogStatus });
      logsByHabit.set(log.habitId, map);
    }

    const prefix = monthKeyOf(year, monthNumber);
    const habitDays = new Map<string, HabitDayRecord[]>();
    const days: { date: string; scheduled: number; completed: number; completionRate: number | null }[] = [];
    const cells: { habitId: string; date: string; status: HabitCellStatus; completed: boolean }[] = [];
    const perHabit: Record<string, HabitMonthStats> = {};

    for (const habit of habits) {
      const records: HabitDayRecord[] = [];
      for (let d = 1; d <= dim; d += 1) {
        const date = `${prefix}-${String(d).padStart(2, '0')}`;
        const scheduled = habitScheduledOn(habit, date);
        const log = logsByHabit.get(habit.id)?.get(date);
        const completed = log?.status === 'COMPLETED';
        const skipped = log?.status === 'SKIPPED';
        const record: HabitDayRecord = { date, scheduled, completed, skipped };
        records.push(record);
        cells.push({ habitId: habit.id, date, status: this.deriveCellStatus(scheduled, date, completed, todayYmd), completed });
      }
      habitDays.set(habit.id, records);

      const stats = this.computeHabitStats(habit, records);
      perHabit[habit.id] = stats;
    }

    const daysByDate = new Map<string, { scheduled: number; completed: number }>();
    for (const habit of habits) {
      for (const day of habitDays.get(habit.id) ?? []) {
        const agg = daysByDate.get(day.date) ?? { scheduled: 0, completed: 0 };
        if (day.scheduled) {
          agg.scheduled += 1;
          if (day.completed) agg.completed += 1;
        }
        daysByDate.set(day.date, agg);
      }
    }
    for (let d = 1; d <= dim; d += 1) {
      const date = `${prefix}-${String(d).padStart(2, '0')}`;
      const agg = daysByDate.get(date) ?? { scheduled: 0, completed: 0 };
      days.push({ date, scheduled: agg.scheduled, completed: agg.completed, completionRate: computeCompletionRate(agg.completed, agg.scheduled) });
    }

    return { month, habits: habits.map((h) => this.toWireHabit(h)), days, cells, perHabit };
  }

  async stats(userId: string, month: string): Promise<HabitStatsResponse> {
    const { year, month: monthNumber } = monthKeyToParts(month);
    const dim = daysInMonth(year, monthNumber);
    const monthStart = new Date(Date.UTC(year, monthNumber - 1, 1));
    const monthEnd = new Date(Date.UTC(year, monthNumber, 1));

    const habits = (await this.prisma.habit.findMany({ where: { userId, archivedAt: null }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] })).map((h) => this.withDecodedDays(h));
    const logs = await this.prisma.habitLog.findMany({ where: { userId, date: { gte: monthStart, lt: monthEnd } }, orderBy: { date: 'asc' } });
    const logsByHabit = new Map<string, Map<string, { status: HabitLogStatus }>>();
    for (const log of logs) {
      const map = logsByHabit.get(log.habitId) ?? new Map<string, { status: HabitLogStatus }>();
      map.set(new Date(log.date).toISOString().slice(0, 10), { status: log.status as HabitLogStatus });
      logsByHabit.set(log.habitId, map);
    }

    const prefix = monthKeyOf(year, monthNumber);
    const daily: { date: string; scheduled: number; completed: number; completionRate: number | null }[] = [];
    const perHabit: Record<string, HabitMonthStats> = {};
    const streaks: Record<string, { current: number; longest: number }> = {};
    const weeklyMap = new Map<string, { from: string; to: string; scheduled: number; completed: number }>();
    let totalScheduled = 0;
    let totalCompleted = 0;

    for (const habit of habits) {
      const records: HabitDayRecord[] = [];
      for (let d = 1; d <= dim; d += 1) {
        const date = `${prefix}-${String(d).padStart(2, '0')}`;
        const scheduled = habitScheduledOn(habit, date);
        const log = logsByHabit.get(habit.id)?.get(date);
        const completed = log?.status === 'COMPLETED';
        const skipped = log?.status === 'SKIPPED';
        records.push({ date, scheduled, completed, skipped });
      }
      const stats = this.computeHabitStats(habit, records);
      perHabit[habit.id] = stats;
      streaks[habit.id] = { current: stats.currentStreak, longest: stats.longestStreak };
      totalScheduled += stats.scheduled;
      totalCompleted += stats.completed;
    }

    for (let d = 1; d <= dim; d += 1) {
      const date = `${prefix}-${String(d).padStart(2, '0')}`;
      const scheduled = habits.filter((h) => habitScheduledOn(h, date)).length;
      const completed = habits.filter((h) => {
        const log = logsByHabit.get(h.id)?.get(date);
        const sched = habitScheduledOn(h, date);
        return sched && log?.status === 'COMPLETED';
      }).length;
      daily.push({ date, scheduled, completed, completionRate: computeCompletionRate(completed, scheduled) });
      const weekStart = this.weekStartOf(date);
      const bucket = weeklyMap.get(weekStart) ?? { from: weekStart, to: this.weekEndOf(weekStart), scheduled: 0, completed: 0 };
      bucket.scheduled += scheduled;
      bucket.completed += completed;
      weeklyMap.set(weekStart, bucket);
    }

    const weekly = [...weeklyMap.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([, bucket]) => ({ ...bucket, completionRate: computeCompletionRate(bucket.completed, bucket.scheduled) }));

    const ranked = habits
      .map((habit) => ({ habit, stats: perHabit[habit.id] }))
      .filter((entry) => entry.stats.completionRate !== null)
      .sort((a, b) => (b.stats.completionRate ?? 0) - (a.stats.completionRate ?? 0));

    return {
      month,
      overallCompletionRate: computeCompletionRate(totalCompleted, totalScheduled),
      weekly,
      daily,
      topHabits: ranked.slice(0, 5).map((entry) => ({ habit: this.toWireHabit(entry.habit), stats: entry.stats })),
      needsAttention: [...ranked].reverse().slice(0, 5).map((entry) => ({ habit: this.toWireHabit(entry.habit), stats: entry.stats })),
      streaks,
    };
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  /** Normalize a Habit row's scheduleDays to number[] (SQLite stores JSON text). */
  private withDecodedDays<T extends { scheduleDays: unknown }>(h: T): Omit<T, 'scheduleDays'> & { scheduleDays: number[] } {
    return { ...h, scheduleDays: decodeNumberArray(h.scheduleDays) };
  }

  private async scheduleReminderNotification(
    userId: string,
    habit: { id: string; name: string; reminderTime: string | null; scheduleDays: number[] },
    reminderTime: string | null | undefined,
  ) {
    if (!reminderTime) return;
    const day = new Date().getUTCDay();
    if (habit.scheduleDays.length > 0 && !habit.scheduleDays.includes(day)) {
      // Not scheduled today; still notify if it's a scheduled day — compute next occurrence.
      const next = this.nextScheduledDay(habit.scheduleDays, new Date());
      if (!next) return;
      const target = new Date(next);
      const [hh, mm] = reminderTime.split(':').map(Number);
      target.setUTCHours(hh ?? 0, mm ?? 0, 0, 0);
      if (target.getTime() <= Date.now()) return;
      await this.notifications.create({
        userId,
        type: 'REMINDER',
        title: `Habit reminder: ${habit.name}`,
        message: `Time for your habit "${habit.name}"`,
        entityType: 'HABIT',
        entityId: habit.id,
      });
      return;
    }
    await this.notifications.create({
      userId,
      type: 'REMINDER',
      title: `Habit reminder: ${habit.name}`,
      message: `Time for your habit "${habit.name}"`,
      entityType: 'HABIT',
      entityId: habit.id,
    });
  }

  private nextScheduledDay(scheduleDays: number[], from: Date): Date | null {
    if (scheduleDays.length === 0) return null;
    for (let offset = 0; offset < 8; offset += 1) {
      const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + offset));
      if (scheduleDays.includes(d.getUTCDay())) return d;
    }
    return null;
  }

  private toWireHabit(h: {
    id: string;
    userId: string;
    name: string;
    icon: string;
    color: string;
    scheduleDays: number[];
    reminderTime: string | null;
    position: number;
    startDate: Date;
    archivedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: h.id,
      userId: h.userId,
      name: h.name,
      icon: h.icon,
      color: h.color,
      scheduleDays: h.scheduleDays,
      reminderTime: h.reminderTime,
      position: h.position,
      startDate: h.startDate.toISOString(),
      archivedAt: h.archivedAt ? h.archivedAt.toISOString() : null,
      createdAt: h.createdAt.toISOString(),
      updatedAt: h.updatedAt.toISOString(),
    };
  }

  private deriveCellStatus(scheduled: boolean, date: string, completed: boolean, todayYmd: string): HabitCellStatus {
    if (!scheduled) return 'NOT_SCHEDULED';
    if (date > todayYmd) return 'UPCOMING';
    if (completed) return 'COMPLETED';
    if (date === todayYmd) return 'DUE_TODAY';
    return 'MISSED';
  }

  private computeHabitStats(habit: { scheduleDays: number[]; startDate: Date | string }, days: HabitDayRecord[]): HabitMonthStats {
    const scheduledDays = days.filter((d) => d.scheduled);
    const completedDays = days.filter((d) => d.completed);
    const { current, longest } = computeStreaks(days);
    return {
      scheduled: scheduledDays.length,
      completed: completedDays.length,
      completionRate: computeCompletionRate(completedDays.length, scheduledDays.length),
      currentStreak: current,
      longestStreak: longest,
    };
  }

  private weekStartOf(date: string): string {
    const [y, m, d] = date.split('-').map(Number);
    const utc = new Date(Date.UTC(y, m - 1, d));
    const day = utc.getUTCDay();
    utc.setUTCDate(utc.getUTCDate() + (day === 0 ? -6 : 1 - day));
    return utc.toISOString().slice(0, 10);
  }

  private weekEndOf(weekStart: string): string {
    const [y, m, d] = weekStart.split('-').map(Number);
    const utc = new Date(Date.UTC(y, m - 1, d + 8));
    return new Date(utc.getTime() - 86_400_000).toISOString().slice(0, 10);
  }
}
