import type { Active, Over } from "@dnd-kit/core";
import type { CalendarEvent, Task } from "@my-day/types";
import { describe, expect, it } from "vitest";
import { landing, timesOf, type Held } from "./drag";

const tz = "Asia/Tashkent";
const HOUR = 48;
/** The column of a day begins 100 px down the screen. */
const over = { data: { current: { day: "2026-12-28" } }, rect: { top: 100 } } as unknown as Over;
const active = (held: Held, top: number) => ({ data: { current: held }, rect: { current: { translated: { top } } } }) as unknown as Active;
const event = (start: string, end: string): Held => ({
  event: { startAt: new Date(`${start}+05:00`).toISOString(), endAt: new Date(`${end}+05:00`).toISOString() } as CalendarEvent,
});
const at = (hours: number, minutes = 0) => 100 + (hours + minutes / 60) * HOUR;

describe("landing", () => {
  it("starts a task on a quarter of an hour, as long as its estimate or an hour", () => {
    expect(landing(active({ task: { estimatedDuration: 45 } as Task }, at(10, 8)), over, tz, HOUR)).toEqual({ day: "2026-12-28", minute: 615, length: 45 });
    expect(landing(active({ task: { estimatedDuration: null } as Task }, at(10, 6)), over, tz, HOUR)).toEqual({ day: "2026-12-28", minute: 600, length: 60 });
  });

  it("keeps the odd minutes of an event and ignores a few pixels", () => {
    const held = event("2026-12-26T09:10", "2026-12-26T09:40");
    expect(landing(active(held, at(9, 13)), over, tz, HOUR)?.minute).toBe(550);
    expect(landing(active(held, at(9, 24)), over, tz, HOUR)?.minute).toBe(565);
  });

  it("stays inside the day, but does not cut an event that runs past midnight", () => {
    expect(landing(active(event("2026-12-26T09:00", "2026-12-26T11:00"), at(23, 30)), over, tz, HOUR)?.minute).toBe(22 * 60);
    expect(landing(active(event("2026-12-26T09:00", "2026-12-26T11:00"), at(-1)), over, tz, HOUR)?.minute).toBe(0);
    expect(landing(active(event("2026-12-26T23:30", "2026-12-27T00:30"), at(23, 30)), over, tz, HOUR)?.minute).toBe(23 * 60 + 30);
  });

  it("knows only the day in a month, and nothing outside the calendar", () => {
    const held = event("2026-12-26T09:00", "2026-12-26T10:00");
    expect(landing(active(held, 0), over, tz, null)).toEqual({ day: "2026-12-28", minute: null, length: 60 });
    expect(landing(active(held, 0), null, tz, HOUR)).toBeNull();
  });
});

describe("timesOf", () => {
  it("reads the minute as wall-clock time, also on the day the clocks change", () => {
    expect(timesOf("2026-12-28", 615, 45, tz)).toEqual({ startAt: "2026-12-28T05:15:00.000Z", endAt: "2026-12-28T06:00:00.000Z" });
    // New York goes back an hour on 1 November 2026.
    expect(timesOf("2026-11-01", 9 * 60, 60, "America/New_York").startAt).toBe("2026-11-01T14:00:00.000Z");
  });
});
