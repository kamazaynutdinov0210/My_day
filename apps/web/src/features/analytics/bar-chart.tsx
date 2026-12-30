"use client";

import { weekdayOfYmd } from "@my-day/types";
import { Card, CardTitle, Tooltip, cn } from "@my-day/ui";
import { Roll } from "@/components/roll";
import { useI18n } from "@/lib/i18n";
import { formatDay, formatDayRange, weekdayName } from "@/lib/time";
import type { Bar } from "./range";

/** Height of the number above a bar and the day below it. */
const TEXT = "46px";

/** One measure per chart. The number stands on each bar, so it needs neither an axis nor a legend. */
export function BarChart({
  title,
  best,
  bars,
  tone,
  picked,
  empty,
  inWords,
}: {
  title: string;
  /** Names the strongest day. */
  best: string | null;
  bars: Bar[];
  tone: "bg-accent" | "bg-tint-info";
  /** The day that the page is about, when the others only stand there for comparison. */
  picked?: string;
  empty: string;
  inWords: (value: number) => string;
}) {
  const { dateLocale } = useI18n();
  const highest = Math.max(0, ...bars.map((bar) => bar.value ?? 0));
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <CardTitle>{title}</CardTitle>
        {best && <p className="text-[13px] text-fg-2">{best}</p>}
      </div>
      {highest === 0 ? (
        <p className="py-6 text-sm text-fg-2">{empty}</p>
      ) : (
        <ul aria-label={title} className="mt-4 flex h-[180px] gap-1 text-[13px] text-fg-2">
          {bars.map(({ from, to, value }, i) => {
            const strong = picked ? from === picked : value === highest;
            const day = from === to ? formatDay(from, dateLocale) : formatDayRange(from, to, dateLocale, { month: "short" });
            return (
              // Bars keep their place, so they glide to their new height when the days change.
              <li key={i} className="flex min-w-0 flex-1 flex-col">
                <Tooltip
                  side={i < bars.length - 1 ? "top" : "top-end"}
                  className="h-full w-full flex-col items-center justify-end"
                  label={value === null ? day : `${day}: ${inWords(value)}`}
                >
                  {value !== null && (
                    <span className={cn("mb-1.5 leading-[18px]", strong && "font-semibold text-fg")}>
                      <Roll>{value}</Roll>
                    </span>
                  )}
                  <span
                    data-grow="y"
                    className={cn(
                      "w-full max-w-[34px] rounded-t-[5px] [transform-origin:50%_100%] [transition:height_0.6s_var(--ease),opacity_0.3s]",
                      value === null ? "bg-track" : tone,
                      picked && !strong && "opacity-40",
                    )}
                    style={{ height: `max(2px, (100% - ${TEXT}) * ${(value ?? 0) / highest})` }}
                  />
                  <span className={cn("mt-1.5 block whitespace-nowrap leading-4 first-letter:uppercase", picked && strong && "font-semibold text-fg")}>
                    {from === to ? weekdayName(weekdayOfYmd(from), dateLocale, "short") : `${Number(from.slice(8))}–${Number(to.slice(8))}`}
                  </span>
                </Tooltip>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
