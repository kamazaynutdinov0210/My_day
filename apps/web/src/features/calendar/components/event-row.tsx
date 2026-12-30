"use client";

import type { CalendarEvent } from "@my-day/types";
import { Badge, cn, toneFill } from "@my-day/ui";
import { Repeat } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { formatDayRange, formatTimeRange, zonedYmd } from "@/lib/time";
import { EVENT_TONE, isSeries } from "../labels";
import { isLong, lastDayOf } from "../range";

/** One event in a list: its colour, name and time. The whole line opens it. */
export function EventRow({
  event: e,
  tz,
  now,
  next = false,
  detailed = false,
  onOpen,
}: {
  event: CalendarEvent;
  tz: string;
  now: Date;
  /** The one that comes next breathes a little. */
  next?: boolean;
  /** Also says where it is, that it repeats, and that it was moved out of its series. */
  detailed?: boolean;
  onOpen: () => void;
}) {
  const { t, dateLocale } = useI18n();
  const over = Date.parse(e.endAt) <= now.getTime();
  const [first, last] = [zonedYmd(e.startAt, tz), lastDayOf(e, tz)];
  const time = !isLong(e)
    ? formatTimeRange(e.startAt, e.endAt, tz, dateLocale)
    : first === last
      ? t("calendar.allDay")
      : formatDayRange(first, last, dateLocale, { month: "short" });
  return (
    <li data-row className={cn("relative -mx-2.5 flex min-h-12 items-center gap-3 rounded-md px-2.5 text-[15px] md:min-h-11 md:text-sm", over && "text-fg-2")}>
      <span aria-hidden className={cn("h-7 w-1 shrink-0 rounded-full", toneFill[EVENT_TONE[e.category]], next && "next-up")} />
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5">
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 max-w-full cursor-pointer truncate text-left outline-none after:absolute after:inset-0 after:rounded-md after:content-[''] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent-strong"
        >
          {e.title}
        </button>
        {detailed && isSeries(e) && (
          <span className="text-fg-2">
            <Repeat className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only">{t("calendar.recurring")}</span>
          </span>
        )}
        {detailed && e.isOverride && <Badge tone="outline">{t("calendar.moved")}</Badge>}
        {detailed && e.location && <span className="min-w-0 truncate text-[13px] text-muted md:text-[12.5px]">{e.location}</span>}
      </span>
      <span className="shrink-0 text-[13px] tabular-nums text-fg-2 md:text-[12.5px]">{time}</span>
    </li>
  );
}
