import type { TimeEntry } from "@my-day/types";
import { describe, expect, it } from "vitest";
import { formatClock, readSession } from "./session";

const TODAY = "2026-12-25T19:00:00.000Z";
const at = (time: string) => `2026-12-26T${time}:00.000Z`;
const entry = (from: string, to: string | null): TimeEntry =>
  ({ id: from, userId: "u1", taskId: null, startedAt: from, endedAt: to, durationMinutes: null, source: "MANUAL", note: null }) as TimeEntry;
const now = Date.parse(at("10:00"));

describe("readSession", () => {
  it("adds up the parts between pauses and leaves earlier entries out", () => {
    const entries = [entry(at("09:50"), null), entry(at("09:00"), at("09:20")), entry(at("07:00"), at("08:00"))];
    const s = readSession(entries, at("09:00"), TODAY, now);
    expect(s.state).toBe("running");
    expect(s.ms).toBe(30 * 60_000);
  });

  it("is paused when the last part has ended", () => {
    const s = readSession([entry(at("09:00"), at("09:20"))], at("09:00"), TODAY, now);
    expect(s.state).toBe("paused");
    expect(s.ms).toBe(20 * 60_000);
  });

  it("shows a timer that was started somewhere else", () => {
    const s = readSession([entry(at("09:45"), null)], null, TODAY, now);
    expect(s.state).toBe("running");
    expect(s.ms).toBe(15 * 60_000);
  });

  it("forgets a session that was paused yesterday, but not one that still runs", () => {
    const yesterday = "2026-12-25T10:00:00.000Z";
    expect(readSession([entry(yesterday, "2026-12-25T10:30:00.000Z")], yesterday, TODAY, now).state).toBe("idle");
    expect(readSession([entry(yesterday, null)], yesterday, TODAY, now).ms).toBe(24 * 3_600_000);
  });

  it("is idle without entries or a session", () => {
    expect(readSession([], null, TODAY, now)).toEqual({ state: "idle", running: null, ms: 0 });
    expect(readSession([entry(at("09:00"), at("09:20"))], null, TODAY, now).state).toBe("idle");
  });
});

it("formats the clock", () => {
  expect(formatClock(0)).toBe("00:00");
  expect(formatClock(65_900)).toBe("01:05");
  expect(formatClock(3_872_000)).toBe("1:04:32");
});
