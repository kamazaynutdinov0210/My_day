import type { CalendarEvent, RecurrenceFrequency } from "@my-day/types";
import type { MessageKey } from "@/lib/i18n";

export const RECURRENCE_OPTIONS: { value: RecurrenceFrequency; key: MessageKey }[] = [
  { value: "NONE", key: "calendar.recurrenceNone" },
  { value: "DAILY", key: "calendar.recurrenceDaily" },
  { value: "WEEKLY", key: "calendar.recurrenceWeekly" },
  { value: "MONTHLY", key: "calendar.recurrenceMonthly" },
  { value: "YEARLY", key: "calendar.recurrenceYearly" },
];

export const isSeries = (e: CalendarEvent) => e.recurrenceFreq !== "NONE";

/** The original start that identifies one occurrence of a series. */
export const occurrenceOf = (e: CalendarEvent) => e.occurrenceStartAt ?? e.startAt;

export const eventKey = (e: CalendarEvent) => `${e.id}:${occurrenceOf(e)}`;

/** Month/week/agenda lists and the dashboard's "today" list. */
export const CALENDAR_REFRESH = [["calendar-events"], ["calendar"], ["analytics"], ["briefing"]];
