"use client";

import { Ring, cn } from "@my-day/ui";
import { useI18n } from "@/lib/i18n";
import { dayButtonName, weekdayName } from "@/lib/time";
import { useSwipe } from "@/lib/use-swipe";
import { rateOf, type Tally } from "../month";

/** Phones: seven days as rings, each as full as the day was. The picked one is listed under them, a swipe turns the week. */
export function WeekRings({
  days,
  value,
  today,
  tallyOn,
  onPick,
  onTurn,
}: {
  days: string[];
  value: string;
  today: string;
  tallyOn: (day: string) => Tally;
  onPick: (day: string) => void;
  onTurn: (dir: 1 | -1) => void;
}) {
  const { t, dateLocale } = useI18n();
  const swipe = useSwipe(onTurn);
  return (
    <div role="group" aria-label={t("nav.habits")} data-pick="pill" data-rise className="-mx-1 mb-3.5 grid grid-cols-7" {...swipe}>
      {days.map((day, i) => {
        const tally = tallyOn(day);
        return (
          <button
            key={i}
            type="button"
            aria-pressed={day === value}
            aria-current={day === today ? "date" : undefined}
            aria-label={`${dayButtonName(day, dateLocale)}${tally.planned > 0 ? `: ${t("habits.completedCount", { completed: tally.done, scheduled: tally.planned })}` : ""}`}
            onClick={() => onPick(day)}
            className="flex cursor-pointer flex-col-reverse items-center gap-1 rounded-full pb-2 pt-1"
          >
            <span className={cn("text-xs", day === value ? "font-medium text-fg" : "on-scene")}>{weekdayName((i + 1) % 7, dateLocale, "short")}</span>{" "}
            <Ring value={rateOf(tally) ?? 0} size={40} width={5}>
              <span className={cn("text-[13px] font-semibold", day === today && "text-accent-strong")}>{Number(day.slice(8))}</span>
            </Ring>
          </button>
        );
      })}
    </div>
  );
}
