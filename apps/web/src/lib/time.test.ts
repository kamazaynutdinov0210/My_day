import { describe, expect, it, vi } from "vitest";
import { dayButtonName, endOfZonedDay, formatDate, formatDueDate, safeTimezone, toZonedLocal, trackedMsWithin, weekdayName, zonedDayRange, zonedYmd, zonedLocalToUtc } from "./time";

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
  it("is exact in the hours right after a clock change, and steps over a skipped hour", () => {
    expect(zonedLocalToUtc("2026-11-01T09:00", "America/New_York")).toBe("2026-11-01T14:00:00.000Z");
    expect(zonedLocalToUtc("2026-03-29T04:00", "Europe/Berlin")).toBe("2026-03-29T02:00:00.000Z");
    // 2:30 does not exist on 8 March 2026 in New York; the clock then shows 3:30.
    expect(zonedLocalToUtc("2026-03-08T02:30", "America/New_York")).toBe("2026-03-08T07:30:00.000Z");
  });

  it("throws on invalid format", () => {
    expect(() => zonedLocalToUtc("invalid", "UTC")).toThrow();
  });
});

describe("screen helpers", () => {
  it("round-trips a datetime-local value through the user's timezone", () => {
    const local = toZonedLocal("2026-12-24T20:15:00.000Z", "Asia/Tashkent");
    expect(local).toBe("2026-12-25T01:15");
    expect(zonedLocalToUtc(local, "Asia/Tashkent")).toBe("2026-12-24T20:15:00.000Z");
  });

  it("names weekdays in the selected language", () => {
    expect(weekdayName(0, "ru-RU", "long")).toBe("воскресенье");
    expect(weekdayName(1, "en-US", "long")).toBe("Monday");
    // Own list: Chromium has no Uzbek names. Node does, so it checks the spelling here.
    for (let day = 0; day < 7; day += 1) {
      const date = new Date(Date.UTC(2024, 0, 7 + day));
      const icu = new Intl.DateTimeFormat("uz-UZ", { timeZone: "UTC", weekday: "long" }).format(date);
      expect(weekdayName(day, "uz-UZ", "long")).toBe(icu.toLowerCase());
    }
  });

  it("counts only the part of a timer that falls inside the day", () => {
    const day = { from: "2026-12-24T00:00:00.000Z", to: "2026-12-25T00:00:00.000Z" };
    const hour = 3_600_000;
    const now = Date.parse("2026-12-24T10:00:00.000Z");
    expect(trackedMsWithin([{ startedAt: "2026-12-23T23:00:00.000Z", endedAt: "2026-12-24T01:00:00.000Z" }], day, now)).toBe(hour);
    expect(trackedMsWithin([{ startedAt: "2026-12-23T22:00:00.000Z", endedAt: null }], day, now)).toBe(10 * hour);
    expect(trackedMsWithin([{ startedAt: "2026-12-22T22:00:00.000Z", endedAt: "2026-12-22T23:00:00.000Z" }], day, now)).toBe(0);
  });
});

describe("formatDate", () => {
  const tz = "Asia/Tashkent";
  const styles: Intl.DateTimeFormatOptions[] = [
    {},
    { dateStyle: "medium", timeStyle: "short" },
    { month: "long", year: "numeric" },
    { day: "numeric", month: "short" },
    { day: "numeric", month: "short", year: "numeric" },
    { weekday: "short", day: "numeric", month: "short" },
    { weekday: "long", day: "numeric", month: "long" },
  ];
  // One instant in every month; 20:15Z is already the next day in Tashkent.
  const instants = Array.from({ length: 12 }, (_, m) => new Date(Date.UTC(2026, m, 3 + m, 20, 15)));

  it("writes Uzbek dates the way the full language data does", () => {
    // Node has that data, browsers do not, so Node checks the spelling here.
    for (const style of styles) {
      for (const at of instants) {
        const options = { timeZone: tz, ...style };
        expect(formatDate(at, "uz-Latn-UZ", options)).toBe(new Intl.DateTimeFormat("uz-Latn-UZ", options).format(at));
      }
    }
    expect(formatDate("2026-12-25T07:00:00Z", "uz-Latn-UZ", { timeZone: tz, month: "long", year: "numeric" })).toBe("dekabr, 2026");
    expect(formatDueDate("2026-12-25T07:00:00Z", tz, "uz-Latn-UZ")).toBe("25-dek");
  });

  it("never asks the browser for Uzbek names", () => {
    const spy = vi.spyOn(Intl, "DateTimeFormat");
    // A zone no other test uses, so no formatter comes from the cache.
    for (const style of styles) formatDate(instants[0]!, "uz-Latn-UZ", { timeZone: "Asia/Samarkand", ...style });
    expect(spy).toHaveBeenCalled();
    expect(spy.mock.calls.filter(([locale]) => String(locale).startsWith("uz"))).toEqual([]);
    spy.mockRestore();
  });

  it("leaves Russian and English to the browser", () => {
    for (const locale of ["ru-RU", "en-US"]) {
      for (const style of styles) {
        const options = { timeZone: tz, ...style };
        expect(formatDate(instants[3]!, locale, options)).toBe(new Intl.DateTimeFormat(locale, options).format(instants[3]));
      }
    }
  });
});

describe("dayButtonName", () => {
  it("begins with the weekday and number that stand on the button", () => {
    expect(dayButtonName("2026-12-28", "en-US")).toBe("Mon 28, December");
    expect(dayButtonName("2026-12-28", "ru-RU")).toBe("пн 28, декабрь");
    expect(dayButtonName("2026-12-28", "uz-Latn-UZ")).toBe("Dush 28, dekabr");
  });
});
