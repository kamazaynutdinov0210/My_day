/**
 * Recurrence expansion for calendar series (V2-08).
 *
 * The schema stores `recurrenceFreq` (NONE/DAILY/WEEKLY/MONTHLY/YEARLY/CUSTOM)
 * and an optional RFC 5545-style `recurrenceRule` RRULE string. Expansion is
 * done in the EVENT's timezone wall clock so a 09:00 weekly standup stays at
 * 09:00 local across DST transitions. Supported RRULE parts: FREQ, INTERVAL,
 * COUNT, UNTIL (BYxxx parts are ignored by design — the UI never emits them).
 */

export type RecurrenceFreq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface RecurrenceConfig {
  freq: RecurrenceFreq;
  interval: number;
  count: number | null;
  until: Date | null;
}

export interface SeriesLike {
  startAt: Date;
  endAt: Date;
  timezone: string;
  recurrenceFreq: string;
  recurrenceRule: string | null;
}

const MAX_OCCURRENCES = 1000;

function parseUntil(raw: string): Date | null {
  const value = raw.trim();
  // RRULE UNTIL: 20261231T235959Z or 20261231 (date only, treated as UTC midnight)
  const basic = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(value);
  if (basic) {
    const [, y, mo, d, h = '0', mi = '0', s = '0'] = basic;
    return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s));
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Parse freq+RRULE into a config, or null for non-recurring series. */
export function parseRecurrence(freq: string, rule: string | null): RecurrenceConfig | null {
  const parts = new Map<string, string>();
  if (rule) {
    for (const segment of rule.split(';')) {
      const eq = segment.indexOf('=');
      if (eq > 0) parts.set(segment.slice(0, eq).trim().toUpperCase(), segment.slice(eq + 1).trim());
    }
  }
  const freqRaw = (parts.get('FREQ') ?? freq).toUpperCase();
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freqRaw)) return null;

  const intervalRaw = Number.parseInt(parts.get('INTERVAL') ?? '1', 10);
  const interval = Number.isFinite(intervalRaw) && intervalRaw > 0 ? Math.min(intervalRaw, 366) : 1;
  const countRaw = parts.get('COUNT') ? Number.parseInt(parts.get('COUNT') as string, 10) : NaN;
  const count = Number.isFinite(countRaw) && countRaw > 0 ? countRaw : null;
  const until = parts.get('UNTIL') ? parseUntil(parts.get('UNTIL') as string) : null;

  return { freq: freqRaw as RecurrenceFreq, interval, count, until };
}

export function isRecurring(series: SeriesLike): boolean {
  return parseRecurrence(series.recurrenceFreq, series.recurrenceRule) !== null;
}

// ─── Timezone wall-clock helpers ────────────────────────────────────────────

export interface WallParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let fmt = formatters.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(tz, fmt);
  }
  return fmt;
}

export function wallParts(instant: Date, tz: string): WallParts {
  const parts = formatter(tz).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
    second: get('second'),
  };
}

function tzOffsetMs(instantMs: number, tz: string): number {
  const w = wallParts(new Date(instantMs), tz);
  const wallAsUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return wallAsUtc - Math.floor(instantMs / 1000) * 1000;
}

export function wallToUtc(wall: WallParts, tz: string): Date {
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  const first = asUtc - tzOffsetMs(asUtc, tz);
  return new Date(asUtc - tzOffsetMs(first, tz));
}

function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** Advance wall-clock parts by `periods` units of freq (day clamped for MONTHLY/YEARLY). */
function addPeriods(wall: WallParts, freq: RecurrenceFreq, periods: number): WallParts {
  if (freq === 'DAILY') {
    const d = new Date(Date.UTC(wall.year, wall.month - 1, wall.day + periods));
    return { ...wall, year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
  }
  if (freq === 'WEEKLY') {
    const d = new Date(Date.UTC(wall.year, wall.month - 1, wall.day + periods * 7));
    return { ...wall, year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
  }
  if (freq === 'MONTHLY') {
    const total = wall.year * 12 + (wall.month - 1) + periods;
    const year = Math.floor(total / 12);
    const month = (total % 12) + 1;
    return { ...wall, year, month, day: Math.min(wall.day, daysInMonth(year, month)) };
  }
  // YEARLY
  const year = wall.year + periods;
  return { ...wall, year, day: Math.min(wall.day, daysInMonth(year, wall.month)) };
}

// ─── Expansion ──────────────────────────────────────────────────────────────

/** Yield occurrence start instants of a series, honoring COUNT/UNTIL, capped. */
export function* occurrenceStarts(series: SeriesLike, config: RecurrenceConfig, max = MAX_OCCURRENCES) {
  const startWall = wallParts(series.startAt, series.timezone);
  let produced = 0;
  for (let k = 0; k < max; k += 1) {
    if (config.count !== null && k >= config.count) break;
    const start = wallToUtc(addPeriods(startWall, config.freq, k * config.interval), series.timezone);
    if (config.until && start.getTime() > config.until.getTime()) break;
    yield start;
    produced += 1;
  }
  void produced;
}

/**
 * Occurrences of the series overlapping [windowFrom, windowTo).
 * `forceStarts` (moved-occurrence originals) are always included when they
 * are genuine occurrences, even if the override moved them out of window.
 */
export function expandOccurrences(
  series: SeriesLike,
  windowFrom: Date,
  windowTo: Date,
  forceStarts: Date[] = [],
): { startAt: Date; endAt: Date }[] {
  const config = parseRecurrence(series.recurrenceFreq, series.recurrenceRule);
  if (!config) {
    return series.startAt < windowTo && series.endAt > windowFrom
      ? [{ startAt: series.startAt, endAt: series.endAt }]
      : [];
  }

  const durationMs = series.endAt.getTime() - series.startAt.getTime();
  const forceTimes = new Set(forceStarts.map((d) => d.getTime()));
  const results: { startAt: Date; endAt: Date }[] = [];

  for (const start of occurrenceStarts(series, config)) {
    const end = new Date(start.getTime() + durationMs);
    const inWindow = start < windowTo && end > windowFrom;
    if (!inWindow && !forceTimes.has(start.getTime())) {
      if (start >= windowTo && forceTimes.size === 0) break;
      if (start >= windowTo && [...forceTimes].every((t) => t < start.getTime())) break;
      continue;
    }
    results.push({ startAt: start, endAt: end });
  }
  return results;
}

/**
 * Where each exception of a series belongs after the series itself moved.
 * Exceptions are stored under the occurrence's original start, so changing the
 * series time would silently detach them (skipped days would come back).
 * An exception stays on its own calendar day when the moved series still has
 * an occurrence there; otherwise it follows its position in the series
 * (every Monday becoming every Tuesday). Unmatched ones keep their old start.
 */
export function remapOccurrenceStarts(before: SeriesLike, after: SeriesLike, starts: Date[]): Date[] {
  const beforeConfig = parseRecurrence(before.recurrenceFreq, before.recurrenceRule);
  const afterConfig = parseRecurrence(after.recurrenceFreq, after.recurrenceRule);
  if (!beforeConfig || !afterConfig) return starts;

  const dayOf = (instant: Date, tz: string) => {
    const w = wallParts(instant, tz);
    return `${w.year}-${w.month}-${w.day}`;
  };
  const oldIndex = new Map([...occurrenceStarts(before, beforeConfig)].map((d, i) => [d.getTime(), i]));
  const moved = [...occurrenceStarts(after, afterConfig)];
  const movedByDay = new Map(moved.map((d) => [dayOf(d, after.timezone), d]));
  const sameRule = beforeConfig.freq === afterConfig.freq && beforeConfig.interval === afterConfig.interval;

  const next = starts.map((start) => {
    const index = oldIndex.get(start.getTime());
    if (index === undefined) return start;
    return movedByDay.get(dayOf(start, before.timezone)) ?? (sameRule ? moved[index] : undefined) ?? start;
  });
  // Two exceptions can never share a start; keep the stored ones rather than lose any.
  return new Set(next.map((d) => d.getTime())).size === next.length ? next : starts;
}

/** True when `instant` is the start of an actual occurrence of the series. */
export function isOccurrenceStart(series: SeriesLike, instant: Date): boolean {
  const config = parseRecurrence(series.recurrenceFreq, series.recurrenceRule);
  if (!config) return series.startAt.getTime() === instant.getTime();
  for (const start of occurrenceStarts(series, config)) {
    if (start.getTime() === instant.getTime()) return true;
    if (start.getTime() > instant.getTime()) return false;
  }
  return false;
}
