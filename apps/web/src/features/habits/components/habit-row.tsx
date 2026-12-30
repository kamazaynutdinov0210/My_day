"use client";

import { TaskCheckbox } from "@my-day/ui";
import { Roll } from "@/components/roll";
import { useI18n } from "@/lib/i18n";
import { HabitIcon } from "../habit-icon";
import { canChange, type DayHabit } from "../month";
import { useToggleHabitDay } from "../queries";

/** One habit on one day. The streak is the one that runs today, so other days leave it out. */
export function HabitRow({ item: { habit, cell, streak }, today }: { item: DayHabit; today: string }) {
  const { t } = useI18n();
  const toggle = useToggleHabitDay();
  return (
    <li data-row className="-mx-2.5 flex min-h-14 items-center gap-3 rounded-md px-2.5 text-[15px] md:min-h-[42px] md:text-sm">
      <HabitIcon habit={habit} />
      <span className="min-w-0 flex-1 truncate">{habit.name}</span>
      {streak > 0 && cell.date === today && (
        <span className="shrink-0 text-[13px] text-fg-2 md:text-[12.5px]">
          <Roll>{t("duration.days", { count: streak })}</Roll>
        </span>
      )}
      <TaskCheckbox
        checked={cell.completed}
        disabled={!canChange(cell)}
        label={t(cell.completed ? "habits.markNotDone" : "habits.markDone", { name: habit.name })}
        onChange={() => toggle.mutate({ habitId: habit.id, date: cell.date, completed: !cell.completed })}
      />
    </li>
  );
}
