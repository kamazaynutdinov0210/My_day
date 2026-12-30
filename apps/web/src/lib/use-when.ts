"use client";

import { useI18n } from "@/lib/i18n";
import { FALLBACK_TIMEZONE, formatDay, formatTime, zonedYmd } from "@/lib/time";
import { useMedia } from "@/lib/use-media";
import { useNow } from "@/lib/use-now";
import { useMe } from "@/lib/use-session";

const DAY = 86_400_000;
const NEAR = { [-1]: "calendar.yesterday", 0: "calendar.today", 1: "add.tomorrow" } as const;

/**
 * Says when something was or will be: "Today, 2:00 PM", otherwise "Monday, December 28, 12:00 PM", and on phones
 * "Mon, Dec 28, 12:00 PM". Another year is named too.
 */
export function useWhen(): (iso: string) => string {
  const { t, dateLocale } = useI18n();
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const today = zonedYmd(useNow().toISOString(), tz);
  const length = useMedia("(max-width: 767px)") ? "short" : "long";
  return (iso) => {
    const day = zonedYmd(iso, tz);
    const near = NEAR[((Date.parse(day) - Date.parse(today)) / DAY) as keyof typeof NEAR];
    const year = day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric";
    const name = near ? t(near) : formatDay(day, dateLocale, { weekday: length, day: "numeric", month: length, year });
    return `${name.charAt(0).toLocaleUpperCase(dateLocale)}${name.slice(1)}, ${formatTime(iso, tz, dateLocale)}`;
  };
}
