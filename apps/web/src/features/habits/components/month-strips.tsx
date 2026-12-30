"use client";

import type { Habit } from "@my-day/types";
import { cn } from "@my-day/ui";
import type { CSSProperties } from "react";
import { useI18n } from "@/lib/i18n";
import { dayState, linksOf, type HabitMonth } from "../month";
import { bandColor } from "./month-table";

/** The month on a phone: one thin line per habit. Single days are changed in the list above, the name opens the habit. */
export function MonthStrips({ month: { lines }, today, onEdit }: { month: HabitMonth; today: string; onEdit: (habit: Habit) => void }) {
  const { t } = useI18n();
  return (
    <ul data-flow className="mt-2.5">
      {lines.map(({ habit, cells, tally }) => {
        const links = linksOf(cells);
        return (
          <li key={habit.id} data-row data-out="none" className="border-t border-line pb-3.5" style={{ "--band": bandColor(habit) } as CSSProperties}>
            <button type="button" aria-label={`${t("habits.edit")}: ${habit.name}, ${tally.done}/${tally.planned}`} onClick={() => onEdit(habit)} className="flex h-11 w-full items-center gap-2 text-left text-[15px]">
              <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: habit.color }} />
              <span className="min-w-0 flex-1 truncate">{habit.name}</span>{" "}
              <span aria-hidden className="text-[13px] text-fg-2">
                <span className="font-medium text-fg">{tally.done}</span>/{tally.planned}
              </span>
            </button>
            <div role="img" aria-label={t("habits.completedCount", { completed: tally.done, scheduled: tally.planned })} data-wipe className="flex h-3">
              {cells.map((cell, d) => {
                const state = dayState(cell, today);
                const { left, right, bridge } = links[d]!;
                return (
                  <span key={cell.date} className="relative grid flex-1 place-items-center">
                    {state === "done" && <span className={cn("absolute inset-y-0 -left-px right-0 rounded-full bg-[var(--band)]", left && "rounded-l-none", right && "rounded-r-none")} />}
                    {bridge && <span className="absolute inset-x-0 -left-px h-0.5 bg-[var(--band)]" />}
                    {state === "due" && <span className="h-2.5 w-2.5 rounded-full border-[1.5px] border-accent-strong" />}
                    {state === "missed" && <span className="h-0.5 w-1.5 rounded-full bg-control" />}
                    {state === "later" && <span className="h-1 w-1 rounded-full bg-line" />}
                  </span>
                );
              })}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
