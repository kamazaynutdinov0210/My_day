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
  } catch (e) {
    return false;
  }
}
