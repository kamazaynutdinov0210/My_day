import type { CalendarEvent } from "@my-day/types";
import { zonedLocalToUtc, zonedYmd } from "@/lib/time";

export const CALENDAR_VIEWS = ["day", "week", "month", "agenda"] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

export const DAY_MS = 86_400_000;
/** Days in the list view. */
const LIST_DAYS = 30;

export const pad = (n: number) => String(n).padStart(2, "0");

function parseYmd(ymd: string): [number, number, number] {
  const parts = ymd.split("-").map(Number);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = parseYmd(ymd);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The day `dir` steps away: a day, a week, a month (31 January to 28 February), or the list's 30 days. */
export function shiftYmd(view: CalendarView, ymd: string, dir: 1 | -1): string {
  if (view !== "month") return addDaysYmd(ymd, { day: 1, week: 7, agenda: LIST_DAYS }[view] * dir);
  const [y, m, d] = parseYmd(ymd);
  const lastDay = new Date(Date.UTC(y, m + dir, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + dir, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/** Monday-first week (YYYY-MM-DD list) containing `ymd`. */
export function weekDaysOf(ymd: string): string[] {
  const [y, m, d] = parseYmd(ymd);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun
  const monday = addDaysYmd(ymd, -((dow + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDaysYmd(monday, i));
}

/** The 42 days (6 Monday-first weeks) drawn for the month of `ymd`, grey neighbouring days included. */
export function monthGridDays(ymd: string): string[] {
  const start = weekDaysOf(`${ymd.slice(0, 7)}-01`)[0]!;
  return Array.from({ length: 42 }, (_, i) => addDaysYmd(start, i));
}

/** The days the list view goes through. */
export const listDays = (ymd: string): string[] => Array.from({ length: LIST_DAYS }, (_, i) => addDaysYmd(ymd, i));

/** UTC [from, to) of the events to load for a view. A single day loads its week, so the days next to it open at once. */
export function rangeFor(view: CalendarView, anchorIso: string, tz: string): { from: string; to: string } {
  const ymd = zonedYmd(anchorIso, tz);
  const [first, days] =
    view === "month" ? [monthGridDays(ymd)[0]!, 42] : view === "agenda" ? [ymd, LIST_DAYS] : [weekDaysOf(ymd)[0]!, 7];
  return {
    from: zonedLocalToUtc(`${first}T00:00`, tz),
    to: zonedLocalToUtc(`${addDaysYmd(first, days)}T00:00`, tz),
  };
}

/**
 * The events of each day, for views without hours. An event stands on the day it starts, so a late evening is listed once;
 * one that lasts 24 hours or more stands on every day it covers.
 */
export function eventsByDay(events: CalendarEvent[], days: string[], tz: string): Map<string, CalendarEvent[]> {
  const byDay = new Map<string, CalendarEvent[]>(days.map((day) => [day, []]));
  for (const event of events) {
    const first = zonedYmd(event.startAt, tz);
    const long = isLong(event);
    const last = long ? lastDayOf(event, tz) : first;
    // Something that began the evening before the first day still has to be seen.
    const from = !long && first < days[0]! ? days[0]! : first;
    for (const day of days) if (day >= from && day <= (last < from ? from : last)) byDay.get(day)!.push(event);
  }
  return byDay;
}

/** The end does not belong to an event: a trip until midnight leaves the next day free. */
export const lastDayOf = (event: Pick<CalendarEvent, "endAt">, tz: string) => zonedYmd(new Date(Date.parse(event.endAt) - 1).toISOString(), tz);

export const isLong = (event: Pick<CalendarEvent, "startAt" | "endAt">) => Date.parse(event.endAt) - Date.parse(event.startAt) >= DAY_MS;

/** Tells whether an event touches the month of `ymd`; the grid also holds days of its neighbours. */
export function inMonthOf(ymd: string, tz: string): (e: Pick<CalendarEvent, "startAt" | "endAt">) => boolean {
  const [y, m] = parseYmd(ymd);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const from = Date.parse(zonedLocalToUtc(`${y}-${pad(m)}-01T00:00`, tz));
  const to = Date.parse(zonedLocalToUtc(`${next}T00:00`, tz));
  return (e) => Date.parse(e.startAt) < to && Date.parse(e.endAt) > from;
}
