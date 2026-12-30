"use client";

import { Card, CardTitle, Ring, Tooltip, cn } from "@my-day/ui";
import type { ReactNode } from "react";
import { Roll } from "@/components/roll";
import { useI18n } from "@/lib/i18n";
import { formatDayRange } from "@/lib/time";
import { percent, rank, rateOf, type HabitMonth, type Tally } from "../month";

const inPercent = (tally: Tally) => {
  const rate = rateOf(tally);
  return rate === null ? "—" : percent(rate);
};

/** Ring of the month with what stands next to it. */
export function MonthRing({ total, size, width, className, children }: { total: Tally; size: number; width: number; className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex items-center", className)}>
      <Ring value={rateOf(total) ?? 0} size={size} width={width}>
        <Roll className={cn("font-semibold", size > 80 ? "text-[21px] tracking-[-0.02em]" : "text-[15px]")}>{inPercent(total)}</Roll>
      </Ring>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Three panels over the month table: how much is done, how the weeks went, which streaks run. */
export function MonthSummary({ month, name, today }: { month: HabitMonth; name: string; today: string }) {
  const { t } = useI18n();
  const { total } = month;
  const day = month.days.find((d) => d.date === today);
  return (
    <div className="grid gap-4 md:grid-cols-2 min-[1180px]:grid-cols-[300px_minmax(0,1fr)_minmax(0,1fr)]">
      <Card className="flex">
        <MonthRing total={total} size={96} width={9} className="gap-[18px]">
          <CardTitle>{name}</CardTitle>
          <p className="mt-0.5 text-[13px] text-fg-2">
            <Roll>{t("habits.completedCount", { completed: total.done, scheduled: total.planned })}</Roll>
          </p>
          {day && (
            <p className="text-[13px] text-fg-2">
              <Roll>{`${t("habits.today")}: ${inPercent(day.tally)}`}</Roll>
            </p>
          )}
        </MonthRing>
      </Card>
      <WeekBars weeks={month.weeks} />
      <Streaks month={month} />
    </div>
  );
}

/** Full height is 100%, so the weeks can be compared with those of another month. */
const FULL = 44;

export function WeekBars({ weeks, className }: { weeks: HabitMonth["weeks"]; className?: string }) {
  const { t, dateLocale } = useI18n();
  const best = Math.max(...weeks.map((week) => rateOf(week.tally) ?? 0));
  return (
    <Card className={className}>
      <CardTitle>{t("habits.weekBars")}</CardTitle>
      <ul className="mt-2 flex h-[84px] items-end gap-1.5 text-xs text-fg-2">
        {weeks.map(({ from, to, tally }, i) => {
          const rate = rateOf(tally);
          return (
            <li key={from} className="flex h-full min-w-0 flex-1 flex-col">
              <Tooltip
                side={i < weeks.length - 2 ? "top" : "top-end"}
                className="h-full w-full flex-col items-center justify-end"
                label={`${formatDayRange(from, to, dateLocale, { month: "short" })}: ${t("habits.completedCount", { completed: tally.done, scheduled: tally.planned })}`}
              >
                <span className={cn("mb-1", rate !== null && rate === best && best > 0 && "font-semibold text-fg")}>
                  <Roll>{inPercent(tally)}</Roll>
                </span>
                <span
                  data-grow="y"
                  className={cn("w-full max-w-[34px] rounded-t-[5px] [transform-origin:50%_100%] [transition:height_0.6s_var(--ease)]", rate === null ? "bg-track" : "bg-accent")}
                  style={{ height: Math.max(2, (rate ?? 0) * FULL) }}
                />
                <span className="mt-1.5 whitespace-nowrap">
                  {Number(from.slice(8))}
                  {to !== from && `–${Number(to.slice(8))}`}
                </span>
              </Tooltip>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Streaks({ month: { lines } }: { month: HabitMonth }) {
  const { t } = useI18n();
  const by = (key: "longest" | "streak") => [...lines].sort((a, b) => b[key] - a[key])[0];
  const longest = by("longest");
  const weak = rank(lines).attention.find((line) => line !== longest);
  const running = by("streak");
  return (
    <Card className="md:max-[1179px]:col-span-2">
      <CardTitle>{t("habits.streaks")}</CardTitle>
      <dl className="mt-0.5 text-sm">
        {longest && <Line name={t("habits.longestOf", { name: longest.habit.name })} days={longest.longest} />}
        {weak ? (
          <Line name={t("habits.attentionOf", { name: weak.habit.name })} days={weak.streak} />
        ) : (
          running && running.streak > 0 && <Line name={t("habits.currentOf", { name: running.habit.name })} days={running.streak} />
        )}
      </dl>
    </Card>
  );
}

function Line({ name, days }: { name: string; days: number }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-3 border-line py-[9px] [&+&]:border-t">
      <dt className="min-w-0 flex-1 truncate">{name}</dt>
      <dd className="shrink-0 font-semibold">
        <Roll>{t("duration.days", { count: days })}</Roll>
      </dd>
    </div>
  );
}
