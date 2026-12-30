import { afterEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service';
import { HabitRemindersService } from './habit-reminders.service';

type Row = Record<string, unknown> & { id: string };
type Log = { habitId: string; date: Date; status: string };

/** A daily habit at 08:00 in Tashkent (UTC+5), last changed long before the days used here. */
function habit(over: Record<string, unknown> = {}): Row {
  const day = new Date('2026-12-01T00:00:00.000Z');
  return {
    id: 'h-1', userId: 'u-1', name: 'Read', icon: 'star', color: '#8b5cf6', scheduleDays: [], reminderTime: '08:00', position: 0,
    startDate: day, archivedAt: null, createdAt: day, updatedAt: day, user: { timezone: 'Asia/Tashkent' }, ...over,
  };
}

/** The tables the service works with, kept in memory. A second note with the same id is refused, as the database does. */
function makeDb(habits: Row[], logs: Log[] = []) {
  const notes: Row[] = [];
  const prisma = {
    isSqlite: false,
    habit: {
      findMany: vi.fn(async ({ where }: { where: { archivedAt: null; reminderTime: { not: null } } }) =>
        habits.filter((h) => h.archivedAt === where.archivedAt && h.reminderTime !== where.reminderTime.not)),
    },
    habitLog: {
      findMany: vi.fn(async ({ where }: { where: { habitId: { in: string[] }; date: { in: Date[] } } }) =>
        logs.filter((log) => where.habitId.in.includes(log.habitId) && where.date.in.some((date) => date.getTime() === log.date.getTime()))),
    },
    notification: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => notes.filter((note) => where.id.in.includes(note.id))),
      create: vi.fn(async ({ data }: { data: Row }) => {
        if (notes.some((note) => note.id === data.id)) throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        notes.push(data);
        return data;
      }),
    },
  };
  const server = () => new HabitRemindersService(prisma as never, new NotificationsService(prisma as never, {} as never));
  return { notes, logs, prisma, server };
}

/** The moment a clock in Tashkent shows this. */
const tashkent = (local: string) => new Date(`${local}:00+05:00`);

/** Looks every half hour from one moment to another, as a server that is always on; says when each note came. */
async function watch(db: ReturnType<typeof makeDb>, from: string, to: string) {
  const service = db.server();
  const came: string[] = [];
  for (let at = tashkent(from).getTime(); at <= tashkent(to).getTime(); at += 30 * 60_000) {
    const before = db.notes.length;
    await service.lookOnce(new Date(at));
    if (db.notes.length > before) came.push(new Date(at + 5 * 3_600_000).toISOString().slice(0, 16));
  }
  return came;
}

describe('HabitRemindersService', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('gives one note when the time of the habit has come', async () => {
    const db = makeDb([habit()]);
    await db.server().lookOnce(tashkent('2026-12-28T07:59'));
    expect(db.notes).toEqual([]);

    await db.server().lookOnce(tashkent('2026-12-28T08:00'));
    expect(db.notes).toEqual([expect.objectContaining({
      userId: 'u-1',
      type: 'REMINDER',
      title: 'Habit reminder: Read',
      message: 'Time for your habit "Read"',
      entityType: 'HABIT',
      entityId: 'h-1',
    })]);
  });

  it('gives one note a day to a habit of every day', async () => {
    const db = makeDb([habit()]);
    expect(await watch(db, '2026-12-28T00:00', '2026-12-30T23:30')).toEqual(['2026-12-28T08:00', '2026-12-29T08:00', '2026-12-30T08:00']);
    // It does not try to write a note again that is there.
    expect(db.prisma.notification.create).toHaveBeenCalledTimes(3);
  });

  it('gives a note on the planned days only', async () => {
    // Monday and Wednesday; the watch goes from a Sunday to a Saturday.
    const db = makeDb([habit({ scheduleDays: [1, 3] })]);
    expect(await watch(db, '2026-12-27T00:00', '2027-01-02T23:30')).toEqual(['2026-12-28T08:00', '2026-12-30T08:00']);
  });

  it('reads the planned days of the desktop database, which keeps them as text', async () => {
    const monday = makeDb([habit({ scheduleDays: '[1]' })]);
    expect(await watch(monday, '2026-12-27T00:00', '2026-12-30T23:30')).toEqual(['2026-12-28T08:00']);
    const everyDay = makeDb([habit({ scheduleDays: '[]' })]);
    expect(await watch(everyDay, '2026-12-28T00:00', '2026-12-29T23:30')).toEqual(['2026-12-28T08:00', '2026-12-29T08:00']);
  });

  it('gives none before the first day of the habit', async () => {
    const db = makeDb([habit({ startDate: new Date('2026-12-29T00:00:00.000Z') })]);
    expect(await watch(db, '2026-12-27T00:00', '2026-12-30T12:00')).toEqual(['2026-12-29T08:00', '2026-12-30T08:00']);
  });

  it.each(['COMPLETED', 'SKIPPED'])('gives none on a day that is already marked %s', async (status) => {
    const db = makeDb([habit()], [{ habitId: 'h-1', date: new Date('2026-12-28T00:00:00.000Z'), status }]);
    expect(await watch(db, '2026-12-28T00:00', '2026-12-29T12:00')).toEqual(['2026-12-29T08:00']);
  });

  it('gives none to an archived habit or to one without a reminder time', async () => {
    const db = makeDb([habit({ archivedAt: new Date('2026-12-20T00:00:00.000Z') }), habit({ id: 'h-2', reminderTime: null })]);
    expect(await watch(db, '2026-12-28T00:00', '2026-12-28T23:30')).toEqual([]);
  });

  it('goes by the clock and the calendar of each person', async () => {
    // At this moment it is Monday 08:30 in Tashkent and still Sunday 22:30 in New York.
    const db = makeDb([
      habit({ scheduleDays: [1] }),
      habit({ id: 'h-2', userId: 'u-2', scheduleDays: [1], user: { timezone: 'America/New_York' } }),
      habit({ id: 'h-3', userId: 'u-3', scheduleDays: [0], reminderTime: '22:00', user: { timezone: 'America/New_York' } }),
    ]);
    await db.server().lookOnce(new Date('2026-12-28T03:30:00.000Z'));
    expect(db.notes.map((note) => note.entityId)).toEqual(['h-1', 'h-3']);
  });

  it('gives the note late when the program was closed at that time', async () => {
    expect(await watch(makeDb([habit()]), '2026-12-28T15:00', '2026-12-28T18:00')).toEqual(['2026-12-28T15:00']);
  });

  it('does not make up for a day that is over', async () => {
    expect(await watch(makeDb([habit({ scheduleDays: [1] })]), '2026-12-29T07:00', '2026-12-29T23:30')).toEqual([]);
  });

  it('waits for the next day when the time was already over as the habit was saved', async () => {
    const db = makeDb([habit({ updatedAt: tashkent('2026-12-28T10:00') })]);
    expect(await watch(db, '2026-12-28T10:00', '2026-12-29T12:00')).toEqual(['2026-12-29T08:00']);
  });

  it('gives the note now when the time is set to this very minute', async () => {
    const db = makeDb([habit({ reminderTime: '10:00', updatedAt: tashkent('2026-12-28T10:00') })]);
    await db.server().lookOnce(tashkent('2026-12-28T10:00'));
    expect(db.notes).toHaveLength(1);
  });

  it('gives a note at the new time when the time is moved to later the same day', async () => {
    const row = habit();
    const db = makeDb([row]);
    await watch(db, '2026-12-28T08:00', '2026-12-28T09:30');
    Object.assign(row, { reminderTime: '20:00', updatedAt: tashkent('2026-12-28T09:45') });
    expect(await watch(db, '2026-12-28T10:00', '2026-12-28T23:30')).toEqual(['2026-12-28T20:00']);
    expect(db.notes).toHaveLength(2);
  });

  it('writes one note when two servers look at the same moment', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const db = makeDb([habit()]);
    const now = tashkent('2026-12-28T08:00');
    await Promise.all([db.server().lookOnce(now), db.server().lookOnce(now)]);
    expect(db.notes).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('gives the other notes when one habit cannot be read', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const db = makeDb([habit({ user: { timezone: 'Nowhere/Land' } }), habit({ id: 'h-2', name: 'Run' })]);
    await db.server().lookOnce(tashkent('2026-12-28T08:00'));
    expect(db.notes.map((note) => note.entityId)).toEqual(['h-2']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('h-1'));
  });

  it('looks right after the start and then every half minute, also after a failed look, until the server stops', async () => {
    vi.useFakeTimers({ now: tashkent('2026-12-28T07:59') });
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const db = makeDb([habit()]);
    db.prisma.habit.findMany.mockRejectedValueOnce(new Error('database is locked'));
    const service = db.server();

    service.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(db.prisma.habit.findMany).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(db.notes).toHaveLength(1);

    const looks = db.prisma.habit.findMany.mock.calls.length;
    service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(db.prisma.habit.findMany).toHaveBeenCalledTimes(looks);
  });
});
