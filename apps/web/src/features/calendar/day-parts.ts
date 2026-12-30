import type { CalendarEvent } from "@my-day/types";
import { minutesOfDay, zonedYmd } from "@/lib/time";

const DAY_MINUTES = 1440;
/** Nothing is drawn shorter than this many minutes, otherwise its name could not be read. */
export const SHORTEST = 25;

/** The part of an event that falls on one day. */
export interface DayPart {
  event: CalendarEvent;
  /** Minutes of that day. */
  from: number;
  to: number;
  /** The event begins here. The rest of a late evening, on the next day, cannot be dragged. */
  starts: boolean;
  /** Overlapping events stand side by side: this one is column `lane` of `lanes`. */
  lane: number;
  lanes: number;
}

/** What a day with hours shows: events that fill it completely, and all others at their place in the hours. */
export function dayParts(events: CalendarEvent[], day: string, tz: string): { whole: CalendarEvent[]; parts: DayPart[] } {
  const whole: CalendarEvent[] = [];
  const parts: DayPart[] = [];
  for (const event of events) {
    const first = zonedYmd(event.startAt, tz);
    const last = zonedYmd(event.endAt, tz);
    if (first > day || last < day) continue;
    const starts = first === day;
    const from = starts ? minutesOfDay(event.startAt, tz) : 0;
    const to = last === day ? minutesOfDay(event.endAt, tz) : DAY_MINUTES;
    // It ended as this day began.
    if (!starts && to === 0) continue;
    if (from === 0 && to === DAY_MINUTES) whole.push(event);
    // When the clocks go back an event can end "before" it began.
    else parts.push({ event, from, to: Math.max(to, from + 1), starts, lane: 0, lanes: 1 });
  }

  parts.sort((a, b) => a.from - b.from || b.to - a.to);
  const seenUntil = (p: DayPart) => Math.max(p.to, p.from + SHORTEST);
  let group: DayPart[] = [];
  let until = 0;
  const close = () => {
    const lanes = Math.max(...group.map((p) => p.lane)) + 1;
    for (const p of group) p.lanes = lanes;
    group = [];
    until = 0;
  };
  for (const part of parts) {
    if (group.length > 0 && part.from >= until) close();
    const taken = new Set(group.filter((p) => seenUntil(p) > part.from).map((p) => p.lane));
    while (taken.has(part.lane)) part.lane++;
    group.push(part);
    until = Math.max(until, seenUntil(part));
  }
  if (group.length > 0) close();
  return { whole, parts };
}
