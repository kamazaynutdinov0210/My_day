"use client";

import type { AnalyticsOverview } from "@my-day/types";
import { Button, Card, CardTitle, Progress, Segmented, Skeleton, StateMessage, cn } from "@my-day/ui";
import { CalendarRange, ChevronRight } from "lucide-react";
import { useState } from "react";
import { ChipSelect } from "@/components/chip-select";
import { PageHead } from "@/components/page-head";
import { Roll } from "@/components/roll";
import { monthTitle, percent, rateOf, type Tally } from "@/features/habits/month";
import { useI18n } from "@/lib/i18n";
import { FALLBACK_TIMEZONE, formatDay, formatDayRange, formatDuration, zonedYmd } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";
import { useMedia } from "@/lib/use-media";
import { useNow } from "@/lib/use-now";
import { useMe } from "@/lib/use-session";
import { BarChart } from "./bar-chart";
import { useHabitTally, useOverview } from "./queries";
import { PRESETS, barsOf, bestDay, boundsOf, chartDays, daysOf, type Measure, type Preset } from "./range";

export function AnalyticsPage() {
  const { t, locale, dateLocale } = useI18n();
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const today = zonedYmd(useNow().toISOString(), tz);
  const phone = useMedia("(max-width: 767px)");

  const [preset, setPreset] = useState<Preset>("this_week");
  const days = daysOf(preset, today);
  const single = days.first === days.last;
  const overview = useOverview(boundsOf(days, tz));
  const chart = useOverview(boundsOf(chartDays(days), tz));
  const kept = useHabitTally(days);
  const todays = useHabitTally({ first: today, last: today });

  const data = overview.data;
  const trend = chart.data?.trend;
  const failed = overview.error ?? chart.error;
  const weekly = preset === "this_month" || preset === "last_month";
  const duration = (minutes: number) => formatDuration(minutes, locale);
  const doneOf = (tally: Tally) => t("analytics.doneOf", { done: tally.done, total: tally.planned });

  const period = single
    ? formatDay(days.first, dateLocale, { weekday: "long", day: "numeric", month: "long" })
    : weekly
      ? monthTitle(days.first.slice(0, 7), dateLocale)
      : formatDayRange(days.first, days.last, dateLocale);
  const options = PRESETS.map((value) => ({ value, label: t(`analytics.preset.${value}`) }));

  const bars = (measure: Measure, inWords: (value: number) => string) => {
    const best = single ? null : bestDay(trend!, measure);
    return {
      bars: barsOf(trend!, measure, today),
      best: best && t("analytics.bestDay", { date: formatDay(best.date, dateLocale), value: inWords(best.value) }),
      picked: single ? days.first : undefined,
      inWords,
    };
  };

  return (
    <div>
      {phone ? (
        <PageHead title={t("nav.analytics")}>
          <ChipSelect
            className="ml-auto"
            label={t("analytics.timeRangeLabel")}
            icon={CalendarRange}
            value={preset}
            onChange={(value) => setPreset(value as Preset)}
            options={options}
          />
          <p className="on-scene -mt-1 w-full text-sm first-letter:uppercase">{period}</p>
        </PageHead>
      ) : (
        <PageHead title={t("nav.analytics")} note={<span className="inline-block first-letter:uppercase">{period}</span>}>
          <Segmented className="ml-auto" label={t("analytics.timeRangeLabel")} options={options} value={preset} onChange={setPreset} />
        </PageHead>
      )}

      {data && trend ? (
        <div className={cn("flex flex-col gap-3 transition-opacity duration-200 md:gap-4", (overview.isPlaceholderData || chart.isPlaceholderData) && "opacity-60")}>
          <Card className="md:px-[26px] md:py-[22px]">
            {/* A long time ("10 soat 35 daq") may take more than its share. */}
            <dl className="grid grid-cols-[minmax(0,1fr)_minmax(50%,max-content)] gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(25%,max-content)_minmax(0,1fr)_minmax(0,1fr)]">
              <Figure label={t("analytics.tasksCompleted")} note={t("analytics.ofAll", { percent: percent(data.completionRate) })}>
                {data.tasksCompleted}
              </Figure>
              <Figure label={t("analytics.focusTime")}>{duration(data.focusMinutes)}</Figure>
              <Figure label={t("analytics.habitsKept")} note={kept && kept.planned > 0 ? doneOf(kept) : undefined}>
                {inPercent(kept)}
              </Figure>
              <Figure label={t("analytics.overdueNow")}>{data.tasksOverdue}</Figure>
            </dl>
          </Card>

          <div className="grid gap-3 md:grid-cols-2 md:gap-4">
            <BarChart
              title={t(weekly ? "analytics.tasksPerWeek" : "analytics.tasksPerDay")}
              tone="bg-accent"
              empty={t("analytics.noTasks")}
              {...bars("completedTasks", (count) => t("analytics.tasksCount", { count }))}
            />
            <BarChart
              title={t(weekly ? "analytics.focusPerWeek" : "analytics.focusPerDay")}
              tone="bg-tint-info"
              empty={t("analytics.noFocus")}
              {...bars("focusMinutes", duration)}
            />
          </div>

          <div className="grid gap-3 md:grid-cols-2 md:gap-4">
            <Card>
              <CardTitle>{t("analytics.whereTime")}</CardTitle>
              <dl className="mt-0.5 text-sm">
                <Line name={t("nav.focus")}>{duration(data.focusMinutes)}</Line>
                <Line name={t("analytics.scheduled")}>{duration(data.scheduledMinutes)}</Line>
                <Line name={t("analytics.meetings")}>{duration(data.meetingMinutes)}</Line>
                <Line name={t("analytics.habitsToday")}>{todays && todays.planned > 0 ? `${doneOf(todays)}, ${inPercent(todays)}` : "—"}</Line>
              </dl>
            </Card>
            <Projects items={data.projectProgress} />
          </div>

          <DayTable trend={trend.filter((day) => day.date <= today)} duration={duration} />
        </div>
      ) : failed ? (
        <Card>
          <StateMessage
            tone="error"
            title={t("analytics.loadFailed")}
            hint={failed.message}
            action={
              <Button variant="outline" size="sm" onClick={() => void Promise.all([overview.refetch(), chart.refetch()])}>
                {t("common.retry")}
              </Button>
            }
          />
        </Card>
      ) : (
        <Waiting />
      )}
    </div>
  );
}

const inPercent = (tally: Tally | null) => {
  const rate = tally && rateOf(tally);
  return rate === null ? "—" : percent(rate);
};

/** One of the four big numbers. A line stands between those that are next to each other. */
function Figure({ label, note, children }: { label: string; note?: string; children: number | string }) {
  return (
    <div className="flex min-w-0 flex-col-reverse justify-end border-line max-lg:even:border-l max-lg:even:pl-4 lg:pr-3 lg:[&:not(:first-child)]:border-l lg:[&:not(:first-child)]:pl-6">
      <dt className="flex flex-wrap gap-x-2 text-sm text-fg-2">
        {label}
        {note && <span className="text-muted">{note}</span>}
      </dt>
      <dd className="text-2xl font-semibold leading-snug tracking-[-0.028em] md:text-[28px] md:leading-snug">
        <Roll>{children}</Roll>
      </dd>
    </div>
  );
}

function Line({ name, children }: { name: string; children: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-line py-[9px] [&:not(:last-child)]:border-b">
      <dt className="text-fg-2">{name}</dt>
      <dd className="shrink-0 font-medium">
        <Roll>{children}</Roll>
      </dd>
    </div>
  );
}

function Projects({ items }: { items: AnalyticsOverview["projectProgress"] }) {
  const { t } = useI18n();
  const deleted = useDeletedIds();
  const shown = items.filter((p) => !deleted.has(p.projectId)).sort((a, b) => b.progressPercent - a.progressPercent);
  return (
    <Card>
      <CardTitle>{t("nav.projects")}</CardTitle>
      {shown.length === 0 && <p className="mt-2 text-sm text-fg-2">{t("projects.emptyTitle")}</p>}
      <ul>
        {shown.map((p) => (
          <li key={p.projectId} className="mt-3">
            <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
              <span className="truncate">{p.name}</span>
              <span className="shrink-0 font-medium">
                <Roll>{`${p.progressPercent}%`}</Roll>
              </span>
            </div>
            <Progress value={p.progressPercent} label={t("projects.progressOf", { name: p.name })} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The same days as numbers, one line each, also when the bars show whole weeks. */
function DayTable({ trend, duration }: { trend: AnalyticsOverview["trend"]; duration: (minutes: number) => string }) {
  const { t, dateLocale } = useI18n();
  return (
    <Card className="py-1.5 md:py-1.5">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md text-sm font-medium [&::-webkit-details-marker]:hidden">
          <ChevronRight className="h-4 w-4 shrink-0 text-fg-2 transition-transform duration-200 group-open:rotate-90" aria-hidden />
          {t("analytics.showTable")}
        </summary>
        <table className="mb-2 w-full text-left text-sm">
          <thead className="text-[13px] text-fg-2">
            <tr>
              <th scope="col" className="py-2 font-medium">
                {t("analytics.thDate")}
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                {t("analytics.tasksCompleted")}
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                {t("analytics.focusTime")}
              </th>
            </tr>
          </thead>
          <tbody>
            {trend.map((day) => (
              <tr key={day.date} className="border-t border-line">
                <th scope="row" className="py-2 font-normal first-letter:uppercase">
                  {formatDay(day.date, dateLocale)}
                </th>
                <td className="py-2 text-right tabular-nums">{day.completedTasks}</td>
                <td className="py-2 text-right tabular-nums">{duration(day.focusMinutes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  );
}

function Waiting() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3 md:gap-4">
      <Card className="grid grid-cols-2 gap-5 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="space-y-2">
            <Skeleton className="h-7 w-16" />
            <Skeleton className="h-4 w-24" />
          </span>
        ))}
      </Card>
      <div className="grid gap-3 md:grid-cols-2 md:gap-4">
        {[0, 1].map((i) => (
          <Card key={i}>
            <Skeleton className="h-5 w-40" />
            <Skeleton className="mt-4 h-[180px] rounded-2xl" />
          </Card>
        ))}
      </div>
    </div>
  );
}
