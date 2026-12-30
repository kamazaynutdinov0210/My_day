"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useI18n } from "@/lib/i18n";
import { formatDay } from "@/lib/time";
import { useMedia } from "@/lib/use-media";
import { percent, rateOf, type HabitMonth } from "../month";

const TICK = { fontSize: 12, fill: "rgb(var(--fg-2))" };

/** The line of the trend chart. It stands alone because its chart library is as large as the rest of the page. */
export function TrendPlot({ days }: { days: HabitMonth["days"] }) {
  const { t, dateLocale } = useI18n();
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const data = days.map(({ date, tally }) => ({ date, tally, rate: rateOf(tally) }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="rgb(var(--line))" />
        <XAxis dataKey="date" tickFormatter={(date: string) => String(Number(date.slice(8)))} tick={TICK} tickLine={false} axisLine={false} interval="equidistantPreserveStart" minTickGap={18} tickMargin={6} />
        <YAxis domain={[0, 1]} ticks={[0, 0.5, 1]} tickFormatter={percent} tick={TICK} tickLine={false} axisLine={false} width={44} />
        <Tooltip
          isAnimationActive={!still}
          cursor={{ stroke: "rgb(var(--control))", strokeWidth: 1 }}
          content={({ active, payload }) => {
            const point = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
            if (!point || point.rate === null) return null;
            return (
              <div className="rounded-[10px] border border-line bg-card px-2.5 py-1.5 text-xs text-fg-2 shadow-pop">
                <p className="text-sm font-semibold text-fg">{percent(point.rate)}</p>
                <p>{formatDay(point.date, dateLocale)}</p>
                <p>{t("habits.completedCount", { completed: point.tally.done, scheduled: point.tally.planned })}</p>
              </div>
            );
          }}
        />
        <Area
          type="monotone"
          dataKey="rate"
          connectNulls
          stroke="rgb(var(--accent-strong))"
          strokeWidth={2}
          fill="rgb(var(--accent))"
          fillOpacity={0.12}
          activeDot={{ r: 4, stroke: "rgb(var(--card))", strokeWidth: 2, fill: "rgb(var(--accent-strong))" }}
          isAnimationActive={!still}
          animationDuration={700}
          animationEasing="ease-out"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
