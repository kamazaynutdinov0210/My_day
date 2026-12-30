import type { TaskPriority, TaskStatus } from "@my-day/types";
import type { MessageKey } from "@/lib/i18n";

/** Translation keys for each enum value, so labels follow the selected UI language. */
export const STATUS_KEY: Record<TaskStatus, MessageKey> = {
  BACKLOG: "task.status.BACKLOG",
  TODO: "task.status.TODO",
  IN_PROGRESS: "task.status.IN_PROGRESS",
  WAITING: "task.status.WAITING",
  COMPLETED: "task.status.COMPLETED",
  CANCELLED: "task.status.CANCELLED",
};

export const PRIORITY_KEY: Record<TaskPriority, MessageKey> = {
  LOW: "task.priority.LOW",
  MEDIUM: "task.priority.MEDIUM",
  HIGH: "task.priority.HIGH",
  URGENT: "task.priority.URGENT",
};

export const STATUS_OPTIONS = Object.keys(STATUS_KEY) as TaskStatus[];
export const PRIORITY_OPTIONS = Object.keys(PRIORITY_KEY) as TaskPriority[];

export type TaskTab = "active" | "done" | "all";

export const TAB_KEY: Record<TaskTab, MessageKey> = {
  active: "tasks.tab.active",
  done: "tasks.tab.done",
  all: "tasks.tab.all",
};

/** Statuses a tab shows; `undefined` means no status filter. */
export function tabStatuses(tab: TaskTab): TaskStatus[] | undefined {
  if (tab === "active") return ["BACKLOG", "TODO", "IN_PROGRESS", "WAITING"];
  if (tab === "done") return ["COMPLETED"];
  return undefined;
}
