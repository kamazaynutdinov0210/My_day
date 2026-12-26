"use client";

import type { HabitStatsResponse } from "@my-day/types";
import { useMemo } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useI18n } from "@/lib/i18n";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";

export function HabitTrendChart({ daily }: { daily: HabitStatsResponse["daily"] }) {
  const { t } = useI18n();
  const reduced = usePrefersReducedMotion();

  const data = useMemo(
    () =>
      daily.map((d) => ({
        date: d.date.slice(5), // mm-dd
        fullDate: d.date,
        rate: d.completionRate === null ? null : Math.round(d.completionRate * 100),
      })),
    [daily],
  );

  return (
    <section className="rounded-lg border border-line bg-card p-4" aria-label={t("habits.trendTitle")}>
      <h2 className="mb-3 text-base font-medium">{t("habits.trendTitle")}</h2>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" />
            <XAxis dataKey="date" tick={{ fontSize: 11, fill: "rgb(var(--muted))" }} stroke="rgb(var(--control))" />
            <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={(v: number) => `${v}%`} tick={{ fontSize: 11, fill: "rgb(var(--muted))" }} stroke="rgb(var(--control))" />
            <Tooltip
              formatter={(value) => (value === null || value === undefined ? "—" : `${value}%`)}
              labelFormatter={(_label, payload) => payload?.[0]?.payload?.fullDate ?? String(_label)}
              contentStyle={{ backgroundColor: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, fontSize: 12 }}
            />
            <Line type="monotone" dataKey="rate" stroke="rgb(var(--accent))" strokeWidth={2} dot={false} connectNulls={false}
              isAnimationActive={!reduced} animationDuration={500} animationEasing="ease-out" />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
