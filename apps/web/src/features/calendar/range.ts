import type { CalendarEvent } from "@my-day/types";
import { zonedLocalToUtc, zonedYmd } from "@/lib/time";

export type CalendarView = "month" | "week" | "agenda";

export const pad = (n: number) => String(n).padStart(2, "0");

function parseYmd(ymd: string): [number, number, number] {
  const parts = ymd.split("-").map(Number);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = parseYmd(ymd);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The day `dir` steps away: a month (31 January to 28 February), a week, or the list's 30 days. */
export function shiftYmd(view: CalendarView, ymd: string, dir: 1 | -1): string {
  if (view !== "month") return addDaysYmd(ymd, (view === "week" ? 7 : 30) * dir);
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

/** UTC [from, to) of the events a view shows. */
export function rangeFor(view: CalendarView, anchorIso: string, tz: string): { from: string; to: string } {
  const ymd = zonedYmd(anchorIso, tz);
  const [first, days] =
    view === "month" ? [monthGridDays(ymd)[0]!, 42] : view === "week" ? [weekDaysOf(ymd)[0]!, 7] : [ymd, 30];
  return {
    from: zonedLocalToUtc(`${first}T00:00`, tz),
    to: zonedLocalToUtc(`${addDaysYmd(first, days)}T00:00`, tz),
  };
}

/** Tells whether an event touches the month of `ymd`; the grid also holds days of its neighbours. */
export function inMonthOf(ymd: string, tz: string): (e: Pick<CalendarEvent, "startAt" | "endAt">) => boolean {
  const [y, m] = parseYmd(ymd);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const from = Date.parse(zonedLocalToUtc(`${y}-${pad(m)}-01T00:00`, tz));
  const to = Date.parse(zonedLocalToUtc(`${next}T00:00`, tz));
  return (e) => Date.parse(e.startAt) < to && Date.parse(e.endAt) > from;
}
