import type { EntityId, IsoDateTime, Timestamped } from "./common";
import type { HabitLogStatus } from "./enums";
import { zonedDayRange, zonedYmd } from "./time";

// ─────────────────────────────────────────────────────────────────────────
// HABITS
// Mirrors prisma/schema.prisma `Habit` / `HabitLog` (source of truth) and the
// /api/habits contract in docs/API_CONTRACT.md. Derived cell states
// (MISSED / DUE_TODAY / UPCOMING / NOT_SCHEDULED) are computed, never stored.

/** Days of week used by the habit matrix: 0 = Sunday .. 6 = Saturday. */
export type HabitDayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Schedule as a set of weekdays (0 = Sunday .. 6 = Saturday).
 * An empty array means "every day". Mirrors Prisma `Habit.scheduleDays Int[]`.
 */
export type HabitScheduleDays = number[];

export interface Habit extends Timestamped {
  id: EntityId;
  userId: EntityId;
  name: string;
  icon: string;
  color: string;
  scheduleDays: HabitScheduleDays;
  reminderTime: string | null; // "HH:mm" 24h
  position: number;
  startDate: IsoDateTime;
  archivedAt: IsoDateTime | null;
}

export interface HabitLog {
  id: EntityId;
  habitId: EntityId;
  userId: EntityId;
  /** Local calendar day (yyyy-mm-dd) in the user's timezone; date only. */
  date: string;
  status: HabitLogStatus;
  note: string | null;
  completedAt: IsoDateTime | null;
}

/** Displayable cell state derived server-side from schedule/startDate/timezone. */
export type HabitCellStatus = "COMPLETED" | "MISSED" | "DUE_TODAY" | "UPCOMING" | "NOT_SCHEDULED";

export interface HabitMatrixDay {
  /** Local calendar day, yyyy-mm-dd. */
  date: string;
  scheduled: number;
  completed: number;
  completionRate: number | null; // completed / scheduled; null when scheduled === 0
}

export interface HabitCell {
  habitId: EntityId;
  date: string;
  status: HabitCellStatus;
  completed: boolean;
}

export interface HabitDayStats {
  scheduled: number;
  completed: number;
  completionRate: number | null; // completed / scheduled; null when scheduled === 0
}

export interface HabitMonthStats extends HabitDayStats {
  currentStreak: number;
  longestStreak: number;
}

export interface HabitMatrixResponse {
  month: string; // YYYY-MM
  habits: Habit[]; // active habits, ordered by position
  days: HabitMatrixDay[]; // ascending per-day aggregates of the month
  cells: HabitCell[]; // flat habit x day view for the matrix grid
  perHabit: Record<EntityId, HabitMonthStats>;
}

export interface HabitWeeklyBucket {
  /** Inclusive ISO date of bucket start, yyyy-mm-dd. */
  from: string;
  /** Inclusive ISO date of bucket end, yyyy-mm-dd. */
  to: string;
  scheduled: number;
  completed: number;
  completionRate: number | null;
}

export interface HabitDailyPoint {
  date: string;
  scheduled: number;
  completed: number;
  completionRate: number | null;
}

export interface HabitRankEntry {
  habit: Habit;
  stats: HabitMonthStats;
}

export interface HabitStatsResponse {
  month: string;
  /** Overall completion rate for the month (0..1); null when nothing was scheduled. */
  overallCompletionRate: number | null;
  weekly: HabitWeeklyBucket[];
  daily: HabitDailyPoint[];
  topHabits: HabitRankEntry[];
  needsAttention: HabitRankEntry[];
  /** habitId -> { current, longest } */
  streaks: Record<EntityId, { current: number; longest: number }>;
}

export interface CreateHabitInput {
  name: string;
  icon?: string;
  color?: string;
  scheduleDays?: HabitScheduleDays;
  reminderTime?: string | null;
  position?: number;
  startDate?: IsoDateTime;
}

export interface UpdateHabitInput {
  name?: string;
  icon?: string;
  color?: string;
  scheduleDays?: HabitScheduleDays | null;
  reminderTime?: string | null;
  position?: number;
  archivedAt?: IsoDateTime | null;
}

export interface ReorderHabitsInput {
  orderedIds: EntityId[];
}

export interface SetHabitLogInput {
  status: HabitLogStatus;
  note?: string | null;
}

// ─────────────────────────────────────────────────────────────────────────
// Pure habit logic (shared by API + web so the rules are identical everywhere)
// ─────────────────────────────────────────────────────────────────────────

/** Number of days in a 1-based month. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** "YYYY-MM" for a 1-based month. */
export function monthKeyOf(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** Parse "YYYY-MM" into { year, month } (1-based month). Throws on malformed keys. */
export function monthKeyToParts(monthKey: string): { year: number; month: number } {
  const [yearStr, monthStr] = monthKey.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    throw new Error(`Invalid month key: ${monthKey}`);
  }
  return { year, month };
}

/** 0 = Sunday .. 6 = Saturday for a local YYYY-MM-DD string. */
export function weekdayOfYmd(dateYmd: string): number {
  const [y, m, d] = dateYmd.split("-").map(Number);
  const year = y || 1970;
  const month = (m || 1) - 1;
  const day = d || 1;
  return new Date(Date.UTC(year, month, day)).getUTCDay();
}

/** Whether the habit is scheduled on the weekday of `dateYmd` and not before `startDate`. */
export function habitScheduledOn(habit: { scheduleDays: number[]; startDate: Date | string }, dateYmd: string): boolean {
  const scheduled = habit.scheduleDays.length === 0 || habit.scheduleDays.includes(weekdayOfYmd(dateYmd));
  if (!scheduled) return false;
  // NB: String(Date) is NOT ISO ("Thu Dec 10 ...") — normalize Dates first.
  const startRaw = habit.startDate instanceof Date ? habit.startDate.toISOString() : String(habit.startDate);
  const start = startRaw.slice(0, 10);
  return dateYmd >= start;
}

/** Completion rate = completed / scheduled; null when nothing was scheduled. */
export function computeCompletionRate(completed: number, scheduled: number): number | null {
  if (!scheduled) return null;
  return completed / scheduled;
}

export interface HabitDayRecord {
  /** Local calendar day, yyyy-mm-dd. */
  date: string;
  /** Whether the habit was scheduled on this day (after startDate). */
  scheduled: boolean;
  /** Whether the day ended COMPLETED. */
  completed: boolean;
  /** True when the day was explicitly SKIPPED (does not break a streak). */
  skipped: boolean;
}

/**
 * Current & longest streak. Scans days in ascending calendar order.
 * - A scheduled + completed day extends the current run.
 * - A scheduled + skipped day is transparent (does not break the run).
 * - A scheduled + missed day (not completed, not skipped) breaks the run.
 * - A non-scheduled day is transparent (neither breaks nor extends).
 */
export function computeStreaks(days: HabitDayRecord[]): { current: number; longest: number } {
  let current = 0;
  let longest = 0;
  for (const day of days) {
    if (!day.scheduled) continue;
    if (day.completed) {
      current += 1;
    } else if (day.skipped) {
      // Transparent: does not break the streak.
    } else {
      current = 0;
    }
    if (current > longest) longest = current;
  }
  // Current streak ends at the last relevant day (today or earlier).
  return { current, longest };
}

/** "Today" in the user's timezone as YYYY-MM-DD, plus the zoned [from, to) window. */
export function habitTodayYmd(timezone: string, now = new Date()): string {
  return zonedYmd(now.toISOString(), timezone);
}

/** Zoned [from, to) bounds of "today" in the user's timezone (DST-aware). */
export function habitTodayRange(timezone: string, now = new Date()): { from: string; to: string } {
  return zonedDayRange(timezone, now);
}
