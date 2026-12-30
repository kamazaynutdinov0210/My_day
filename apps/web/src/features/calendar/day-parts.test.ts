import type { CalendarEvent } from "@my-day/types";
import { describe, expect, it } from "vitest";
import { dayParts } from "./day-parts";

const tz = "Asia/Tashkent";
/** Wall-clock times in Tashkent (UTC+5, no daylight saving). */
const event = (id: string, start: string, end: string) =>
  ({ id, startAt: new Date(`${start}+05:00`).toISOString(), endAt: new Date(`${end}+05:00`).toISOString() }) as CalendarEvent;
const drawn = (events: CalendarEvent[], day: string) =>
  dayParts(events, day, tz).parts.map((p) => `${p.event.id} ${p.from}-${p.to} ${p.lane + 1}/${p.lanes}`);

describe("dayParts", () => {
  it("puts overlapping events side by side and gives the others the full width", () => {
    const day = [
      event("a", "2026-12-26T09:00", "2026-12-26T11:00"),
      event("b", "2026-12-26T10:00", "2026-12-26T10:30"),
      event("c", "2026-12-26T10:30", "2026-12-26T11:30"),
      event("d", "2026-12-26T12:00", "2026-12-26T13:00"),
    ];
    expect(drawn(day, "2026-12-26")).toEqual(["a 540-660 1/2", "b 600-630 2/2", "c 630-690 2/2", "d 720-780 1/1"]);
  });

  it("counts a very short event as long as it is drawn", () => {
    const day = [event("a", "2026-12-26T09:00", "2026-12-26T09:05"), event("b", "2026-12-26T09:10", "2026-12-26T10:00")];
    expect(drawn(day, "2026-12-26")).toEqual(["a 540-545 1/2", "b 550-600 2/2"]);
  });

  it("splits an event at midnight, and only its beginning can be dragged", () => {
    const night = [event("n", "2026-12-26T22:00", "2026-12-27T01:30")];
    expect(drawn(night, "2026-12-26")).toEqual(["n 1320-1440 1/1"]);
    expect(drawn(night, "2026-12-27")).toEqual(["n 0-90 1/1"]);
    expect(dayParts(night, "2026-12-27", tz).parts[0]!.starts).toBe(false);
  });

  it("leaves the next day free when an event ends at midnight", () => {
    expect(drawn([event("e", "2026-12-26T22:00", "2026-12-27T00:00")], "2026-12-27")).toEqual([]);
  });

  it("lists a day that an event fills completely apart from the hours", () => {
    const trip = [event("t", "2026-12-25T10:00", "2026-12-27T18:00")];
    expect(dayParts(trip, "2026-12-26", tz)).toEqual({ whole: trip, parts: [] });
    expect(drawn(trip, "2026-12-25")).toEqual(["t 600-1440 1/1"]);
    expect(drawn(trip, "2026-12-27")).toEqual(["t 0-1080 1/1"]);
  });
});
