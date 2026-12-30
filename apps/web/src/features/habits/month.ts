import { weekdayOfYmd, type Habit, type HabitCell, type HabitMatrixResponse } from "@my-day/types";
import { formatDay } from "@/lib/time";

/** Days that were planned up to today, and how many of them were done. A day done without a plan counts as both. */
export interface Tally {
  planned: number;
  done: number;
}

export interface HabitLine {
  habit: Habit;
  cells: HabitCell[];
  tally: Tally;
  streak: number;
  longest: number;
}

export interface HabitMonth {
  lines: HabitLine[];
  days: { date: string; tally: Tally }[];
  /** Monday to Sunday, cut off at the ends of the month. */
  weeks: { from: string; to: string; tally: Tally }[];
  total: Tally;
}

/** A habit from this share of its days upwards is going well; below it needs attention. */
export const GOOD_RATE = 0.7;
const LISTED = 5;

const isDone = (cell: HabitCell) => cell.completed;
const counts = (cell: HabitCell) => cell.completed || (cell.status !== "NOT_SCHEDULED" && cell.status !== "UPCOMING");

export const tallyOf = (cells: HabitCell[]): Tally => ({ planned: cells.filter(counts).length, done: cells.filter(isDone).length });

/** 0 to 1, or null when there was nothing to do. */
export const rateOf = ({ planned, done }: Tally) => (planned === 0 ? null : done / planned);

export const percent = (rate: number) => `${Math.round(rate * 100)}%`;

/** Everything the page says about a month comes from the same days, so its numbers always agree and move together. */
export function readMonth(matrix: HabitMatrixResponse, hidden: ReadonlySet<string>): HabitMonth {
  const cells = matrix.cells.filter((cell) => !hidden.has(cell.habitId));
  const lines = matrix.habits
    .filter((habit) => !hidden.has(habit.id))
    .map((habit) => {
      const own = cells.filter((cell) => cell.habitId === habit.id);
      const { currentStreak = 0, longestStreak = 0 } = matrix.perHabit[habit.id] ?? {};
      return { habit, cells: own, tally: tallyOf(own), streak: currentStreak, longest: longestStreak };
    });
  const days = matrix.days.map(({ date }) => ({ date, tally: tallyOf(cells.filter((cell) => cell.date === date)) }));

  const weeks: HabitMonth["weeks"] = [];
  for (const { date, tally } of days) {
    if (weeks.length === 0 || weekdayOfYmd(date) === 1) weeks.push({ from: date, to: date, tally: { planned: 0, done: 0 } });
    const week = weeks[weeks.length - 1]!;
    week.to = date;
    week.tally.planned += tally.planned;
    week.tally.done += tally.done;
  }
  return { lines, days, weeks, total: tallyOf(cells) };
}

/** The strongest habits, and those that are done too seldom with the weakest first. */
export function rank(lines: HabitLine[]): { top: HabitLine[]; attention: HabitLine[] } {
  const rate = (line: HabitLine) => rateOf(line.tally) ?? 0;
  const ranked = lines.filter((line) => line.tally.planned > 0).sort((a, b) => rate(b) - rate(a) || b.tally.done - a.tally.done);
  return {
    top: ranked.filter((line) => rate(line) >= GOOD_RATE).slice(0, LISTED),
    attention: ranked.filter((line) => rate(line) < GOOD_RATE).reverse().slice(0, LISTED),
  };
}

/** How one day of a habit is drawn: joined to the day before and after, or a thin line over a free day inside a streak. */
export interface DayLink {
  left: boolean;
  right: boolean;
  bridge: boolean;
}

export function linksOf(cells: HabitCell[]): DayLink[] {
  const free = (cell: HabitCell) => cell.status === "NOT_SCHEDULED" && !cell.completed;
  return cells.map((cell, i) => ({
    left: cell.completed && cells[i - 1]?.completed === true,
    right: cell.completed && cells[i + 1]?.completed === true,
    bridge: free(cell) && cells.slice(0, i).reverse().find((c) => !free(c))?.completed === true && cells.slice(i).find((c) => !free(c))?.completed === true,
  }));
}

/** The month (YYYY-MM) that is `by` months away. */
export function shiftMonth(month: string, by: number): string {
  const [year = 1970, number = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7);
}

/** "December 2026" */
export function monthTitle(month: string, locale: string): string {
  const words = formatDay(`${month}-01`, locale, { month: "long", year: "numeric" });
  return words.charAt(0).toLocaleUpperCase(locale) + words.slice(1);
}

/** A day as it is drawn. Only planned days up to today can be changed. */
export type DayState = "done" | "due" | "missed" | "later" | "free";

export function dayState(cell: HabitCell, today: string): DayState {
  if (cell.completed) return "done";
  if (cell.status === "NOT_SCHEDULED") return "free";
  if (cell.status === "UPCOMING") return "later";
  return cell.date === today ? "due" : "missed";
}

export const canChange = (cell: HabitCell) => cell.status !== "NOT_SCHEDULED" && cell.status !== "UPCOMING";

export interface DayHabit {
  habit: Habit;
  cell: HabitCell;
  streak: number;
}

/** Habits planned for one day, in the person's own order. */
export function habitsOn(matrix: HabitMatrixResponse, date: string, hidden: ReadonlySet<string>): DayHabit[] {
  const cells = new Map(matrix.cells.filter((cell) => cell.date === date).map((cell) => [cell.habitId, cell]));
  return matrix.habits.flatMap((habit) => {
    const cell = cells.get(habit.id);
    if (!cell || cell.status === "NOT_SCHEDULED" || hidden.has(habit.id)) return [];
    return [{ habit, cell, streak: matrix.perHabit[habit.id]?.currentStreak ?? 0 }];
  });
}
