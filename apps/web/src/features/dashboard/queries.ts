import type { CalendarEvent } from "@my-day/types";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

const ACTIVE = ["TODO", "IN_PROGRESS"] as const;
const OPEN = ["TODO", "IN_PROGRESS", "WAITING"] as const;

export const useTodayEvents = (range: { from: string; to: string }) =>
  useQuery({
    queryKey: ["calendar", "events", range],
    queryFn: () => api.calendar.events(range),
    select: (events: CalendarEvent[]) =>
      events.filter((e) => e.status !== "CANCELLED").sort((a, b) => a.startAt.localeCompare(b.startAt)),
  });

export const useActiveTasks = () =>
  useQuery({ queryKey: ["tasks", "active"], queryFn: () => api.tasks.list({ status: [...ACTIVE], pageSize: 8 }) });

/**
 * Open tasks whose due date is before the given moment, the oldest first. The start of today gives the overdue ones,
 * the end of today adds those of today. (A stable key: no timestamp that changes on every render.)
 */
export const useTasksDueBefore = (iso: string) =>
  useQuery({
    queryKey: ["tasks", "due-before", iso],
    queryFn: () => api.tasks.list({ status: [...OPEN], dueBefore: iso, pageSize: 10 }),
  });

/** How many tasks were completed today, whatever their due date. */
export const useCompletedToday = (range: { from: string; to: string }) =>
  useQuery({
    queryKey: ["analytics", "today", range],
    queryFn: () => api.analytics.overview(range),
    select: (overview) => overview.tasksCompleted,
  });
