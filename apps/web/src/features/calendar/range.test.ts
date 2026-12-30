import { describe, expect, it } from "vitest";
import { inMonthOf, monthGridDays, rangeFor, shiftYmd } from "./range";

const tz = "Asia/Tashkent";

describe("month view range", () => {
  it("loads all 42 days of the grid, neighbouring months included", () => {
    const days = monthGridDays("2026-12-25");
    expect([days.length, days[0], days[41]]).toEqual([42, "2026-11-30", "2027-01-10"]);
    expect(rangeFor("month", "2026-12-25T07:00:00Z", tz)).toEqual({
      from: "2026-11-29T19:00:00.000Z", // 30 Nov, 00:00 in Tashkent
      to: "2027-01-10T19:00:00.000Z", // 11 Jan, 00:00
    });
  });

  it("starts on the 1st when the month begins on a Monday", () => {
    expect(monthGridDays("2026-06-15")[0]).toBe("2026-06-01");
  });

  it("goes back a full week for a month that begins on a Sunday", () => {
    expect(monthGridDays("2026-11-15")[0]).toBe("2026-10-26");
  });

  it("follows the clock change inside the grid (New York, November 2026)", () => {
    expect(rangeFor("month", "2026-11-15T17:00:00Z", "America/New_York")).toEqual({
      from: "2026-10-26T04:00:00.000Z",
      to: "2026-12-07T05:00:00.000Z",
    });
  });

  it("keeps the week and list ranges", () => {
    expect(rangeFor("week", "2026-12-25T07:00:00Z", tz)).toEqual({ from: "2026-12-20T19:00:00.000Z", to: "2026-12-27T19:00:00.000Z" });
    expect(rangeFor("agenda", "2026-12-25T07:00:00Z", tz)).toEqual({ from: "2026-12-24T19:00:00.000Z", to: "2027-01-23T19:00:00.000Z" });
  });
});

describe("shiftYmd", () => {
  it("moves one month at a time, also from the 31st", () => {
    expect(shiftYmd("month", "2027-01-31", 1)).toBe("2027-02-28");
    expect(shiftYmd("month", "2028-01-31", 1)).toBe("2028-02-29");
    expect(shiftYmd("month", "2026-10-31", 1)).toBe("2026-11-30");
    expect(shiftYmd("month", "2026-12-31", -1)).toBe("2026-11-30");
    expect(shiftYmd("month", "2026-12-25", 1)).toBe("2027-01-25");
    expect(shiftYmd("month", "2027-01-10", -1)).toBe("2026-12-10");
  });

  it("moves the week view by 7 days and the list by 30", () => {
    expect(shiftYmd("week", "2026-12-28", 1)).toBe("2027-01-04");
    expect(shiftYmd("agenda", "2026-12-25", -1)).toBe("2026-11-25");
  });
});

describe("inMonthOf", () => {
  const event = (startAt: string, endAt: string) => ({ startAt, endAt });
  it("counts what touches the month and leaves out neighbouring days", () => {
    const inDecember = inMonthOf("2026-12-25", tz);
    expect(inDecember(event("2026-12-08T07:00:00Z", "2026-12-08T08:00:00Z"))).toBe(true);
    expect(inDecember(event("2026-11-30T05:00:00Z", "2026-11-30T06:00:00Z"))).toBe(false);
    expect(inDecember(event("2027-01-04T03:00:00Z", "2027-01-04T05:00:00Z"))).toBe(false);
    // 31 Dec 19:30Z is already 1 January in Tashkent.
    expect(inDecember(event("2026-12-31T19:30:00Z", "2026-12-31T20:00:00Z"))).toBe(false);
    // Runs over midnight into 1 December.
    expect(inDecember(event("2026-11-30T17:00:00Z", "2026-11-30T21:00:00Z"))).toBe(true);
  });
});
