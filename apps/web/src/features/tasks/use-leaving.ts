import type { Task } from "@my-day/types";
import { useState } from "react";

const LEAVE_MS = 900;

/** Keeps a ticked task in a list of open ones for a moment, so that the tick can be seen. Pass `onDone` to TaskRow. */
export function useLeaving() {
  const [leaving, setLeaving] = useState<Task[]>([]);
  const onDone = (task: Task, done: boolean) => {
    const others = (list: Task[]) => list.filter((x) => x.id !== task.id);
    setLeaving((list) => (done ? [...others(list), { ...task, status: "COMPLETED" }] : others(list)));
    if (done) window.setTimeout(() => setLeaving(others), LEAVE_MS);
  };
  /** The open tasks together with those that are about to go. */
  const withLeaving = (open: Task[]) => [...open.filter((task) => !leaving.some((x) => x.id === task.id)), ...leaving];
  return { withLeaving, onDone };
}
