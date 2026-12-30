"use client";

import type { CalendarEvent } from "@my-day/types";
import { useI18n } from "@/lib/i18n";
import { formatDay, zonedYmd } from "@/lib/time";
import { blockKey } from "../labels";
import { EventRow } from "./event-row";

/** Events under the days they belong to. */
export function EventList({
  days,
  tz,
  now,
  headings = true,
  onOpen,
}: {
  days: { day: string; events: CalendarEvent[] }[];
  tz: string;
  now: Date;
  headings?: boolean;
  onOpen: (event: CalendarEvent) => void;
}) {
  const { t, dateLocale } = useI18n();
  const today = zonedYmd(now.toISOString(), tz);
  const heading = (day: string) => {
    const date = formatDay(day, dateLocale, { weekday: day === today ? undefined : "long", day: "numeric", month: "long" });
    return day === today ? `${t("calendar.today")}, ${date}` : date;
  };
  return (
    <ul data-flow data-glide>
      {days.flatMap(({ day, events }) => [
        ...(headings
          ? [
              <li key={day} data-row data-out="none" className="pb-1 pt-3 text-[13px] font-semibold text-fg-2 first-letter:uppercase md:text-[12.5px]">
                {heading(day)}
              </li>,
            ]
          : []),
        ...events.map((e) => <EventRow key={`${day} ${blockKey(e)}`} detailed event={e} tz={tz} now={now} onOpen={() => onOpen(e)} />),
        ...(events.length === 0
          ? [
              <li key={`${day} -`} data-row data-out="none" className="flex min-h-11 items-center text-sm text-muted">
                {t("calendar.dayEmpty")}
              </li>,
            ]
          : []),
      ])}
    </ul>
  );
}
