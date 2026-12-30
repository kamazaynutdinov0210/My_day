"use client";

import type { CalendarEvent } from "@my-day/types";
import { cn } from "@my-day/ui";
import { useDroppable } from "@dnd-kit/core";
import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { formatDay, formatTime, weekdayName, zonedYmd } from "@/lib/time";
import { blockKey } from "../labels";
import { EventBlock } from "./event-block";

/** Events that fit into one day of the month. */
const FIT = 3;

/** Six weeks around the month. Its number opens the week, "+2" opens the day, a free place starts a new event. */
export function MonthGrid({
  days,
  month,
  today,
  events,
  tz,
  turn,
  title,
  onOpen,
  onOpenWeek,
  onOpenDay,
  onEmpty,
}: {
  days: string[];
  /** YYYY-MM. */
  month: string;
  today: string;
  events: Map<string, CalendarEvent[]>;
  tz: string;
  turn: number;
  title: string;
  onOpen: (event: CalendarEvent) => void;
  onOpenWeek: (day: string) => void;
  onOpenDay: (day: string) => void;
  onEmpty: (day: string) => void;
}) {
  const { t, dateLocale } = useI18n();
  return (
    <section aria-label={title} className="pane overflow-hidden">
      <div aria-hidden className="grid grid-cols-7">
        {days.slice(0, 7).map((day, i) => (
          <span key={i} className="px-3 py-2.5 text-[13px] text-fg-2">
            {weekdayName((i + 1) % 7, dateLocale, "short")}
          </span>
        ))}
      </div>
      <div key={month} className="animate-page-in grid grid-cols-7" style={{ "--from": `${turn * 32}px` } as CSSProperties}>
        {days.map((day, i) => {
          const list = events.get(day) ?? [];
          const label = formatDay(day, dateLocale);
          return (
            <Cell
              key={day}
              day={day}
              className={i % 7 > 0 ? "border-l" : undefined}
              label={`${label}${day === today ? `, ${t("calendar.today")}` : ""}${list.length > 0 ? `: ${list.map((e) => e.title).join(", ")}` : ""}`}
              onEmpty={onEmpty}
            >
              <div className="mb-[3px] flex items-center justify-between">
                <button
                  type="button"
                  aria-label={t("calendar.openWeek", { day: label })}
                  onClick={() => onOpenWeek(day)}
                  className={cn(
                    "grid h-[26px] min-w-[26px] cursor-pointer place-items-center rounded-full px-1 text-[13px] font-medium transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong",
                    day === today ? "bg-btn text-btn-fg" : cn("hover:bg-hover", day.slice(0, 7) !== month && "text-muted"),
                  )}
                >
                  {Number(day.slice(8))}
                </button>
                {list.length > FIT && (
                  <button
                    type="button"
                    aria-label={`${t("calendar.openDay", { day: label })}, +${list.length - FIT}`}
                    onClick={() => onOpenDay(day)}
                    className="h-[26px] cursor-pointer rounded-full px-1.5 text-xs text-fg-2 transition-colors duration-200 hover:bg-hover hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong"
                  >
                    +{list.length - FIT}
                  </button>
                )}
              </div>
              <ul className="flex flex-col gap-[3px]">
                {list.slice(0, FIT).map((e) => {
                  const starts = zonedYmd(e.startAt, tz) === day;
                  const id = starts ? blockKey(e) : `${blockKey(e)} ${day}`;
                  const time = formatTime(e.startAt, tz, dateLocale);
                  return (
                    <EventBlock key={id} id={id} fixed={!starts} event={e} label={`${t("calendar.openEvent", { title: e.title })}, ${time}`} onOpen={() => onOpen(e)} className="rounded-[7px] border-l-0 px-[7px] text-xs leading-[21px]">
                      <span className="block truncate" title={`${e.title}, ${time}`}>
                        {e.title}
                      </span>
                    </EventBlock>
                  );
                })}
              </ul>
            </Cell>
          );
        })}
      </div>
    </section>
  );
}

function Cell({ day, label, className, onEmpty, children }: { day: string; label: string; className?: string; onEmpty: (day: string) => void; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${day}`, data: { day } });
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      onClick={(e) => {
        if (!(e.target as Element).closest("[data-event], button")) onEmpty(day);
      }}
      className={cn(
        // Six rows fill the window, within reason.
        "min-h-[clamp(108px,calc((100dvh-206px)/6),140px)] min-w-0 border-t border-line p-1.5 transition-[background-color,box-shadow] duration-200",
        isOver && "bg-accent/10 shadow-[inset_0_0_0_1.5px_rgb(var(--accent))]",
        className,
      )}
    >
      {children}
    </section>
  );
}
