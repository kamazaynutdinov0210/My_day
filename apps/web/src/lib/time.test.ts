import { describe, expect, it } from "vitest";
import { endOfZonedDay, safeTimezone, zonedDayRange, zonedYmd, zonedLocalToUtc } from "./time";

describe("safeTimezone", () => {
  it("keeps a valid IANA zone", () => {
    expect(safeTimezone("America/New_York")).toBe("America/New_York");
  });
  it("falls back instead of throwing on an invalid zone", () => {
    expect(safeTimezone("Mars/Base")).toBe("Asia/Tashkent");
    expect(safeTimezone(undefined)).toBe("Asia/Tashkent");
  });
  it("lets date helpers survive an invalid zone", () => {
    expect(() => zonedDayRange("Mars/Base")).not.toThrow();
    expect(zonedYmd("2026-12-05T00:00:00Z", "Mars/Base")).toBe("2026-12-05");
  });
});

describe("zonedDayRange", () => {
  it("returns the UTC bounds of the local calendar day", () => {
    const { from, to } = zonedDayRange("Asia/Tashkent", new Date("2026-10-30T12:00:00Z"));
    expect(from).toBe("2026-10-29T19:00:00.000Z");
    expect(to).toBe("2026-10-30T19:00:00.000Z");
  });
  it("uses a 23-hour day on spring-forward (New York, 8 Mar 2026)", () => {
    const { from, to } = zonedDayRange("America/New_York", new Date("2026-03-08T12:00:00Z"));
    expect(from).toBe("2026-03-08T05:00:00.000Z");
    expect(to).toBe("2026-03-09T04:00:00.000Z");
    expect(Date.parse(to) - Date.parse(from)).toBe(23 * 3_600_000);
  });
  it("uses a 25-hour day on fall-back (New York, 1 Nov 2026)", () => {
    const { from, to } = zonedDayRange("America/New_York", new Date("2026-11-01T12:00:00Z"));
    expect(from).toBe("2026-11-01T04:00:00.000Z");
    expect(to).toBe("2026-11-02T05:00:00.000Z");
    expect(Date.parse(to) - Date.parse(from)).toBe(25 * 3_600_000);
  });
});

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
