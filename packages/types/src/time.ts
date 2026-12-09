/**
 * Centralized timezone handling for the My Day Personal Productivity OS.
 * Used for reliable DST-aware conversions between UTC and User local time.
 */

/**
 * Converts a local time string (e.g. from a <input type="datetime-local">)
 * to a UTC Date object, respecting the provided IANA timezone and handle DST transitions.
 *
 * DST Correction Logic:
 * In a "Spring Forward" transition, some local times don't exist (e.g. 02:30).
 * In a "Fall Back" transition, some local times happen twice (e.g. 01:30).
 * This function uses a two-pass approach to ensure the returned UTC time
 * maps back to the intended local time in the user's zone.
 */
export function zonedLocalToUtc(localDateTimeStr: string, timezone: string): Date {
  // 1. Initial parse as local time in the specified zone
  const date = new Date(localDateTimeStr);
  if (isNaN(date.getTime())) return date;

  // 2. Format it back to local time in the target timezone to check the offset
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const partMap = new Map(parts.map((p) => [p.type, p.value]));

  const formatted = `${partMap.get("year")}-${partMap.get("month")}-${partMap.get("day")}T${partMap.get("hour")}:${partMap.get("minute")}:${partMap.get("second")}`;

  // 3. Calculate difference between local parsing and target zone
  const diff = new Date(localDateTimeStr).getTime() - new Date(formatted).getTime();

  return new Date(date.getTime() + diff);
}

/**
 * Validates if a string is a valid IANA timezone name.
 */
export function isValidIanaTimezone(timezone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/** Offset (wall clock minus UTC) of `tz` at the given instant, in ms. */
function tzOffsetMs(instantMs: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(instantMs));
  const g = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wallAsUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'));
  return wallAsUtc - Math.floor(instantMs / 1000) * 1000;
}

/** UTC instant of local midnight for a calendar date in `tz`, DST-aware (two passes). */
function startOfZonedDay(year: number, month: number, day: number, tz: string): number {
  const wall = Date.UTC(year, month - 1, day);
  const first = wall - tzOffsetMs(wall, tz);
  return wall - tzOffsetMs(first, tz);
}

/**
 * UTC [from, to) bounds of "today" in the given IANA timezone.
 * The end is the next local midnight, so DST days are 23 or 25 hours long
 * instead of always being forced to 24.
 */
export function zonedDayRange(tz: string, now = new Date()): { from: string; to: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const year = g('year');
  const month = g('month');
  const day = g('day');

  const start = startOfZonedDay(year, month, day, tz);
  // Advance the calendar date (not a fixed 24h) before resolving the next midnight.
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const end = startOfZonedDay(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), tz);
  return { from: new Date(start).toISOString(), to: new Date(end).toISOString() };
}

/** Calendar day (YYYY-MM-DD) of an instant in `tz`. */
export function zonedYmd(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(iso));
}

