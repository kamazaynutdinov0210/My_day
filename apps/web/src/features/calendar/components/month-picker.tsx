"use client";

import type { CalendarEvent } from "@my-day/types";
import { Card, cn, toneFill } from "@my-day/ui";
import { useI18n } from "@/lib/i18n";
import { formatDay, weekdayName } from "@/lib/time";
import { useSwipe } from "@/lib/use-swipe";
import { EVENT_TONE, blockKey } from "../labels";

/** Phones: the month as keys with dots. The events of the picked day are listed under it. */
export function MonthPicker({
  days,
  value,
  today,
  events,
  onPick,
  onTurn,
}: {
  days: string[];
  value: string;
  today: string;
  events: Map<string, CalendarEvent[]>;
  onPick: (day: string) => void;
  onTurn: (dir: 1 | -1) => void;
}) {
  const { t, dateLocale } = useI18n();
  const swipe = useSwipe(onTurn);
  return (
    <Card aria-label={t("calendar.viewMonth")} className="px-2 pb-2 pt-3">
      <div aria-hidden className="grid grid-cols-7 pb-1 text-center text-xs text-fg-2">
        {days.slice(0, 7).map((day, i) => (
          <span key={day}>{weekdayName((i + 1) % 7, dateLocale, "short")}</span>
        ))}
      </div>
      <div data-pick="solid" className="grid grid-cols-7" {...swipe}>
        {days.map((day, i) => {
          const list = events.get(day) ?? [];
          const on = day === value;
          return (
            <button
              key={i}
              type="button"
              aria-pressed={on}
              aria-current={day === today ? "date" : undefined}
              aria-label={`${formatDay(day, dateLocale)}${list.length > 0 ? `, ${t("calendar.count", { count: list.length })}` : ""}`}
              onClick={() => onPick(day)}
              className={cn(
                "flex h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl text-base transition-colors duration-200",
                on ? "font-semibold text-btn-fg" : day === today ? "font-semibold text-accent-strong" : day.slice(0, 7) !== value.slice(0, 7) && "text-muted",
              )}
            >
              <span className="leading-5">{Number(day.slice(8))}</span>
              <span aria-hidden className="flex h-1.5 gap-[3px]">
                {list.slice(0, 3).map((e) => (
                  <span key={blockKey(e)} className={cn("h-1.5 w-1.5 rounded-full", on ? "bg-btn-fg" : toneFill[EVENT_TONE[e.category]])} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}
