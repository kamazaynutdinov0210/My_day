import { zonedLocalToUtc as sharedZonedLocalToUtc } from '@my-day/types';
import { DEFAULT_LOCALE, MESSAGES, type Locale } from '@/lib/i18n/messages';

// Display/range helpers. Candidates to move into packages/shared (Architect owns it).

export const FALLBACK_TIMEZONE = "Asia/Tashkent";
const _tzValidity = new Map<string, boolean>();

/** Return `tz` when the runtime accepts it, otherwise the safe default. */
export function safeTimezone(tz?: string | null): string {
  if (!tz) return FALLBACK_TIMEZONE;
  const known = _tzValidity.get(tz);
  if (known === true) return tz;
  if (known === false) return FALLBACK_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    _tzValidity.set(tz, true);
    return tz;
  } catch {
    _tzValidity.set(tz, false);
    return FALLBACK_TIMEZONE;
  }
}

// Reuse Intl.DateTimeFormat instances: constructing them is relatively
// expensive and these helpers run on every render of lists/dashboards.
const _fmtCache = new Map<string, Intl.DateTimeFormat>();
function cachedFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const opts = options.timeZone ? { ...options, timeZone: safeTimezone(options.timeZone) } : options;
  const key = locale + "|" + JSON.stringify(opts);
  let fmt = _fmtCache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, opts);
    _fmtCache.set(key, fmt);
  }
  return fmt;
}

/** UTC [from, to) bounds of "today" in the given IANA timezone. */
export function zonedDayRange(tz: string, now = new Date()): { from: string; to: string } {
  const parts = cachedFormat("en-CA", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const year = g("year");
  const month = g("month");
  const day = g("day");

  const start = startOfZonedDay(year, month, day, tz);
  // Advance the calendar date (not a fixed 24h) before resolving the next midnight.
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const end = startOfZonedDay(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), tz);
  return { from: new Date(start).toISOString(), to: new Date(end).toISOString() };
}

/** UTC instant of local midnight for a calendar date in `tz`, DST-aware (two passes). */
function startOfZonedDay(year: number, month: number, day: number, tz: string): number {
  const wall = Date.UTC(year, month - 1, day);
  const first = wall - tzOffsetMs(wall, tz);
  return wall - tzOffsetMs(first, tz);
}

export function minutesOfDay(iso: string, tz: string): number {
  const parts = cachedFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(iso));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return n("hour") * 60 + n("minute");
}

export function formatTime(iso: string, tz: string, locale = "ru-RU"): string {
  return cachedFormat(locale, { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

export function formatDuration(minutes: number, locale: Locale = DEFAULT_LOCALE): string {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  const messages = MESSAGES[locale] ?? MESSAGES[DEFAULT_LOCALE];
  const fill = (template: string, values: Record<string, number>) =>
    template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
  if (h && m) return fill(messages["duration.hm"], { h, m });
  if (h) return fill(messages["duration.h"], { h });
  return fill(messages["duration.m"], { m });
}

/** Offset (wall clock minus UTC) of `tz` at the given instant, in ms. */
function tzOffsetMs(instantMs: number, tz: string): number {
  const parts = cachedFormat("en-CA", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(instantMs));
  const g = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wallAsUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second"));
  return wallAsUtc - Math.floor(instantMs / 1000) * 1000;
}

/** UTC instant of 23:59 on the calendar day `ymd` (YYYY-MM-DD) in `tz`. Used for date-only due dates. */
export function endOfZonedDay(ymd: string, tz: string): string {
  const wall = Date.parse(`${ymd}T23:59:00Z`);
  // Two passes so a DST change between the guess and the real instant is still handled.
  const first = wall - tzOffsetMs(wall, tz);
  return new Date(wall - tzOffsetMs(first, tz)).toISOString();
}

/** Calendar day (YYYY-MM-DD) of an instant in `tz`. */
export function zonedYmd(iso: string, tz: string): string {
  return cachedFormat("en-CA", { timeZone: tz }).format(new Date(iso));
}

export function formatDueDate(iso: string, tz: string, locale = "ru-RU"): string {
  return cachedFormat(locale, { timeZone: tz, day: "numeric", month: "short" }).format(new Date(iso));
}

/**
 * Convert a local datetime string (from <input type="datetime-local">) to UTC ISO string
 * in the given IANA timezone. Handles DST transitions with two-pass correction.
 * Input format: "YYYY-MM-DDTHH:mm" or "YYYY-MM-DDTHH:mm:ss"
 */
export function zonedLocalToUtc(local: string, tz: string): string {
  return sharedZonedLocalToUtc(local, tz).toISOString();
}
