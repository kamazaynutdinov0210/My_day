"use client";

import type { Habit, HabitCell } from "@my-day/types";
import { weekdayOfYmd } from "@my-day/types";
import { cn } from "@my-day/ui";
import { Pencil } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { formatDay, weekdayName } from "@/lib/time";
import { canChange, dayState, linksOf, rateOf, type DayState, type HabitMonth } from "../month";

export const STATE_NAME: Record<DayState, MessageKey> = {
  done: "habits.legendCompleted",
  due: "habits.legendDue",
  missed: "habits.legendMissed",
  later: "habits.legendUpcoming",
  free: "habits.legendNotScheduled",
};

/** What stands in a day that is not done: a ring for today, a dash for a missed day, a dot for one to come. */
export function DayMark({ state }: { state: DayState }) {
  if (state === "due") return <span className="h-5 w-5 rounded-full border-2 border-accent-strong" />;
  if (state === "missed") return <span className="h-0.5 w-2 rounded-full bg-control" />;
  if (state === "later") return <span className="h-[5px] w-[5px] rounded-full bg-line" />;
  return null;
}

export const bandColor = (habit: Habit) => `color-mix(in srgb, ${habit.color} 62%, rgb(var(--card)))`;

/** Where the month has to be scrolled, the names stay. `before` covers the gap that the light of a row needs on the left. */
const NAME_COLUMN =
  "max-[1279px]:sticky max-[1279px]:left-0 max-[1279px]:z-20 max-[1279px]:bg-card max-[1279px]:before:absolute max-[1279px]:before:inset-y-0 max-[1279px]:before:right-full max-[1279px]:before:w-2.5 max-[1279px]:before:bg-card max-[1279px]:after:absolute max-[1279px]:after:inset-y-0 max-[1279px]:after:left-full max-[1279px]:after:w-3 max-[1279px]:after:bg-gradient-to-r max-[1279px]:after:from-card";

const STEP: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };

/**
 * The month from the desk: a line per habit, a column per day. Days in a row join into one band.
 * It is one stop for the Tab key; the arrow keys go from day to day.
 */
export function MonthTable({
  month: { lines, days },
  today,
  label,
  onToggle,
  onEdit,
}: {
  month: HabitMonth;
  today: string;
  label: string;
  onToggle: (cell: HabitCell) => void;
  onEdit: (habit: Habit) => void;
}) {
  const { t, dateLocale } = useI18n();
  const now = days.findIndex((day) => day.date === today);
  const [stop, setStop] = useState<[number, number] | null>(null);
  const [row, column] = stop && stop[0] < lines.length && stop[1] < days.length ? stop : [0, now < 0 ? days.length - 1 : now];

  // In a window too narrow for the whole month, today is in view.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scroller.current;
    const cell = box?.querySelector<HTMLElement>('[aria-current="date"]');
    if (box && cell && box.scrollWidth > box.clientWidth) box.scrollLeft = cell.offsetLeft - box.clientWidth * 0.6;
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLTableElement>) => {
    const step = STEP[e.key];
    const from = (e.target as HTMLElement).closest<HTMLElement>("[data-day]")?.dataset.day?.split(":").map(Number);
    if (!step || !from) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLElement>(`[data-day="${from[0]! + step[0]}:${from[1]! + step[1]}"]`)?.focus();
  };

  return (
    <div ref={scroller} className="-mx-2.5 overflow-x-auto px-2.5">
      <div data-glide="8" className="min-w-[920px]">
        <table role="grid" aria-label={label} className="w-full table-fixed border-collapse text-xs" onKeyDown={onKeyDown}>
          <thead>
            <tr className="text-fg-2">
              <td className={cn("w-[164px]", NAME_COLUMN)} />
              {days.map((day) => (
                <th
                  key={day.date}
                  scope="col"
                  aria-current={day.date === today ? "date" : undefined}
                  aria-label={formatDay(day.date, dateLocale)}
                  className={cn("p-0 pb-2 text-center font-normal leading-4", day.date === today && "font-semibold text-fg")}
                >
                  <span className="block text-[11px]">{weekdayName(weekdayOfYmd(day.date), dateLocale)}</span>
                  {Number(day.date.slice(8))}
                </th>
              ))}
              <th scope="col" className="w-[52px] p-0 pb-2 text-right align-bottom font-normal leading-4">
                {t("habits.total")}
              </th>
            </tr>
          </thead>
          <tbody data-flow>
            {lines.map(({ habit, cells, tally }, r) => {
              const links = linksOf(cells);
              return (
                <tr key={habit.id} data-row data-out="none" style={{ "--band": bandColor(habit) } as CSSProperties}>
                  <th scope="row" className={cn("p-0 text-left font-normal", NAME_COLUMN)}>
                    <button
                      type="button"
                      aria-label={`${t("habits.edit")}: ${habit.name}`}
                      onClick={() => onEdit(habit)}
                      className="group/name flex h-11 w-full cursor-pointer items-center gap-[9px] rounded-md pr-2 text-left text-[13.5px] font-medium"
                    >
                      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: habit.color }} />
                      <span className="truncate">{habit.name}</span>
                      <Pencil className="ml-auto h-3.5 w-3.5 shrink-0 text-fg-2 opacity-0 transition-opacity duration-200 group-hover/name:opacity-100 group-focus-visible/name:opacity-100" aria-hidden />
                    </button>
                  </th>
                  {cells.map((cell, d) => (
                    <DayCell
                      key={cell.date}
                      at={`${r}:${d}`}
                      cell={cell}
                      state={dayState(cell, today)}
                      name={habit.name}
                      link={links[d]!}
                      stop={r === row && d === column}
                      onStop={() => setStop([r, d])}
                      onToggle={onToggle}
                    />
                  ))}
                  <td className="p-0 text-right text-[13px] text-fg-2">
                    <span className="font-medium text-fg">{tally.done}</span>/{tally.planned}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="text-[11px] text-fg-2">
              <th scope="row" className={cn("p-0 pt-2 text-left text-xs font-normal", NAME_COLUMN)}>
                {t("habits.day")} %
              </th>
              {days.map((day) => {
                const rate = rateOf(day.tally);
                return (
                  <td key={day.date} className="p-0 pt-2 text-center">
                    {rate !== null && Math.round(rate * 100)}
                  </td>
                );
              })}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function DayCell({
  at,
  cell,
  state,
  name,
  link,
  stop,
  onStop,
  onToggle,
}: {
  at: string;
  cell: HabitCell;
  state: DayState;
  name: string;
  link: { left: boolean; right: boolean; bridge: boolean };
  stop: boolean;
  onStop: () => void;
  onToggle: (cell: HabitCell) => void;
}) {
  const { t, dateLocale } = useI18n();
  const open = canChange(cell);
  const day = formatDay(cell.date, dateLocale, { day: "numeric", month: "long" });
  const words = `${name}, ${day}: ${t(STATE_NAME[state])}`;
  return (
    <td className="p-0">
      <button
        type="button"
        data-day={at}
        title={words}
        tabIndex={stop ? 0 : -1}
        onFocus={onStop}
        {...(open
          ? { "aria-pressed": cell.completed, "aria-label": `${t(cell.completed ? "habits.markNotDone" : "habits.markDone", { name })}, ${day}`, onClick: () => onToggle(cell) }
          : { "aria-disabled": true, "aria-label": words })}
        className={cn("group/day relative grid h-11 w-full place-items-center rounded-md focus-visible:z-10 focus-visible:outline-offset-[-3px]", open ? "cursor-pointer" : "cursor-default")}
      >
        {(open || cell.completed) && (
          <span
            data-band
            className={cn(
              "absolute inset-y-[9px] -left-px right-0 rounded-full bg-[var(--band)] [transition:opacity_0.2s,transform_0.4s_var(--spring),border-radius_0.2s]",
              link.left && "rounded-l-none",
              link.right && "rounded-r-none",
              cell.completed ? "group-hover/day:opacity-75" : "scale-x-50 opacity-0 group-hover/day:scale-x-90 group-hover/day:opacity-40",
            )}
          />
        )}
        {link.bridge && <span data-band className="absolute inset-x-0 -left-px h-[3px] bg-[var(--band)]" />}
        <span className={cn("relative grid place-items-center transition-opacity duration-200", cell.completed && "opacity-0")}>
          <DayMark state={state} />
        </span>
      </button>
    </td>
  );
}
