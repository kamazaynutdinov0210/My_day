import type { AIProposedAction } from '@my-day/types';
import { wallParts, wallToUtc } from '../calendar/recurrence';

const HOUR = 3_600_000;
const QUARTER = 900_000;

type Kind = AIProposedAction['type'];

/** Words that name each kind of entry in the languages of the app. */
const KINDS: [Kind, RegExp][] = [
  ['create_task', /task|задач|vazifa/],
  ['create_calendar_event', /meeting|event|встреч|событи|uchrashuv|tadbir/],
  ['create_reminder', /remind|напомн|напомин|eslat/],
  ['create_habit', /habit|привычк|odat/],
];

/** Days from today. */
const DAYS: [RegExp, number][] = [
  [/day after tomorrow|послезавтра|indinga/, 2],
  [/tomorrow|завтра|ertaga/, 1],
  [/today|tonight|сегодня|bugun/, 0],
];

/** The hour that a part of the day stands for. */
const PARTS: [RegExp, number][] = [
  [/morning|утром|ertalab/, 9],
  [/afternoon|днём|днем|tushdan keyin/, 14],
  [/evening|tonight|вечером|kechqurun/, 19],
];

/** "at 10", "at 9:30 pm", "в 7 вечера", "soat 10", "10:30" */
const CLOCK = /(?<![\p{L}\d])(?:(?:at|в|soat)\s+(\d{1,2})(?:[:.](\d{2}))?|(\d{1,2}):(\d{2}))(?!\d)(?:\s*(am|pm|утра|вечера|дня))?/u;

const lookUp = (table: [RegExp, number][], text: string) => table.find(([words]) => words.test(text))?.[1];

/** The first word in the text that names a kind decides. */
function kindOf(text: string): Kind | null {
  const found = KINDS.map(([kind, words]) => ({ kind, at: text.toLowerCase().search(words) })).filter(({ at }) => at >= 0);
  return found.sort((a, b) => a.at - b.at)[0]?.kind ?? null;
}

/** "Add a task: weekly report" is about "Weekly report". The colon of a time ends nothing, nor does one before the request. */
function nameOf(message: string, max: number): string {
  const colon = message.search(/:(?!\d)\s*\S/);
  const name = colon >= 0 && kindOf(message.slice(0, colon)) ? message.slice(colon + 1).trim() : message;
  return (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, max);
}

/** The time of day that is written in digits. */
function clockOf(text: string): { hour: number; minute: number } | null {
  const found = CLOCK.exec(text);
  if (!found) return null;
  const hour = Number(found[1] ?? found[3]);
  const minute = Number(found[2] ?? found[4] ?? 0);
  if (hour > 23 || minute > 59) return null;
  const late = /pm|вечера|дня/.test(found[5] ?? '') || (lookUp(PARTS, text) ?? 0) >= 12;
  if (hour === 12 && /am|утра/.test(found[5] ?? '')) return { hour: 0, minute };
  return { hour: late && hour < 12 ? hour + 12 : hour, minute };
}

/**
 * Turns a message into the entry it asks for, without any AI: it knows the words of the lists above and nothing more.
 * The person sees the result and confirms it before anything is saved.
 */
export function readRequest(message: string, now: Date, tz: string): AIProposedAction | null {
  const kind = kindOf(message);
  if (!kind) return null;

  const text = message.toLowerCase();
  const today = wallParts(now, tz);
  const on = (days: number, hour: number, minute: number) => wallToUtc({ ...today, day: today.day + days, hour, minute, second: 0 }, tz);
  const day = lookUp(DAYS, text);
  const clock = clockOf(text);

  if (kind === 'create_task') {
    return {
      type: kind,
      input: {
        title: nameOf(message, 500),
        priority: 'MEDIUM',
        status: 'TODO',
        // A date without a time counts until the end of that day, as everywhere in the app.
        ...(day === undefined ? {} : { dueDate: on(day, 23, 59).toISOString() }),
      },
    };
  }

  if (kind === 'create_habit') {
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      type: kind,
      input: {
        name: nameOf(message, 80),
        scheduleDays: [],
        startDate: `${today.year}-${pad(today.month)}-${pad(today.day)}`,
        ...(clock ? { reminderTime: `${pad(clock.hour)}:${pad(clock.minute)}` } : {}),
      },
    };
  }

  const at = momentOf();
  return kind === 'create_reminder'
    ? { type: kind, input: { title: nameOf(message, 200), remindAt: at.toISOString() } }
    : { type: kind, input: { title: nameOf(message, 300), startAt: at.toISOString(), endAt: new Date(at.getTime() + HOUR).toISOString() } };

  /** The moment that was named. Without one, or when it is over: an hour from now, on a full quarter. */
  function momentOf(): Date {
    const soon = new Date(Math.ceil((now.getTime() + HOUR) / QUARTER) * QUARTER);
    const part = lookUp(PARTS, text);
    if (!clock && part === undefined && day === undefined) return soon;
    const { hour, minute } = clock ?? { hour: part ?? 9, minute: 0 };
    const named = on(day ?? 0, hour, minute);
    if (named > now) return named;
    // "At 9" said in the evening means tomorrow.
    return day === undefined ? on(1, hour, minute) : soon;
  }
}
