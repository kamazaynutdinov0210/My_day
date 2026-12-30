import { describe, expect, it } from 'vitest';
import { readRequest } from './read-request';

/** Saturday, 26 December 2026, 20:33 in Tashkent. */
const NOW = new Date('2026-12-26T15:33:20Z');
const read = (message: string, now = NOW, tz = 'Asia/Tashkent') => readRequest(message, now, tz);
/** Start of an event or time of a reminder in Tashkent, "2026-12-27 10:00". */
const when = (message: string, now = NOW) => {
  const input = read(message, now)?.input as { startAt?: string; remindAt?: string };
  return new Date(Date.parse((input.startAt ?? input.remindAt)!) + 5 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
};

describe('readRequest', () => {
  it.each([
    ['Add a task to prepare the weekly report', 'create_task'],
    ['Добавь задачу подготовить отчёт', 'create_task'],
    ["Haftalik hisobotni tayyorlash vazifasini qo'sh", 'create_task'],
    ['Plan a meeting with the designer', 'create_calendar_event'],
    ['Завтра в 14:00 встреча с Иваном', 'create_calendar_event'],
    ['Ertaga soat 10:00 da uchrashuv rejalashtir', 'create_calendar_event'],
    ['Напомни завтра отправить отчёт', 'create_reminder'],
    ['Ertaga hisobotni yuborishimni eslat', 'create_reminder'],
    ['Start a reading habit', 'create_habit'],
    ["Yangi odat: 10 bet o'qish", 'create_habit'],
    // The first word that names a kind decides.
    ['Remind me about the meeting', 'create_reminder'],
    ['Schedule a meeting about open tasks', 'create_calendar_event'],
  ])('%s → %s', (message, type) => {
    expect(read(message)?.type).toBe(type);
  });

  it('proposes nothing when no kind is named', () => {
    expect(read('hello')).toBeNull();
  });

  it.each([
    ['Meeting tomorrow at 10', '2026-12-27 10:00'],
    ['Meeting tomorrow at 10:30', '2026-12-27 10:30'],
    ['Meeting at 9 pm', '2026-12-26 21:00'],
    ['Встреча завтра в 14:00 с Иваном', '2026-12-27 14:00'],
    ['Встреча послезавтра в 9', '2026-12-28 09:00'],
    ['Встреча завтра в 7 вечера', '2026-12-27 19:00'],
    ['Ertaga soat 10 da uchrashuv', '2026-12-27 10:00'],
    ['Meeting the day after tomorrow at 9', '2026-12-28 09:00'],
    ['Напомни мне завтра утром проверить почту', '2026-12-27 09:00'],
    ['Remind me tomorrow evening', '2026-12-27 19:00'],
    ['Remind me tomorrow', '2026-12-27 09:00'],
    // Nine in the morning is over today, so it is tomorrow's.
    ['Remind me at 9', '2026-12-27 09:00'],
    ['Remind me at 23:15', '2026-12-26 23:15'],
    // Without a time, or with one that is over: an hour from now, on a full quarter.
    ['Remind me to call the bank', '2026-12-26 21:45'],
    ['Remind me today at 8', '2026-12-26 21:45'],
    // Not a time of day.
    ['Remind me at 45', '2026-12-26 21:45'],
    ['Напомни в 2027 году', '2026-12-26 21:45'],
  ])('%s → %s', (message, moment) => {
    expect(when(message)).toBe(moment);
  });

  it('counts days by the calendar of the person, not by UTC', () => {
    // 02:00 on the 27th in Tashkent.
    expect(when('Meeting tomorrow at 10', new Date('2026-12-26T21:00:00Z'))).toBe('2026-12-28 10:00');
  });

  it('gives an event one hour', () => {
    expect(read('Meeting tomorrow at 10')?.input).toMatchObject({ startAt: '2026-12-27T05:00:00.000Z', endAt: '2026-12-27T06:00:00.000Z' });
  });

  it('takes what follows the colon as the name', () => {
    expect(read('Add a task: weekly report')?.input).toEqual({ title: 'Weekly report', priority: 'MEDIUM', status: 'TODO' });
    expect(read('Remind me tomorrow at 9: call the bank')?.input).toEqual({ title: 'Call the bank', remindAt: '2026-12-27T04:00:00.000Z' });
    expect(read('Meeting tomorrow at 10:00: project review')?.input).toMatchObject({ title: 'Project review', startAt: '2026-12-27T05:00:00.000Z' });
    // No kind of entry stands before the colon, so it belongs to the name; neither does the colon of a time end anything.
    expect(read('Bank: remind me to call')?.input).toMatchObject({ title: 'Bank: remind me to call' });
    expect(read('Meeting tomorrow at 10:00')?.input).toMatchObject({ title: 'Meeting tomorrow at 10:00' });
  });

  it('gives a task the day that was named, until its end', () => {
    expect(read('Task for tomorrow: weekly report')?.input).toMatchObject({ dueDate: '2026-12-27T18:59:00.000Z' });
  });

  it('starts a habit today, every day, with a reminder when a time was named', () => {
    expect(read('New habit: read 10 pages')?.input).toEqual({ name: 'Read 10 pages', scheduleDays: [], startDate: '2026-12-26' });
    expect(read('New habit at 21:00: read 10 pages')?.input).toMatchObject({ reminderTime: '21:00' });
  });

  it('keeps the name within what can be saved', () => {
    expect((read(`habit: ${'a'.repeat(300)}`)?.input as { name: string }).name).toHaveLength(80);
    expect((read(`remind: ${'a'.repeat(300)}`)?.input as { title: string }).title).toHaveLength(200);
  });
});
