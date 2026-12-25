"use client";

import type { AnalyticsRangePreset } from "@my-day/types";
import { Button, Card, CardContent, Progress, Skeleton, StateMessage, cn } from "@my-day/ui";
import { useQuery } from "@tanstack/react-query";
import { CircleCheck, Repeat, TriangleAlert, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { formatDate } from "@/lib/time";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";

const PRESETS: AnalyticsRangePreset[] = ["today", "yesterday", "this_week", "last_week", "this_month", "last_month"];

const tooltipStyle = {
  backgroundColor: "rgb(var(--raised))",
  border: "1px solid rgb(var(--line))",
  borderRadius: 8,
  fontSize: 12,
  color: "rgb(var(--fg))",
} as const;

export default function AnalyticsPage() {
  const { t, dateLocale } = useI18n();
  const reducedMotion = usePrefersReducedMotion();
  const [preset, setPreset] = useState<AnalyticsRangePreset>("this_week");
  const overview = useQuery({
    queryKey: ["analytics-overview", preset],
    queryFn: () => api.analytics.overview({ preset }),
  });

  const trend = useMemo(
    () =>
      (overview.data?.trend ?? []).map((d) => ({
        date: d.date,
        label: d.date.slice(5),
        completedTasks: d.completedTasks,
        focusMinutes: d.focusMinutes,
      })),
    [overview.data],
  );

  const bestDay = useMemo(
    () => trend.reduce<(typeof trend)[number] | null>((best, d) => (!best || d.completedTasks > best.completedTasks ? d : best), null),
    [trend],
  );

  const data = overview.data;
  const stats = data
    ? [
        { label: t("analytics.tasksCompleted"), value: data.tasksCompleted, icon: CircleCheck, tone: "text-good" },
        {
          label: t("dashboard.statOverdue"),
          value: data.tasksOverdue,
          icon: TriangleAlert,
          tone: data.tasksOverdue > 0 ? "text-bad" : "text-muted",
        },
        { label: t("analytics.completionRate"), value: `${Math.round(data.completionRate * 100)}%`, icon: TrendingUp, tone: "text-accent-strong" },
        { label: t("analytics.focusTime"), value: t("analytics.minutesValue", { count: data.focusMinutes }), icon: Repeat, tone: "text-accent-strong" },
      ]
    : [];

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t("nav.analytics")}</h1>
          <p className="mt-1 text-sm text-muted">
            {data
              ? t("analytics.range", {
                  range: `${formatDate(data.range.from, dateLocale)} – ${formatDate(data.range.to, dateLocale)}`,
                })
              : t("analytics.subtitleEmpty")}
          </p>
        </div>
        <div role="group" aria-label={t("analytics.timeRangeLabel")} className="flex flex-wrap gap-1 rounded-lg border border-line bg-card p-1">
          {PRESETS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={preset === value}
              onClick={() => setPreset(value)}
              className={cn(
                "cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                preset === value ? "bg-btn text-btn-fg" : "text-muted hover:bg-hover hover:text-fg",
              )}
            >
              {t(`analytics.preset.${value}` as MessageKey)}
            </button>
          ))}
        </div>
      </header>

      {overview.isPending && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      )}

      {overview.isError && (
        <StateMessage
          tone="error"
          title={t("analytics.loadFailed")}
          hint={overview.error.message}
          action={
            <Button variant="outline" size="sm" onClick={() => overview.refetch()}>
              {t("common.retry")}
            </Button>
          }
        />
      )}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {stats.map((s) => (
              <Card key={s.label}>
                <CardContent className="pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium tracking-wide text-muted uppercase">{s.label}</p>
                    <s.icon className={cn("h-4 w-4 shrink-0", s.tone)} aria-hidden />
                  </div>
                  <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums">{s.value}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardContent className="pt-5">
              <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-medium">{t("analytics.dailyTrend")}</h2>
                {bestDay && bestDay.completedTasks > 0 && trend.length >= 2 && (
                  <p className="text-xs text-muted">
                    {t("analytics.bestDay", { date: bestDay.date, count: bestDay.completedTasks })}
                  </p>
                )}
              </div>
              {trend.length < 2 ? (
                <p className="py-8 text-center text-sm text-muted">{t("analytics.notEnoughData")}</p>
              ) : (
                <>
                  <div
                    className="h-64 w-full"
                    role="img"
                    aria-label={t("analytics.chartLabel", {
                      date: bestDay?.date ?? "",
                      count: bestDay?.completedTasks ?? 0,
                    })}
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      {/* The wrapper is role="img" with a summary label, so the SVG must not
                          be a separate (unnamed) focus stop inside it. */}
                      <LineChart data={trend} margin={{ top: 8, right: 4, bottom: 0, left: -16 }} accessibilityLayer={false}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: "rgb(var(--muted))" }} stroke="rgb(var(--control))" />
                        <YAxis yAxisId="tasks" tick={{ fontSize: 11, fill: "rgb(var(--muted))" }} stroke="rgb(var(--control))" allowDecimals={false} />
                        <YAxis yAxisId="focus" orientation="right" tick={{ fontSize: 11, fill: "rgb(var(--muted))" }} stroke="rgb(var(--control))" />
                        <Tooltip
                          contentStyle={tooltipStyle}
                          labelFormatter={(_label, payload) => payload?.[0]?.payload?.date ?? String(_label)}
                        />
                        <Line
                          yAxisId="tasks"
                          type="monotone"
                          dataKey="completedTasks"
                          name={t("analytics.seriesTasks")}
                          stroke="rgb(var(--accent))"
                          strokeWidth={2}
                          dot={false}
                          isAnimationActive={!reducedMotion}
                          animationDuration={500}
                          animationEasing="ease-out"
                        />
                        <Line
                          yAxisId="focus"
                          type="monotone"
                          dataKey="focusMinutes"
                          name={t("analytics.seriesFocus")}
                          stroke="rgb(var(--good))"
                          strokeWidth={2}
                          strokeDasharray="6 3"
                          dot={false}
                          isAnimationActive={!reducedMotion}
                          animationDuration={500}
                          animationEasing="ease-out"
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted">
                    <span className="flex items-center gap-1.5">
                      <span className="h-0.5 w-5 rounded bg-accent" aria-hidden /> {t("analytics.legendTasks")}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-0.5 w-5 bg-[repeating-linear-gradient(90deg,rgb(var(--good))_0_6px,transparent_6px_9px)]" aria-hidden /> {t("analytics.legendFocus")}
                    </span>
                  </div>
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-medium text-accent-strong">{t("analytics.showTable")}</summary>
                    <div className="mt-2 overflow-x-auto">
                      <table className="min-w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-line text-muted">
                            <th scope="col" className="px-2 py-1.5 font-medium">{t("analytics.thDate")}</th>
                            <th scope="col" className="px-2 py-1.5 font-medium">{t("analytics.seriesTasks")}</th>
                            <th scope="col" className="px-2 py-1.5 font-medium">{t("analytics.seriesFocus")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {trend.map((d) => (
                            <tr key={d.date} className="border-b border-line">
                              <td className="px-2 py-1.5 font-mono tabular-nums">{d.date}</td>
                              <td className="px-2 py-1.5 font-mono tabular-nums">{d.completedTasks}</td>
                              <td className="px-2 py-1.5 font-mono tabular-nums">{d.focusMinutes}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardContent className="pt-5">
                <h2 className="mb-3 text-base font-medium">{t("analytics.timeBreakdown")}</h2>
                <dl className="space-y-2 text-sm">
                  {[
                    [t("analytics.scheduled"), t("analytics.minutesValue", { count: data.scheduledMinutes })],
                    [t("analytics.focus"), t("analytics.minutesValue", { count: data.focusMinutes })],
                    [t("analytics.meetings"), t("analytics.minutesValue", { count: data.meetingMinutes })],
                    [t("analytics.habitsToday"), t("analytics.habitsOfActive", { done: data.habitsCompletedToday, total: data.habitsActive })],
                    [
                      t("analytics.habitRate"),
                      data.habitCompletionRate === null ? "—" : `${Math.round(data.habitCompletionRate * 100)}%`,
                    ],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between gap-3 border-b border-line pb-2 last:border-0 last:pb-0">
                      <dt className="text-muted">{label}</dt>
                      <dd className="font-medium font-mono tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-5">
                <h2 className="mb-3 text-base font-medium">{t("analytics.projectProgress")}</h2>
                {data.projectProgress.length === 0 ? (
                  <p className="text-sm text-muted">{t("analytics.noProjects")}</p>
                ) : (
                  <div className="space-y-3">
                    {data.projectProgress.map((p) => (
                      <div key={p.projectId}>
                        <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                          <span className="truncate text-muted">{p.name}</span>
                          <span className="shrink-0 font-medium font-mono tabular-nums">{p.progressPercent}%</span>
                        </div>
                        <Progress value={p.progressPercent} label={t("projects.progressOf", { name: p.name })} />
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
