"use client";

import { Card, CardTitle, Progress } from "@my-day/ui";
import { Roll } from "@/components/roll";
import { useI18n } from "@/lib/i18n";
import { HabitIcon } from "../habit-icon";
import { GOOD_RATE, percent, rank, rateOf, type HabitLine } from "../month";

/** Which habits go well this month and which need attention. */
export function RankedLists({ lines }: { lines: HabitLine[] }) {
  const { t } = useI18n();
  const { top, attention } = rank(lines);
  return (
    <div className="grid items-start gap-3 md:gap-4 lg:grid-cols-2">
      <RankedList title={t("habits.topTitle")} lines={top} none={t("habits.topNone", { percent: percent(GOOD_RATE) })} />
      <RankedList title={t("habits.attentionTitle")} lines={attention} none={t("habits.attentionNone")} />
    </div>
  );
}

function RankedList({ title, lines, none }: { title: string; lines: HabitLine[]; none: string }) {
  const { t } = useI18n();
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      {lines.length === 0 && <p className="py-2.5 text-sm text-fg-2">{none}</p>}
      <ul data-flow className="mt-1">
        {lines.map(({ habit, tally, streak, longest }) => {
          const rate = rateOf(tally) ?? 0;
          return (
            <li key={habit.id} data-row className="flex items-center gap-3 py-2">
              <HabitIcon habit={habit} />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-3 text-[15px] md:text-sm">
                  <span className="min-w-0 flex-1 truncate font-medium">{habit.name}</span>
                  <Roll className="font-medium">{percent(rate)}</Roll>
                </p>
                <Progress value={Math.round(rate * 100)} label={habit.name} className="my-1.5" />
                <p className="text-[13px] text-fg-2 md:text-xs">
                  {t("habits.completedCount", { completed: tally.done, scheduled: tally.planned })}
                  {streak > 0 && `, ${t("habits.currentStreak").toLocaleLowerCase()} ${t("duration.days", { count: streak })}`}
                  {longest > streak && `, ${t("habits.longestStreak").toLocaleLowerCase()} ${t("duration.days", { count: longest })}`}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
