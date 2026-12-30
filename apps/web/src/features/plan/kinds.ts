import type { Task, TaskStatus } from "@my-day/types";
import type { Tone } from "@my-day/ui";
import { Check, Clock, Flag, Hourglass, Square, X, type LucideIcon } from "lucide-react";
import type { MessageKey } from "@/lib/i18n";

/** What a tile stands for, in the order the tiles are laid out. */
export const PLAN_KINDS = ["done", "doing", "urgent", "waiting", "todo", "cancelled"] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

/** Icon and word go with every colour: the meaning never hangs on the colour alone. */
export const KIND: Record<PlanKind, { icon: LucideIcon; label: MessageKey; tone: Tone }> = {
  done: { icon: Check, label: "plans.kindCompleted", tone: "accent" },
  doing: { icon: Clock, label: "plans.kindInProgress", tone: "info" },
  urgent: { icon: Flag, label: "plans.kindHighUrgent", tone: "bad" },
  waiting: { icon: Hourglass, label: "plans.kindWaiting", tone: "muted" },
  todo: { icon: Square, label: "plans.kindToDo", tone: "muted" },
  cancelled: { icon: X, label: "task.status.CANCELLED", tone: "muted" },
};

const BY_STATUS: Partial<Record<TaskStatus, PlanKind>> = { COMPLETED: "done", CANCELLED: "cancelled", IN_PROGRESS: "doing", WAITING: "waiting" };

export const kindOf = (task: Pick<Task, "status" | "priority">): PlanKind =>
  BY_STATUS[task.status] ?? (task.priority === "URGENT" || task.priority === "HIGH" ? "urgent" : "todo");

/** The tasks kind by kind; inside a kind they keep their order. */
export const inPlanOrder = (tasks: Task[]) => PLAN_KINDS.map((kind) => ({ kind, tasks: tasks.filter((task) => kindOf(task) === kind) })).filter((g) => g.tasks.length > 0);
