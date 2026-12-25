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
  return formatDate(iso, locale, { timeZone: tz, day: "numeric", month: "short" });
}

/**
 * Convert a local datetime string (from <input type="datetime-local">) to UTC ISO string
 * in the given IANA timezone. Handles DST transitions with two-pass correction.
 * Input format: "YYYY-MM-DDTHH:mm" or "YYYY-MM-DDTHH:mm:ss"
 */
export function zonedLocalToUtc(local: string, tz: string): string {
  return sharedZonedLocalToUtc(local, tz).toISOString();
}

/** ISO instant to the value of an <input type="datetime-local"> in the user's timezone. */
export function toZonedLocal(iso: string, tz: string): string {
  const minutes = minutesOfDay(iso, tz);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${zonedYmd(iso, tz)}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/**
 * Chromium (browsers and the desktop app) accepts "uz" but has no Uzbek names: it
 * returns "M12" for December and English weekdays. So the names are listed here;
 * weekdays start on Sunday.
 */
const UZ_WEEKDAYS = {
  narrow: ["Y", "D", "S", "C", "P", "J", "S"],
  short: ["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"],
  long: ["yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba"],
};

const UZ_MONTHS = {
  short: ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"],
  long: ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"],
};

/** Uzbek patterns: "juma, 25-dekabr", "25-dek, 2026, 17:08", "dekabr, 2026", "25/12/2026". */
function formatUzbek(date: Date, options: Intl.DateTimeFormatOptions): string {
  const numbers = new Map(
    cachedFormat("en-GB", {
      timeZone: options.timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const get = (type: Intl.DateTimeFormatPartTypes) => numbers.get(type) ?? "";
  const o: Intl.DateTimeFormatOptions = options.dateStyle ? { ...options, day: "numeric", month: "short", year: "numeric" } : options;
  if (!o.month) return `${get("day")}/${get("month")}/${get("year")}`;

  const month = UZ_MONTHS[o.month === "long" ? "long" : "short"][Number(get("month")) - 1];
  const weekday = new Date(Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day")))).getUTCDay();
  return [
    o.weekday && UZ_WEEKDAYS[o.weekday][weekday],
    o.day ? `${Number(get("day"))}-${month}` : month,
    o.year && get("year"),
    (o.timeStyle ?? o.hour) && `${get("hour")}:${get("minute")}`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The one way to show a date. `new Intl.DateTimeFormat(dateLocale)` is wrong for Uzbek in browsers. */
export function formatDate(value: string | Date, locale: string, options: Intl.DateTimeFormatOptions = {}): string {
  const date = new Date(value);
  return locale.startsWith("uz") ? formatUzbek(date, options) : cachedFormat(locale, options).format(date);
}

/** Localized weekday name; `weekday` is 0 (Sunday) to 6 (Saturday). */
export function weekdayName(weekday: number, locale: string, style: "narrow" | "short" | "long" = "narrow"): string {
  if (locale.startsWith("uz")) return UZ_WEEKDAYS[style][weekday] ?? "";
  // 2024-01-07 was a Sunday.
  return cachedFormat(locale, { timeZone: "UTC", weekday: style }).format(new Date(Date.UTC(2024, 0, 7 + weekday)));
}

/** Milliseconds of the entries that fall inside [from, to); a running entry counts up to `now`. */
export function trackedMsWithin(
  entries: { startedAt: string; endedAt: string | null }[],
  range: { from: string; to: string },
  now = Date.now(),
): number {
  const from = Date.parse(range.from);
  const to = Date.parse(range.to);
  return entries.reduce((sum, e) => {
    const start = Math.max(from, Date.parse(e.startedAt));
    const end = Math.min(to, e.endedAt ? Date.parse(e.endedAt) : now);
    return sum + Math.max(0, end - start);
  }, 0);
}
