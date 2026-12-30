"use client";

import type { CalendarEvent } from "@my-day/types";
import { cn } from "@my-day/ui";
import { useDroppable } from "@dnd-kit/core";
import { Repeat } from "lucide-react";
import { useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import { useI18n } from "@/lib/i18n";
import { dayButtonName, formatDate, formatDay, formatTime, formatTimeRange, minutesOfDay, weekdayName, zonedYmd } from "@/lib/time";
import { SHORTEST, dayParts, type DayPart } from "../day-parts";
import { timesOf, type Slot } from "../drag";
import { blockKey, isSeries } from "../labels";
import { EventBlock, blockTint } from "./event-block";

/** The day is opened at this hour, unless "now" would then be out of sight. */
const MORNING = 7.6;
const HOURS = Array.from({ length: 23 }, (_, i) => i + 1);

/** What is held over the grid, drawn where it would land. */
export interface Landing extends Slot {
  title: string;
  category: CalendarEvent["category"];
}

/** One or more days with their hours. It scrolls inside itself, so the days stay in sight. */
export function HourGrid({
  days,
  events,
  tz,
  now,
  hour,
  phone,
  loaded,
  turn,
  landing,
  scroller,
  onOpen,
  onOpenDay,
  onEmpty,
}: {
  days: string[];
  events: CalendarEvent[];
  tz: string;
  now: Date;
  /** Height of one hour in pixels. */
  hour: number;
  phone: boolean;
  loaded: boolean;
  /** Which way the days were turned: 1 later, -1 earlier. */
  turn: number;
  landing: Landing | null;
  scroller: RefObject<HTMLDivElement | null>;
  onOpen: (event: CalendarEvent) => void;
  onOpenDay: (day: string) => void;
  /** A click on a free place, rounded down to the half hour. */
  onEmpty: (day: string, minute: number) => void;
}) {
  const { t, dateLocale } = useI18n();
  const today = zonedYmd(now.toISOString(), tz);
  const minute = minutesOfDay(now.toISOString(), tz);
  const drawn = days.map((day) => ({ day, ...dayParts(events, day, tz) }));
  const single = days.length === 1;
  // The tab key leads to the events, and with them into the grid. Without any, the grid takes the focus itself: the keyboard must be able to scroll it.
  const empty = loaded && drawn.every((d) => d.parts.length === 0) && ({ role: "group", tabIndex: 0, "aria-label": t("calendar.title") } as const);
  const columns: CSSProperties = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };
  const page = { key: `${days.length} ${days[0]}`, className: "animate-page-in", style: { ...columns, "--from": `${turn * 32}px` } as CSSProperties };
  const landsOn = landing ? days.indexOf(landing.day) : -1;
  const landingHeight = landing ? (Math.max(landing.length, SHORTEST) / 60) * hour : 0;

  // Open at the morning, earlier when something starts before it, or around "now". Done again once, when the events have arrived.
  const placed = useRef(false);
  const earliest = Math.min(...drawn.flatMap((d) => d.parts.map((p) => p.from)), MORNING * 60);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box || placed.current) return;
    placed.current = loaded;
    const top = (earliest / 60) * hour - (earliest < MORNING * 60 ? 8 : 0);
    const line = (minute / 60) * hour;
    const hidden = days.includes(today) && (line < top || line > top + box.clientHeight - 2 * hour);
    box.scrollTop = hidden ? line - box.clientHeight * 0.4 : top;
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const clock = (h: number) => (dateLocale.startsWith("en") ? formatDate(new Date(Date.UTC(2024, 0, 1, h)), dateLocale, { timeZone: "UTC", hour: "numeric" }) : `${h}:00`);
  const hasWhole = drawn.some((d) => d.whole.length > 0);

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", !phone && "pane overflow-hidden")}>
      {(!single || hasWhole) && (
        <div className={cn("flex shrink-0 overflow-hidden", !phone && "border-b border-line [scrollbar-gutter:stable]")}>
          <div className="w-11 shrink-0 md:w-[52px]" />
          <div {...page} key={page.key} className={cn("grid flex-1", page.className)}>
            {drawn.map(({ day, whole }, i) => (
              <div key={day} className="min-w-0 px-1 py-2 text-center">
                {!single && (
                  <button
                    type="button"
                    aria-label={t("calendar.openDay", { day: dayButtonName(day, dateLocale) })}
                    onClick={() => onOpenDay(day)}
                    className="group inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full pl-2 text-[13px] text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong"
                  >
                    {weekdayName((i + 1) % 7, dateLocale, "short")}{" "}
                    <span
                      className={cn(
                        "grid h-8 w-8 place-items-center rounded-full font-semibold transition-colors duration-200",
                        day === today ? "bg-btn text-btn-fg" : "text-fg group-hover:bg-hover",
                      )}
                    >
                      {Number(day.slice(8))}
                    </span>
                  </button>
                )}
                {whole.length > 0 && (
                  <ul className="mt-1 flex flex-col gap-[3px]">
                    {whole.map((e) => (
                      <EventBlock key={blockKey(e)} id={`${blockKey(e)} ${day}`} fixed event={e} label={`${t("calendar.openEvent", { title: e.title })}, ${t("calendar.allDay")}`} onOpen={() => onOpen(e)} className="truncate px-2 py-0.5 text-left text-xs leading-[18px]">
                        {e.title}
                      </EventBlock>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      <div
        ref={scroller}
        {...empty}
        data-rise={phone ? "" : undefined}
        className={cn(
          "min-h-0 flex-1 select-none overflow-y-auto overscroll-contain focus-visible:-outline-offset-2",
          phone
            ? "pb-[calc(var(--dock)+1rem)] [mask-image:linear-gradient(transparent,#000_16px)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            : "[scrollbar-gutter:stable]",
        )}
      >
        <div className="relative flex" style={{ height: 24 * hour }}>
          <div aria-hidden className={cn("relative w-11 shrink-0 text-xs md:w-[52px]", phone ? "on-scene" : "text-fg-2")}>
            {HOURS.map((h) => (
              <span key={h} className={cn("absolute -translate-y-1/2", phone ? "left-0" : "right-2")} style={{ top: h * hour }}>
                {clock(h)}
              </span>
            ))}
          </div>
          <div className="relative min-w-0 flex-1 bg-[linear-gradient(rgb(var(--line))_1px,transparent_1px)]" style={{ backgroundSize: `100% ${hour}px` }}>
            <div {...page} key={page.key} className={cn("absolute inset-0 grid", page.className)}>
              {drawn.map(({ day, parts }) => (
                <Column key={day} day={day} hour={hour} lined={!phone} onEmpty={onEmpty}>
                  {/* The line goes behind the events: over a title it would look like a strike-out. Its dot stays in front. */}
                  {day === today && <div aria-hidden className="absolute left-0 right-[3px] h-0.5 -translate-y-px bg-accent" style={{ top: (minute / 60) * hour }} />}
                  {loaded && (
                    <ul className="animate-content-in absolute inset-0">
                      {parts.map((p) => (
                        <PlacedEvent key={p.starts ? blockKey(p.event) : `${blockKey(p.event)} ${day}`} part={p} day={day} hour={hour} tz={tz} single={single} onOpen={onOpen} />
                      ))}
                    </ul>
                  )}
                  {day === today && (
                    <div aria-hidden className="pointer-events-none absolute -left-1 z-10 h-2 w-2 -translate-y-1/2" style={{ top: (minute / 60) * hour }}>
                      <span className="now-dot block h-2 w-2 rounded-full bg-accent" />
                    </div>
                  )}
                </Column>
              ))}
            </div>
            {landing && landing.minute !== null && landsOn >= 0 && (
              <div
                aria-hidden
                className="pointer-events-none absolute z-20 p-px [transition:left_0.24s_var(--ease),top_0.16s_var(--ease)]"
                style={{
                  left: `${(landsOn / days.length) * 100}%`,
                  width: `${100 / days.length}%`,
                  top: (landing.minute / 60) * hour,
                  height: landingHeight,
                }}
              >
                <div
                  className={cn(
                    "event-block h-full overflow-hidden px-2 text-xs leading-4 shadow-pop outline-dashed outline-[1.5px] -outline-offset-1 outline-accent [--mix:40%]",
                    landingHeight < 40 ? "flex items-center gap-2" : "py-1",
                    single && "px-3 text-[13px]",
                  )}
                  style={blockTint(landing)}
                >
                  <Span {...timesOf(landing.day, landing.minute, landing.length, tz)} tz={tz} />
                  <span className="block truncate font-medium">{landing.title}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Span({ startAt, endAt, tz }: { startAt: string; endAt: string; tz: string }) {
  const { dateLocale } = useI18n();
  return <span className="block shrink-0 truncate">{formatTimeRange(startAt, endAt, tz, dateLocale)}</span>;
}

function Column({ day, hour, lined, onEmpty, children }: { day: string; hour: number; lined: boolean; onEmpty: (day: string, minute: number) => void; children: React.ReactNode }) {
  const { dateLocale } = useI18n();
  const { setNodeRef } = useDroppable({ id: `day:${day}`, data: { day } });
  return (
    <section
      ref={setNodeRef}
      aria-label={formatDay(day, dateLocale)}
      className={cn("relative min-w-0", lined && "border-l border-line")}
      onClick={(e) => {
        if ((e.target as Element).closest("[data-event]")) return;
        const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
        onEmpty(day, Math.min(47, Math.max(0, Math.floor((y / hour) * 2))) * 30);
      }}
    >
      {children}
    </section>
  );
}

function PlacedEvent({ part: p, day, hour, tz, single, onOpen }: { part: DayPart; day: string; hour: number; tz: string; single: boolean; onOpen: (event: CalendarEvent) => void }) {
  const { t, dateLocale } = useI18n();
  const { event: e } = p;
  const height = (Math.max(p.to - p.from, SHORTEST) / 60) * hour - 2;
  const range = formatTimeRange(e.startAt, e.endAt, tz, dateLocale);
  const start = formatTime(e.startAt, tz, dateLocale);
  // The name holds the words on the block in the same order, so it can be called by what people read there.
  const name = [t("calendar.openEvent", { title: e.title }), single ? range : `${start}–${formatTime(e.endAt, tz, dateLocale)}`, single && e.location, isSeries(e) && t("calendar.recurring")];
  const repeats = isSeries(e) && <Repeat className="h-3 w-3 shrink-0" aria-hidden />;
  return (
    <EventBlock
      id={p.starts ? blockKey(e) : `${blockKey(e)} ${day}`}
      fixed={!p.starts}
      event={e}
      label={name.filter(Boolean).join(", ")}
      onOpen={() => onOpen(e)}
      style={{
        position: "absolute",
        top: (p.from / 60) * hour + 1,
        height,
        left: `calc(${(p.lane / p.lanes) * 100}% + 2px)`,
        width: `calc(${100 / p.lanes}% - 4px)`,
      }}
      className={cn("px-2 text-xs leading-4", height < 28 ? "flex items-center" : "py-[5px]", single && "px-3 text-sm leading-5 md:text-[13px]")}
    >
      {single ? (
        <>
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="truncate font-medium">{e.title}</span>{" "}
            <span className="shrink-0 text-[13px] md:text-xs">{range}</span>
            {repeats}
          </span>{" "}
          {height > 52 && e.location && <span className="block truncate">{e.location}</span>}
        </>
      ) : (
        <>
          <span className={cn("font-medium", height < 40 ? "block min-w-0 truncate" : "line-clamp-2 break-words")}>{e.title}</span>{" "}
          {height > 58 && (
            <span className="mt-1 flex items-center gap-1.5">
              <span className="truncate">{start}</span>
              {repeats}
            </span>
          )}
        </>
      )}
    </EventBlock>
  );
}
