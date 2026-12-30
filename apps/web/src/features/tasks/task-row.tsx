"use client";

import type { Task } from "@my-day/types";
import { Badge, TaskCheckbox, cn } from "@my-day/ui";
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { useTags } from "@/components/tag-picker";
import { useI18n } from "@/lib/i18n";
import { formatDueDate, weekdayName, zonedYmd } from "@/lib/time";
import { groupOf } from "./groups";
import { PRIORITY_KEY, STATUS_KEY } from "./labels";
import { useProjectOptions, useToggleTask } from "./queries";

/** Project and tag names of a task. */
export function useTaskLabels(): (task: Task) => string[] {
  const projects = useProjectOptions();
  const tags = useTags();
  return useMemo(() => {
    const projectName = new Map((projects.data?.items ?? []).map((p) => [p.id, p.name]));
    const tagName = new Map((tags.data ?? []).map((tag) => [tag.id, tag.name]));
    return (task) =>
      [task.projectId ? projectName.get(task.projectId) : undefined, ...task.tagIds.map((id) => tagName.get(id))].filter((name): name is string => Boolean(name));
  }, [projects.data, tags.data]);
}

/** "Mon 28": enough within a week, and quicker to place than a month. */
function weekdayDate(iso: string, tz: string, locale: string): string {
  const day = new Date(`${zonedYmd(iso, tz)}T00:00:00Z`);
  return `${weekdayName(day.getUTCDay(), locale, "short")} ${day.getUTCDate()}`;
}

/**
 * One task in a list. The whole row opens it, the round check completes or reopens it.
 * On phones and in narrow cards the details go under the title, otherwise they stand at the end of the line.
 */
export function TaskRow({
  task,
  tz,
  labels,
  picked = false,
  compact = false,
  onOpen,
  onDone,
}: {
  task: Task;
  tz: string;
  /** Project and tag names. A list without them (project cards) always has room for one line. */
  labels?: string[];
  /** The task is open next to the list. */
  picked?: boolean;
  /** For My Day: only the first label, and only a date other than today. */
  compact?: boolean;
  onOpen: (e: MouseEvent<HTMLElement>) => void;
  /** Ticked: called at once. Reopened: called when the lists are up to date again. A failed tick takes it back. */
  onDone?: (task: Task, done: boolean) => void;
}) {
  const { t, dateLocale } = useI18n();
  const toggle = useToggleTask();
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  useEffect(() => setOptimistic(null), [task.status]);
  const done = optimistic ?? task.status === "COMPLETED";
  const overdue = !done && task.status !== "CANCELLED" && task.dueDate !== null && Date.parse(task.dueDate) < Date.now();
  const near = groupOf({ status: "TODO", dueDate: task.dueDate }, tz);
  const dueToday = near === "today";
  const showDue = task.dueDate !== null && !(compact && dueToday);
  const showStatus = !compact && task.status !== "TODO" && task.status !== "COMPLETED";
  const names = (compact ? labels?.slice(0, 1) : labels) ?? [];
  const urgent = task.priority === "URGENT" || task.priority === "HIGH";
  const details = showStatus || showDue || names.length > 0 || toggle.isError;

  const onChange = () => {
    const next = !done;
    setOptimistic(next);
    if (next) onDone?.(task, true);
    toggle.mutate(
      { id: task.id, done },
      {
        onSuccess: () => {
          if (!next) onDone?.(task, false);
        },
        onError: () => {
          setOptimistic(null);
          if (next) onDone?.(task, false);
        },
      },
    );
  };

  return (
    <li
      data-row
      data-done={done}
      data-on={picked || undefined}
      className={cn("relative -mx-2.5 rounded-md px-2.5 text-[15px] md:text-sm", labels && "[container-type:inline-size]")}
    >
      <div className="grid min-h-[54px] grid-cols-[auto_minmax(0,1fr)_auto] content-center items-center gap-x-3 py-1.5 md:flex md:min-h-11 md:cramped:grid">
        <TaskCheckbox
          className="row-span-2"
          checked={done}
          disabled={toggle.isPending}
          label={t(done ? "tasks.reopenAria" : "tasks.completeAria", { title: task.title })}
          onChange={onChange}
        />
        <button
          type="button"
          onClick={onOpen}
          aria-label={t("tasks.open", { title: task.title })}
          className={cn(
            "min-w-0 cursor-pointer truncate text-left outline-none after:absolute after:inset-0 after:rounded-md after:content-[''] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent-strong md:flex-1",
            !details && "row-span-2",
          )}
        >
          <span className="task-title">{task.title}</span>
        </button>
        {urgent && (
          <Badge tone={task.priority === "URGENT" ? "bad" : "warn"} className="col-start-3 row-span-2 row-start-1">
            {t(PRIORITY_KEY[task.priority])}
          </Badge>
        )}
        {details && (
          <span className="col-start-2 flex min-w-0 items-center gap-x-2.5 text-[13px] text-fg-2 md:max-w-[46%] md:shrink-0 md:gap-x-3.5 md:text-[12.5px] md:cramped:max-w-none md:cramped:gap-x-2.5">
            {toggle.isError && (
              <span role="alert" className="shrink-0 text-bad">
                {t("tasks.updateFailed")}
              </span>
            )}
            {showDue && (
              <span className={cn("shrink-0 md:order-last md:min-w-[52px] md:text-right md:cramped:order-none md:cramped:min-w-0", overdue && "font-medium text-bad")}>
                {overdue && <span className="sr-only">{t("tasks.overduePrefix")}</span>}
                {dueToday ? t("calendar.today") : near === "week" ? weekdayDate(task.dueDate!, tz, dateLocale) : formatDueDate(task.dueDate!, tz, dateLocale)}
              </span>
            )}
            {showStatus && <span className="shrink-0">{t(STATUS_KEY[task.status])}</span>}
            {names.length > 0 && (
              <span className="truncate" title={labels?.join(", ")}>
                {names.join(", ")}
              </span>
            )}
          </span>
        )}
      </div>
    </li>
  );
}
