import { weekdayOfYmd, type AnalyticsOverview, type AnalyticsRangePreset } from "@my-day/types";
import { addDaysYmd, weekDaysOf } from "@/features/calendar/range";
import { shiftMonth } from "@/features/habits/month";
import { zonedLocalToUtc } from "@/lib/time";

export const PRESETS = ["today", "yesterday", "this_week", "last_week", "this_month", "last_month"] as const satisfies readonly AnalyticsRangePreset[];
export type Preset = (typeof PRESETS)[number];

/** Calendar days of the person, both ends included. */
export interface Days {
  first: string;
  last: string;
}

export function daysOf(preset: Preset, today: string): Days {
  const month = (by: number) => {
    const first = shiftMonth(today.slice(0, 7), by);
    return { first: `${first}-01`, last: addDaysYmd(`${shiftMonth(first, 1)}-01`, -1) };
  };
  const week = (day: string) => ({ first: weekDaysOf(day)[0]!, last: weekDaysOf(day)[6]! });
  switch (preset) {
    case "today":
      return { first: today, last: today };
    case "yesterday":
      return { first: addDaysYmd(today, -1), last: addDaysYmd(today, -1) };
    case "this_week":
      return week(today);
    case "last_week":
      return week(addDaysYmd(today, -7));
    case "this_month":
      return month(0);
    case "last_month":
      return month(-1);
  }
}

/** The moments [from, to) that the server is asked for. */
export const boundsOf = ({ first, last }: Days, tz: string) => ({
  from: zonedLocalToUtc(`${first}T00:00`, tz),
  to: zonedLocalToUtc(`${addDaysYmd(last, 1)}T00:00`, tz),
});

/** One bar alone says nothing, so a single day stands among the six before it. */
export const chartDays = ({ first, last }: Days): Days => (first === last ? { first: addDaysYmd(last, -6), last } : { first, last });

type Trend = AnalyticsOverview["trend"];
export type Measure = "completedTasks" | "focusMinutes";

export interface Bar {
  from: string;
  to: string;
  /** `null` for days that are still to come. */
  value: number | null;
}

/** A bar for each day, or for each Monday-first week when there are more than seven days. */
export function barsOf(trend: Trend, measure: Measure, today: string): Bar[] {
  const weeks = trend.length > 7;
  const bars: Bar[] = [];
  for (const day of trend) {
    if (!weeks || bars.length === 0 || weekdayOfYmd(day.date) === 1) bars.push({ from: day.date, to: day.date, value: null });
    const bar = bars[bars.length - 1]!;
    bar.to = day.date;
    if (day.date <= today) bar.value = (bar.value ?? 0) + day[measure];
  }
  return bars;
}

export function bestDay(trend: Trend, measure: Measure): { date: string; value: number } | null {
  const best = Math.max(0, ...trend.map((day) => day[measure]));
  const day = trend.find((d) => d[measure] === best);
  return best > 0 && day ? { date: day.date, value: best } : null;
}
