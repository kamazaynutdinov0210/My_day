import type { Habit, HabitCell, HabitCellStatus, HabitMatrixResponse } from "@my-day/types";
import { describe, expect, it } from "vitest";
import { canChange, dayState, habitsOn, linksOf, rank, rateOf, readMonth, shiftMonth, type HabitLine } from "./month";

const TODAY = 26;
const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}`;

/** December 2026: "x" done, "-" missed, "." free, "o" open today, " " still to come, "+" done on a free day. */
const STATUS: Record<string, HabitCellStatus> = { x: "COMPLETED", "-": "MISSED", ".": "NOT_SCHEDULED", o: "DUE_TODAY", " ": "UPCOMING", "+": "NOT_SCHEDULED" };
const cellsOf = (id: string, drawn: string): HabitCell[] =>
  [...drawn].map((mark, i) => ({ habitId: id, date: day(i + 1), status: STATUS[mark]!, completed: mark === "x" || mark === "+" }));

function matrixOf(habits: Record<string, string>): HabitMatrixResponse {
  const ids = Object.keys(habits);
  return {
    month: "2026-12",
    habits: ids.map((id) => ({ id, name: id }) as Habit),
    days: [...habits[ids[0]!]!].map((_, i) => ({ date: day(i + 1), scheduled: 0, completed: 0, completionRate: null })),
    cells: ids.flatMap((id) => cellsOf(id, habits[id]!)),
    perHabit: { a: { scheduled: 0, completed: 0, completionRate: null, currentStreak: 3, longestStreak: 9 } },
  };
}
const NONE = new Set<string>();
const daily = "x".repeat(20) + "-".repeat(TODAY - 21) + "o" + " ".repeat(31 - TODAY);

describe("numbers of a month", () => {
  it("count up to today, not to the end of the month", () => {
    const month = readMonth(matrixOf({ a: daily }), NONE);
    expect(month.total).toEqual({ planned: 26, done: 20 });
    expect(month.days[29]!.tally).toEqual({ planned: 0, done: 0 });
    expect(rateOf(month.days[29]!.tally)).toBeNull();
    expect(month.lines[0]).toMatchObject({ streak: 3, longest: 9 });
  });

  it("stand in weeks from Monday to Sunday that stay inside the month", () => {
    const { weeks } = readMonth(matrixOf({ a: daily }), NONE);
    expect(weeks.map((week) => [week.from.slice(8), week.to.slice(8), week.tally.done, week.tally.planned])).toEqual([
      ["01", "06", 6, 6],
      ["07", "13", 7, 7],
      ["14", "20", 7, 7],
      ["21", "27", 0, 6],
      ["28", "31", 0, 0],
    ]);
  });

  it("never go over 100% when something was done on a free day", () => {
    const { total } = readMonth(matrixOf({ a: "x.+-" }), NONE);
    expect(total).toEqual({ planned: 3, done: 2 });
  });

  it("leave out a habit that was just deleted", () => {
    const { lines, total } = readMonth(matrixOf({ a: "xx", b: "--" }), new Set(["b"]));
    expect(lines.map((line) => line.habit.id)).toEqual(["a"]);
    expect(total).toEqual({ planned: 2, done: 2 });
  });
});

it("ranks every habit once: going well, or in need of attention with the weakest first", () => {
  const { lines } = readMonth(matrixOf({ a: "xxxx", b: "xxx-", c: "x---", d: "xx--", e: "    " }), NONE);
  const names = (list: HabitLine[]) => list.map((line) => line.habit.id);
  const { top, attention } = rank(lines);
  expect(names(top)).toEqual(["a", "b"]);
  expect(names(attention)).toEqual(["c", "d"]);
});

it("joins days in a row and carries a streak over free days", () => {
  const drawn = linksOf(cellsOf("a", "xx.x-.x. "));
  expect(drawn.map((link) => (link.bridge ? "=" : `${link.left ? "<" : ""}${link.right ? ">" : ""}` || "."))).toEqual([">", "<", "=", ".", ".", ".", ".", ".", "."]);
});

it("turns months over the year", () => {
  expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  expect(shiftMonth("2027-01", -1)).toBe("2026-12");
});

describe("one day of a habit", () => {
  it("is drawn by what happened, and only planned days up to today can be changed", () => {
    // Day 26 is today: done, missed, free, done on a free day, open today, still to come.
    const cells = cellsOf("a", "x-.+" + "x".repeat(21) + "o ");
    const [done, missed, free, extra] = cells;
    const [due, later] = cells.slice(25);
    const drawn = [done, missed, free, extra, due, later].map((cell) => [dayState(cell!, day(TODAY)), canChange(cell!)]);
    expect(drawn).toEqual([["done", true], ["missed", true], ["free", false], ["done", false], ["due", true], ["later", false]]);
  });

  it("lists the habits of a day without the free ones and the deleted ones", () => {
    const matrix = matrixOf({ a: "x-", b: "-.", c: "xx" });
    const names = (n: number, hidden = NONE) => habitsOn(matrix, day(n), hidden).map(({ habit }) => habit.id);
    expect(names(1)).toEqual(["a", "b", "c"]);
    expect(names(2)).toEqual(["a", "c"]);
    expect(names(1, new Set(["c"]))).toEqual(["a", "b"]);
  });
});
