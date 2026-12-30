import type { Task } from "@my-day/types";
import type { MessageKey } from "@/lib/i18n";
import { zonedYmd } from "@/lib/time";

const DAY = 86_400_000;

export const TASK_GROUPS = ["overdue", "today", "week", "later", "none", "closed"] as const;
export type TaskGroup = (typeof TASK_GROUPS)[number];

export const GROUP_TITLE: Record<TaskGroup, MessageKey> = {
  overdue: "tasks.group.overdue",
  today: "calendar.today",
  week: "tasks.group.week",
  later: "tasks.group.later",
  none: "add.noDate",
  closed: "tasks.tab.done",
};

/** Where a task stands, seen from the person's today. Something due earlier today still belongs to today. */
export function groupOf(task: Pick<Task, "status" | "dueDate">, tz: string, now = Date.now()): TaskGroup {
  if (task.status === "COMPLETED" || task.status === "CANCELLED") return "closed";
  if (!task.dueDate) return "none";
  const due = zonedYmd(task.dueDate, tz);
  const day = (offset: number) => zonedYmd(new Date(now + offset * DAY).toISOString(), tz);
  if (due < day(0)) return "overdue";
  if (due === day(0)) return "today";
  return due <= day(7) ? "week" : "later";
}

/** Date first, then the newest: the order the server sends, kept when a row has to stay a moment longer. */
export const inOrder = (a: Task, b: Task) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || b.createdAt.localeCompare(a.createdAt);

/** The groups that have tasks, in reading order. */
export function groupTasks(tasks: Task[], tz: string, now = Date.now()): { group: TaskGroup; tasks: Task[] }[] {
  const sorted = [...tasks].sort(inOrder);
  return TASK_GROUPS.map((group) => ({ group, tasks: sorted.filter((task) => groupOf(task, tz, now) === group) })).filter((g) => g.tasks.length > 0);
}
