import { describe, expect, it } from "vitest";
import { barsOf, bestDay, boundsOf, chartDays, daysOf } from "./range";

describe("daysOf", () => {
  // 26 December 2026 is a Saturday.
  it.each([
    ["today", "2026-12-26", "2026-12-26"],
    ["yesterday", "2026-12-25", "2026-12-25"],
    ["this_week", "2026-12-21", "2026-12-27"],
    ["last_week", "2026-12-14", "2026-12-20"],
    ["this_month", "2026-12-01", "2026-12-31"],
    ["last_month", "2026-11-01", "2026-11-30"],
  ] as const)("%s", (preset, first, last) => {
    expect(daysOf(preset, "2026-12-26")).toEqual({ first, last });
  });

  it("gets over the turn of the year and leap days", () => {
    expect(daysOf("yesterday", "2027-01-01")).toEqual({ first: "2026-12-31", last: "2026-12-31" });
    expect(daysOf("this_week", "2027-01-03")).toEqual({ first: "2026-12-28", last: "2027-01-03" });
    expect(daysOf("last_month", "2027-01-31")).toEqual({ first: "2026-12-01", last: "2026-12-31" });
    expect(daysOf("last_month", "2028-03-31")).toEqual({ first: "2028-02-01", last: "2028-02-29" });
  });
});

describe("boundsOf", () => {
  it("runs from midnight to midnight of the person", () => {
    expect(boundsOf({ first: "2026-12-21", last: "2026-12-27" }, "Asia/Tashkent")).toEqual({ from: "2026-12-20T19:00:00.000Z", to: "2026-12-27T19:00:00.000Z" });
  });

  it("knows that the clocks changed in between", () => {
    expect(boundsOf({ first: "2026-03-08", last: "2026-03-08" }, "America/New_York")).toEqual({ from: "2026-03-08T05:00:00.000Z", to: "2026-03-09T04:00:00.000Z" });
  });
});

describe("chartDays", () => {
  it("shows a single day among the six before it, everything else as it is", () => {
    expect(chartDays({ first: "2026-12-26", last: "2026-12-26" })).toEqual({ first: "2026-12-20", last: "2026-12-26" });
    expect(chartDays({ first: "2026-12-21", last: "2026-12-27" })).toEqual({ first: "2026-12-21", last: "2026-12-27" });
  });
});

const trend = (first: number, values: number[]) =>
  values.map((completedTasks, i) => ({ date: `2026-12-${String(first + i).padStart(2, "0")}`, completedTasks, focusMinutes: completedTasks * 10 }));

describe("barsOf", () => {
  it("has a bar for each day of a week; days to come have no number", () => {
    expect(barsOf(trend(21, [3, 5, 0, 6, 4, 4, 0]), "completedTasks", "2026-12-26")).toEqual([
      { from: "2026-12-21", to: "2026-12-21", value: 3 },
      { from: "2026-12-22", to: "2026-12-22", value: 5 },
      { from: "2026-12-23", to: "2026-12-23", value: 0 },
      { from: "2026-12-24", to: "2026-12-24", value: 6 },
      { from: "2026-12-25", to: "2026-12-25", value: 4 },
      { from: "2026-12-26", to: "2026-12-26", value: 4 },
      { from: "2026-12-27", to: "2026-12-27", value: null },
    ]);
  });

  it("adds a month up in weeks that begin on Monday", () => {
    const month = trend(1, Array.from({ length: 31 }, () => 1));
    expect(barsOf(month, "completedTasks", "2027-01-05").map((bar) => [bar.from.slice(8), bar.to.slice(8), bar.value])).toEqual([
      ["01", "06", 6],
      ["07", "13", 7],
      ["14", "20", 7],
      ["21", "27", 7],
      ["28", "31", 4],
    ]);
    // In the middle of a week only the days so far count, and a week to come has no number.
    expect(barsOf(month, "focusMinutes", "2026-12-22").map((bar) => bar.value)).toEqual([60, 70, 70, 20, null]);
  });
});

describe("bestDay", () => {
  it("is the first of the strongest days", () => {
    expect(bestDay(trend(21, [3, 5, 5]), "completedTasks")).toEqual({ date: "2026-12-22", value: 5 });
  });

  it("does not exist when nothing was done", () => {
    expect(bestDay(trend(21, [0, 0, 0]), "focusMinutes")).toBeNull();
    expect(bestDay([], "focusMinutes")).toBeNull();
  });
});
