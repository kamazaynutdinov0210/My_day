import type { Task, TaskPriority, TaskStatus } from "@my-day/types";
import { create } from "zustand";
import { zonedYmd } from "@/lib/time";

/** What the task form holds. */
export interface TaskValues {
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  /** YYYY-MM-DD, or "" without a date. */
  due: string;
  projectId: string;
  tagIds: string[];
}

export const valuesOf = (task: Task | null, tz: string, projectId = ""): TaskValues => ({
  title: task?.title ?? "",
  description: task?.description ?? "",
  priority: task?.priority ?? "MEDIUM",
  status: task?.status ?? "TODO",
  due: task?.dueDate ? zonedYmd(task.dueDate, tz) : "",
  projectId: task ? (task.projectId ?? "") : projectId,
  tagIds: task?.tagIds ?? [],
});

const plain = (value: string | string[]) => (Array.isArray(value) ? [...value].sort().join() : value);
const KEYS = ["title", "description", "priority", "status", "due", "projectId", "tagIds"] as const;

/** Names of the fields that differ. The order of tags does not count. */
export const changedFields = (a: TaskValues, b: TaskValues) => KEYS.filter((key) => plain(a[key]) !== plain(b[key]));

/** The task was changed somewhere else, for example ticked in the list: follow it, but keep what was typed here. */
export function rebase(values: TaskValues, from: TaskValues, to: TaskValues): TaskValues {
  const typed = changedFields(values, from);
  return { ...to, ...Object.fromEntries(typed.map((key) => [key, values[key]])) };
}

/** Unsaved edits of the task in the side panel. They wait here while the person looks at another page. */
export const useTaskDraft = create<{ draft: { id: string; values: TaskValues } | null }>(() => ({ draft: null }));
export const setTaskDraft = (draft: { id: string; values: TaskValues } | null) => useTaskDraft.setState({ draft });
