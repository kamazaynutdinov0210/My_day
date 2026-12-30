import type { Task } from "@my-day/types";
import { expect, it } from "vitest";
import { groupOf, groupTasks } from "./groups";

const TZ = "Asia/Tashkent"; // UTC+5
const NOW = Date.parse("2026-12-26T14:00:00+05:00");
const task = (id: string, dueDate: string | null, status = "TODO") => ({ id, dueDate, status, createdAt: `2026-12-0${id}T00:00:00Z` }) as Task;

it("puts a task under the day it is due in the person's time zone", () => {
  const group = (due: string | null, status?: string) => groupOf(task("1", due, status), TZ, NOW);
  expect(group("2026-12-25T23:59:00+05:00")).toBe("overdue");
  expect(group("2026-12-26T09:00:00+05:00")).toBe("today"); // the hour has passed, the day has not
  expect(group("2026-12-26T23:59:00+05:00")).toBe("today");
  expect(group("2026-12-26T19:30:00Z")).toBe("week"); // already the 27th in Tashkent
  expect(group("2027-01-02T23:59:00+05:00")).toBe("week");
  expect(group("2027-01-03T00:10:00+05:00")).toBe("later");
  expect(group(null)).toBe("none");
  expect(group("2026-12-20T00:00:00Z", "COMPLETED")).toBe("closed");
  expect(group(null, "CANCELLED")).toBe("closed");
});

it("leaves empty groups out and keeps the order: date first, then the newest", () => {
  const groups = groupTasks([task("1", null), task("2", null), task("3", "2026-12-28T23:59:00+05:00"), task("4", "2026-12-27T23:59:00+05:00")], TZ, NOW);
  expect(groups.map((g) => [g.group, g.tasks.map((t) => t.id)])).toEqual([
    ["week", ["4", "3"]],
    ["none", ["2", "1"]],
  ]);
});
