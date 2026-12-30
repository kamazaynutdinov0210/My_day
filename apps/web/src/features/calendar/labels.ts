import type { CalendarEvent, EventCategory, RecurrenceFrequency, Task } from "@my-day/types";
import type { Tone } from "@my-day/ui";
import type { MessageKey } from "@/lib/i18n";
import { formatDay, formatDayRange } from "@/lib/time";
import type { CalendarView } from "./range";

export const RECURRENCE_OPTIONS: { value: RecurrenceFrequency; key: MessageKey }[] = [
  { value: "NONE", key: "calendar.recurrenceNone" },
  { value: "DAILY", key: "calendar.recurrenceDaily" },
  { value: "WEEKLY", key: "calendar.recurrenceWeekly" },
  { value: "MONTHLY", key: "calendar.recurrenceMonthly" },
  { value: "YEARLY", key: "calendar.recurrenceYearly" },
];

/** Colour of an event, the same on the day arc, in lists and in the calendar. */
export const EVENT_TONE: Record<EventCategory, Tone> = {
  MEETING: "info",
  PERSONAL: "prio",
  FOCUS: "accent",
  TRAVEL: "good",
  DEADLINE: "bad",
  OTHER: "warn",
};

export const isSeries = (e: CalendarEvent) => e.recurrenceFreq !== "NONE";

/** The original start that identifies one occurrence of a series. */
export const occurrenceOf = (e: CalendarEvent) => e.occurrenceStartAt ?? e.startAt;

export const eventKey = (e: CalendarEvent) => `${e.id}:${occurrenceOf(e)}`;

/** Names one block in the calendar. Unlike eventKey it stays the same when a single event is moved. */
export const blockKey = (e: CalendarEvent) => (isSeries(e) ? eventKey(e) : e.id);

/** Name of the event that keeps time free for a task; events hold 300 characters, tasks 500. */
export const eventTitle = (task: Pick<Task, "title">) => task.title.slice(0, 300);

export const EVENT_CATEGORIES = Object.keys(EVENT_TONE) as EventCategory[];

export const VIEW_KEY: Record<CalendarView, MessageKey> = {
  day: "calendar.viewDay",
  week: "calendar.viewWeek",
  month: "calendar.viewMonth",
  agenda: "calendar.viewAgenda",
};

/** What a view shows, in words. The year is only said when it is not this one; phones get the short form. */
export function viewTitle({ view, day, days, today, locale, short }: { view: CalendarView; day: string; days: string[]; today: string; locale: string; short: boolean }): string {
  const [first, last] = [days[0] ?? day, days[days.length - 1] ?? day];
  // A month is drawn with days of its neighbours, which say nothing about its year.
  const known = (view === "month" ? [day] : [first, last]).some((d) => d.slice(0, 4) === today.slice(0, 4));
  const year = known ? undefined : "numeric";
  const words =
    view === "month" && !short
      ? formatDay(day, locale, { month: "long", year: "numeric" })
      : short && (view === "month" || view === "day")
        ? formatDay(day, locale, { month: known ? "long" : "short", year })
        : view === "day"
          ? formatDay(day, locale, { weekday: "long", day: "numeric", month: "long", year })
          : view === "agenda" && short
            ? formatDay(day, locale, { day: "numeric", month: "long", year })
            : formatDayRange(first, last, locale, { month: short ? "short" : "long", year });
  return words.charAt(0).toLocaleUpperCase(locale) + words.slice(1);
}

/** The calendar's own lists and the dashboard's "today" list. */
export const CALENDAR_REFRESH = [["calendar-events"], ["calendar"], ["analytics"], ["briefing"]];
