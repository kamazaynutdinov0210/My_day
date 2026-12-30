import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { habitScheduledOn } from '@my-day/types';
import { wallParts } from '../calendar/recurrence';
import { decodeNumberArray } from '../common/sqlite-compat';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

const LOOK_EVERY_MS = 30_000;

interface HabitWithReminder {
  id: string;
  userId: string;
  name: string;
  scheduleDays: unknown;
  reminderTime: string | null;
  startDate: Date;
  updatedAt: Date;
  user: { timezone: string };
}

/** The day (yyyy-mm-dd) and the time (HH:mm) that a clock in `timezone` shows at `instant`. */
function clock(instant: Date, timezone: string): { day: string; time: string } {
  const { year, month, day, hour, minute } = wallParts(instant, timezone);
  const two = (n: number) => String(n).padStart(2, '0');
  return { day: `${year}-${two(month)}-${two(day)}`, time: `${two(hour)}:${two(minute)}` };
}

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Gives a habit its note on every planned day, when its reminder time comes in the time zone of its owner, unless the
 * habit is already marked for that day. Each look reads from the database what is due and what was given: a note is
 * neither lost nor doubled by a restart, a computer that slept or a second server.
 */
@Injectable()
export class HabitRemindersService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(HabitRemindersService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  onApplicationBootstrap() {
    const look = () => {
      this.lookOnce().catch((err: unknown) => this.logger.warn(`Habit reminders could not be checked: ${reason(err)}`));
    };
    look();
    this.timer = setInterval(look, LOOK_EVERY_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async lookOnce(now = new Date()): Promise<void> {
    const habits: HabitWithReminder[] = await this.prisma.habit.findMany({
      where: { archivedAt: null, reminderTime: { not: null } },
      include: { user: { select: { timezone: true } } },
    });

    const due: { id: string; habit: HabitWithReminder; date: Date }[] = [];
    for (const habit of habits) {
      try {
        const day = this.dueDay(habit, now);
        // The id says which note this is, so the database refuses a second one.
        if (day) due.push({ id: `habit-${habit.id}-${day}-${habit.reminderTime!.replace(':', '')}`, habit, date: new Date(`${day}T00:00:00.000Z`) });
      } catch (err) {
        this.logger.warn(`The reminder of habit ${habit.id} could not be worked out: ${reason(err)}`);
      }
    }
    if (due.length === 0) return;

    const [marked, given] = await Promise.all([
      this.prisma.habitLog.findMany({
        where: { habitId: { in: due.map(({ habit }) => habit.id) }, date: { in: due.map(({ date }) => date) } },
        select: { habitId: true, date: true },
      }),
      this.prisma.notification.findMany({ where: { id: { in: due.map(({ id }) => id) } }, select: { id: true } }),
    ]);
    const markedDays = new Set(marked.map((log) => `${log.habitId} ${log.date.getTime()}`));
    const givenIds = new Set(given.map((note) => note.id));

    for (const { id, habit, date } of due) {
      if (givenIds.has(id) || markedDays.has(`${habit.id} ${date.getTime()}`)) continue;
      try {
        await this.notifications.create({
          id,
          userId: habit.userId,
          type: 'REMINDER',
          title: `Habit reminder: ${habit.name}`,
          message: `Time for your habit "${habit.name}"`,
          entityType: 'HABIT',
          entityId: habit.id,
        });
      } catch (err) {
        // P2002: another server has just written this note.
        if ((err as { code?: string }).code !== 'P2002') this.logger.warn(`The reminder of habit ${habit.id} could not be written: ${reason(err)}`);
      }
    }
  }

  /** Today, for the owner of the habit, when its reminder is due by now; otherwise null. */
  private dueDay(habit: HabitWithReminder, now: Date): string | null {
    const { timezone } = habit.user;
    const today = clock(now, timezone);
    const time = habit.reminderTime!;
    if (today.time < time) return null;
    if (!habitScheduledOn({ scheduleDays: decodeNumberArray(habit.scheduleDays), startDate: habit.startDate }, today.day)) return null;
    // A time that was already over when the habit was saved starts with the next planned day.
    const saved = clock(habit.updatedAt, timezone);
    return saved.day === today.day && saved.time > time ? null : today.day;
  }
}
