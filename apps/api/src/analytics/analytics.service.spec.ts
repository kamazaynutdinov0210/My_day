import { BadRequestException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsService } from './analytics.service';

/** Tasks as the database would count them for the conditions that the service uses. */
interface TaskRow { status: string; dueDate?: Date; completedAt?: Date }
type Condition = string | { not?: string; notIn?: string[] };
const fits = (status: string, wanted?: Condition) =>
  wanted === undefined || (typeof wanted === 'string' ? status === wanted : status !== wanted.not && !wanted.notIn?.includes(status));

function makeService({ now, timezone = 'Asia/Tashkent', tasks = [], entries = [], events = [], habits = [], logs = [] }: {
  now: string;
  timezone?: string;
  tasks?: TaskRow[];
  entries?: { startedAt: Date; endedAt: Date | null; durationMinutes?: number | null }[];
  events?: { startAt: Date; endAt: Date; status?: string; category?: string }[];
  habits?: { id: string; scheduleDays: number[]; startDate: Date }[];
  logs?: { habitId: string; date: Date }[];
}) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
  const task = ({ where }: { where: { status?: Condition; dueDate?: { lt: Date }; completedAt?: { gte: Date; lt?: Date; lte?: Date } } }) =>
    tasks.filter((t) =>
      fits(t.status, where.status) &&
      (!where.dueDate || (t.dueDate !== undefined && t.dueDate < where.dueDate.lt)) &&
      (!where.completedAt || (t.completedAt !== undefined && t.completedAt >= where.completedAt.gte && (where.completedAt.lt ? t.completedAt < where.completedAt.lt : t.completedAt <= where.completedAt.lte!))));
  const onDate = ({ where: { date } }: { where: { date: Date | { gte: Date; lt: Date } } }) =>
    logs.filter((log) => (date instanceof Date ? log.date.getTime() === date.getTime() : log.date >= date.gte && log.date < date.lt));
  const prisma = {
    user: { findUnique: vi.fn().mockResolvedValue({ timezone }) },
    task: { count: vi.fn(async (q) => task(q).length), findMany: vi.fn(async (q) => task(q)) },
    project: { findMany: vi.fn().mockResolvedValue([]) },
    timeEntry: { findMany: vi.fn().mockResolvedValue(entries) },
    calendarEvent: { findMany: vi.fn().mockResolvedValue(events) },
    habit: { findMany: vi.fn().mockResolvedValue(habits) },
    habitLog: { count: vi.fn(async (q) => onDate(q).length), findMany: vi.fn(async (q) => onDate(q)) },
  };
  const calendar = { list: vi.fn().mockResolvedValue(events.map((e) => ({ status: 'CONFIRMED', category: 'PERSONAL', ...e }))) };
  return { service: new AnalyticsService(prisma as never, calendar as never), prisma, calendar };
}

const at = (iso: string) => new Date(iso);
/** Monday, 21 to Sunday, 27 December 2026 in Tashkent (UTC+5). */
const WEEK = { from: '2026-12-20T19:00:00.000Z', to: '2026-12-27T19:00:00.000Z' };

afterEach(() => vi.useRealTimers());

describe('AnalyticsService', () => {
  it('counts tasks and focus time for each day of the range, and the totals are the sums of the days', async () => {
    const { service } = makeService({
      now: '2026-12-26T07:00:00Z',
      tasks: [
        { status: 'COMPLETED', completedAt: at('2026-12-20T18:59:00Z') }, // Sunday, 23:59: the week before
        { status: 'COMPLETED', completedAt: at('2026-12-20T19:00:00Z') }, // Monday, 00:00
        { status: 'COMPLETED', completedAt: at('2026-12-24T03:00:00Z') },
        { status: 'COMPLETED', completedAt: at('2026-12-24T04:00:00Z') },
        { status: 'TODO' },
      ],
      entries: [{ startedAt: at('2026-12-23T06:00:00Z'), endedAt: at('2026-12-23T06:50:00Z'), durationMinutes: 50 }],
    });
    const overview = await service.overview('u-1', WEEK.from, WEEK.to);
    expect(overview.trend).toEqual([
      { date: '2026-12-21', completedTasks: 1, focusMinutes: 0 },
      { date: '2026-12-22', completedTasks: 0, focusMinutes: 0 },
      { date: '2026-12-23', completedTasks: 0, focusMinutes: 50 },
      { date: '2026-12-24', completedTasks: 2, focusMinutes: 0 },
      { date: '2026-12-25', completedTasks: 0, focusMinutes: 0 },
      { date: '2026-12-26', completedTasks: 0, focusMinutes: 0 },
      { date: '2026-12-27', completedTasks: 0, focusMinutes: 0 },
    ]);
    expect(overview).toMatchObject({ tasksCompleted: 3, focusMinutes: 50, actualMinutes: 50, completionRate: 3 / 5 });
  });

  it('splits a session at midnight and counts a running one up to now', async () => {
    const { service } = makeService({
      now: '2026-12-26T07:10:00Z',
      entries: [
        { startedAt: at('2026-12-24T18:30:00Z'), endedAt: at('2026-12-24T20:00:00Z'), durationMinutes: 90 }, // 23:30 to 01:00
        { startedAt: at('2026-12-26T07:00:00Z'), endedAt: null, durationMinutes: null },
        { startedAt: at('2026-12-20T18:00:00Z'), endedAt: at('2026-12-20T19:20:00Z'), durationMinutes: 80 }, // begins the week before
      ],
    });
    const { trend, focusMinutes } = await service.overview('u-1', WEEK.from, WEEK.to);
    expect(trend.map((day) => day.focusMinutes)).toEqual([20, 0, 0, 30, 60, 10, 0]);
    expect(focusMinutes).toBe(120);
  });

  it('without a range covers the last seven days, named by the calendar of the user', async () => {
    // In Tashkent it is already 02:00 on the 27th.
    const { service } = makeService({ now: '2026-12-26T21:00:00Z', tasks: [{ status: 'COMPLETED', completedAt: at('2026-12-26T20:00:00Z') }] });
    const { trend } = await service.overview('u-1');
    expect(trend.map((day) => day.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
    expect(trend[6]).toMatchObject({ completedTasks: 1 });
  });

  it.each([
    // Clocks go forward at midnight in Havana, so that day has no 00:00.
    ['America/Havana', '2026-03-07T05:00:00Z', '2026-03-10T04:00:00Z', ['2026-03-07', '2026-03-08', '2026-03-09']],
    ['Pacific/Kiritimati', '2026-12-25T10:00:00Z', '2026-12-27T10:00:00Z', ['2026-12-26', '2026-12-27']],
  ])('names every day once in %s', async (timezone, from, to, dates) => {
    const { service } = makeService({ now: '2026-12-26T12:00:00Z', timezone, entries: [{ startedAt: at(from), endedAt: at(to) }] });
    const { trend, focusMinutes } = await service.overview('u-1', from, to);
    expect(trend.map((day) => day.date)).toEqual(dates);
    expect(focusMinutes).toBe((Date.parse(to) - Date.parse(from)) / 60_000);
  });

  it.each([
    ['America/New_York', '2026-12-26T17:00:00Z'], // Saturday noon
    ['Asia/Tashkent', '2026-12-25T21:00:00Z'], // Saturday, 02:00
  ])('knows which habits were planned and done today in %s', async (timezone, now) => {
    const startDate = at('2026-12-01T00:00:00Z');
    const { service } = makeService({
      now,
      timezone,
      habits: [
        { id: 'daily', scheduleDays: [], startDate },
        { id: 'saturday', scheduleDays: [6], startDate },
        { id: 'friday', scheduleDays: [5], startDate },
        { id: 'weekdays', scheduleDays: [1, 2, 3, 4, 5], startDate },
      ],
      // Logs are kept at 00:00 UTC of their calendar day.
      logs: [
        { habitId: 'daily', date: at('2026-12-26T00:00:00Z') },
        { habitId: 'friday', date: at('2026-12-25T00:00:00Z') },
        { habitId: 'saturday', date: at('2026-12-27T00:00:00Z') },
        { habitId: 'daily', date: at('2026-12-27T00:00:00Z') },
        { habitId: 'archived', date: at('2026-12-26T00:00:00Z') },
      ],
    });
    expect(await service.overview('u-1')).toMatchObject({ habitsActive: 4, habitsCompletedToday: 1, habitCompletionRate: 1 / 2 });
  });

  it('does not count a cancelled task as overdue', async () => {
    const dueDate = at('2026-12-20T00:00:00Z');
    const { service } = makeService({
      now: '2026-12-26T07:00:00Z',
      tasks: [{ status: 'TODO', dueDate }, { status: 'WAITING', dueDate }, { status: 'CANCELLED', dueDate }, { status: 'COMPLETED', dueDate }],
    });
    expect((await service.overview('u-1')).tasksOverdue).toBe(2);
  });

  it('adds up the events of the calendar, repeats included, and tells meetings apart', async () => {
    const { service, calendar } = makeService({
      now: '2026-12-26T07:00:00Z',
      events: [
        { startAt: at('2026-12-21T05:00:00Z'), endAt: at('2026-12-21T06:00:00Z'), category: 'MEETING' },
        { startAt: at('2026-12-22T05:00:00Z'), endAt: at('2026-12-22T05:30:00Z') },
        { startAt: at('2026-12-22T07:00:00Z'), endAt: at('2026-12-22T08:00:00Z'), status: 'CANCELLED' },
        { startAt: at('2026-12-20T18:30:00Z'), endAt: at('2026-12-20T19:15:00Z') }, // 15 minutes of it are in this week
        { startAt: at('2026-12-23T19:00:00Z'), endAt: at('2026-12-25T19:00:00Z') }, // two whole days
      ],
    });
    const overview = await service.overview('u-1', WEEK.from, WEEK.to);
    expect(calendar.list).toHaveBeenCalledWith('u-1', WEEK);
    expect(overview).toMatchObject({ scheduledMinutes: 105, meetingMinutes: 60 });
  });

  it.each([
    ['not a date', '2026-12-27T00:00:00Z'],
    ['2026-12-27T00:00:00Z', '2026-12-20T00:00:00Z'],
    ['1990-01-01T00:00:00Z', '2026-12-27T00:00:00Z'],
  ])('refuses the range from %s to %s', async (from, to) => {
    const { service } = makeService({ now: '2026-12-26T07:00:00Z' });
    await expect(service.overview('u-1', from, to)).rejects.toThrow(BadRequestException);
  });
});
