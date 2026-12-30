"use client";

import { cn } from "@my-day/ui";
import { useI18n } from "@/lib/i18n";
import { dayButtonName, weekdayName } from "@/lib/time";
import { useSwipe } from "@/lib/use-swipe";

/** Phones: the week as seven large keys above the hours. A swipe turns to the next or the previous week. */
export function WeekStrip({
  days,
  value,
  today,
  countOf,
  onPick,
  onTurn,
}: {
  days: string[];
  value: string;
  today: string;
  countOf: (day: string) => number;
  onPick: (day: string) => void;
  onTurn: (dir: 1 | -1) => void;
}) {
  const { t, dateLocale } = useI18n();
  const swipe = useSwipe(onTurn);
  return (
    <div role="group" aria-label={t("calendar.viewDay")} data-pick="solid" data-rise className="grid grid-cols-7" {...swipe}>
      {days.map((day, i) => {
        const count = countOf(day);
        return (
          <button
            key={i}
            type="button"
            aria-pressed={day === value}
            aria-current={day === today ? "date" : undefined}
            aria-label={`${dayButtonName(day, dateLocale)}${count > 0 ? `, ${t("calendar.count", { count })}` : ""}`}
            onClick={() => onPick(day)}
            className="group flex h-[62px] cursor-pointer flex-col items-center justify-center rounded-2xl transition-colors duration-200 aria-pressed:text-btn-fg"
          >
            <span className={cn("text-xs", day !== value && "on-scene")}>{weekdayName((i + 1) % 7, dateLocale, "short")}</span>{" "}
            <span className={cn("mt-px text-[17px] font-medium leading-6", day === today && day !== value && "text-accent-strong")}>{Number(day.slice(8))}</span>
            <span aria-hidden className={cn("h-1 w-1 rounded-full", day === value ? "bg-btn-fg" : "bg-accent", count === 0 && "opacity-0")} />
          </button>
        );
      })}
    </div>
  );
}
