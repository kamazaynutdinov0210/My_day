import { describe, expect, it } from "vitest";
import { endOfZonedDay, zonedYmd, zonedLocalToUtc } from "./time";

describe("date-only due dates", () => {
  it("Tashkent (UTC+5): end of 30 Oct is 18:59Z", () => {
    expect(endOfZonedDay("2026-10-30", "Asia/Tashkent")).toBe("2026-10-30T18:59:00.000Z");
  });
  it("round-trips back to the same calendar day", () => {
    for (const tz of ["Asia/Tashkent", "America/New_York", "Pacific/Auckland", "UTC"]) {
      expect(zonedYmd(endOfZonedDay("2026-10-30", tz), tz)).toBe("2026-10-30");
    }
  });
  it("survives a DST change (New York falls back on 1 Nov 2026: 23:59 EST = 04:59Z next day)", () => {
    expect(endOfZonedDay("2026-11-01", "America/New_York")).toBe("2026-11-02T04:59:00.000Z");
    expect(zonedYmd(endOfZonedDay("2026-11-01", "America/New_York"), "America/New_York")).toBe("2026-11-01");
  });
  it("overdue rule: a task due 'yesterday' is before the start of today in the same tz", () => {
    const due = endOfZonedDay("2026-10-25", "Asia/Tashkent");
    expect(Date.parse(due)).toBeLessThan(Date.parse("2026-10-26T00:00:00+05:00"));
  });
});

describe("zonedLocalToUtc", () => {
  it("converts local time in Tashkent to UTC", () => {
    expect(zonedLocalToUtc("2026-10-30T10:00", "Asia/Tashkent")).toBe("2026-10-30T05:00:00.000Z");
  });
  it("converts local time in New York (EDT, UTC-4) to UTC", () => {
    expect(zonedLocalToUtc("2026-10-30T10:00", "America/New_York")).toBe("2026-10-30T14:00:00.000Z");
  });
  it("handles DST transition correctly (NY falls back 2026-11-01, 1:30am EDT -> EST)", () => {
    // 1:30am EDT (first occurrence) = 05:30Z, 1:30am EST (second) = 06:30Z
    // The function will map to the first occurrence by default (wall clock)
    const utc = zonedLocalToUtc("2026-11-01T01:30", "America/New_York");
    expect(["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"]).toContain(utc);
  });
  it("handles seconds", () => {
    expect(zonedLocalToUtc("2026-10-30T10:00:30", "Asia/Tashkent")).toBe("2026-10-30T05:00:30.000Z");
  });
  it("throws on invalid format", () => {
    expect(() => zonedLocalToUtc("invalid", "UTC")).toThrow();
  });
});
