"use client";

import type { HabitStatsResponse } from "@my-day/types";
import { useCountUp } from "@/lib/use-count-up";
import { useI18n } from "@/lib/i18n";

function RingGauge({ value, label, sub }: { value: number | null; label: string; sub?: string }) {
  const pct = value === null ? 0 : Math.round(value * 100);
  const shown = useCountUp(pct, 800);
  const r = 26;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - shown / 100);
  return (
    <div className="flex items-center gap-3">
      <div className="relative h-16 w-16 shrink-0" role="img" aria-label={`${label}: ${value === null ? "—" : `${pct}%`}`}>
        <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
          <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-line/40" />
          <circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className="stroke-accent transition-[stroke-dashoffset] duration-[var(--t-base)] ease-[var(--ease)] motion-reduce:transition-none"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold font-mono tabular-nums">
          {value === null ? "—" : `${shown}%`}
        </span>
      </div>
      <div>
        <p className="text-sm font-medium">{label}</p>
        {sub && <p className="text-xs text-muted">{sub}</p>}
      </div>
    </div>
  );
}

function WeeklyBars({ weekly }: { weekly: HabitStatsResponse["weekly"] }) {
  const { t } = useI18n();
  if (weekly.length === 0) return <p className="text-sm text-muted">—</p>;
  const max = Math.max(...weekly.map((w) => w.completionRate ?? 0), 0.01);
  return (
    <div>
      <div className="flex h-16 items-end gap-1.5" role="img" aria-label={t("habits.weekBars")}>
        {weekly.map((w, i) => {
          const h = ((w.completionRate ?? 0) / max) * 100;
          return (
            <div key={`${w.from}-${i}`} className="flex flex-1 flex-col items-center gap-1">
              <div
                className="bar-grow w-full rounded-t bg-accent/80"
                style={{ height: `${Math.max(h, 4)}%`, minHeight: 4, animationDelay: `${Math.min(i, 8) * 40}ms` }}
                title={w.completionRate === null ? "—" : `${Math.round(w.completionRate * 100)}%`}
              />
              <span className="text-[10px] font-mono tabular-nums text-muted">
                {w.completionRate === null ? "—" : `${Math.round(w.completionRate * 100)}%`}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function HabitSummaryRow({ stats, today }: { stats: HabitStatsResponse; today: string }) {
  const { t } = useI18n();
  const bestStreak = Math.max(0, ...Object.values(stats.streaks).map((s) => s.longest));
  // `daily` covers the whole month, future days included; other months do not contain today.
  const todayRate = stats.daily.find((d) => d.date === today)?.completionRate ?? null;

  const scheduledTotal = stats.weekly.reduce((s, w) => s + w.scheduled, 0);
  const completedTotal = stats.weekly.reduce((s, w) => s + w.completed, 0);

  return (
    <section className="grid gap-4 md:grid-cols-3" aria-label={t("habits.monthOverall")}>
      <div className="rounded-lg border border-line bg-card p-4">
        <RingGauge
          value={stats.overallCompletionRate}
          label={t("habits.monthOverall")}
          sub={t("habits.completedCount", { completed: completedTotal, scheduled: scheduledTotal })}
        />
      </div>
      <div className="rounded-lg border border-line bg-card p-4">
        <p className="mb-2 text-sm font-medium">{t("habits.weekBars")}</p>
        <WeeklyBars weekly={stats.weekly} />
      </div>
      <div className="rounded-lg border border-line bg-card p-4">
        <RingGauge
          value={todayRate}
          label={t("habits.bestStreak")}
          sub={`${bestStreak} ${t("habits.daysShort")} · ${t("habits.today")}: ${todayRate === null ? "—" : `${Math.round(todayRate * 100)}%`}`}
        />
      </div>
    </section>
  );
}
