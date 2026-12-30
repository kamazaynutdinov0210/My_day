"use client";

import type { Task } from "@my-day/types";
import { Button, Card, CardHeader, CardTitle, StateMessage, cardLinkClass } from "@my-day/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Roll } from "@/components/roll";
import { RowsSkeleton } from "@/components/rows-skeleton";
import { TaskRow, useTaskLabels } from "@/features/tasks/task-row";
import { useI18n } from "@/lib/i18n";
import { useDeletedIds } from "@/lib/undoable-delete";
import { useUi } from "@/stores/ui";
import { useActiveTasks, useTasksDueBefore } from "../queries";

/** Enough for a day; the rest is one click away. */
const ROWS = 6;

const byDate = (a: Task, b: Task) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");

/** What is due today, with overdue tasks first. Free lines go to the tasks that come after it. */
export function TasksCard({ range, tz }: { range: { from: string; to: string }; tz: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const ask = useUi((s) => s.ask);
  const setAddOpen = useUi((s) => s.setAddOpen);
  const due = useTasksDueBefore(range.to);
  const active = useActiveTasks();
  const labels = useTaskLabels();
  const deleted = useDeletedIds();
  // Tasks ticked here stay in sight, struck through, until the page is left.
  const [ticked, setTicked] = useState<Task[]>([]);

  const hidden = new Set([...deleted, ...ticked.map((task) => task.id)]);
  const today = (due.data?.items ?? []).filter((task) => !hidden.has(task.id)).slice(0, ROWS);
  const dueIds = new Set(due.data?.items.map((task) => task.id));
  const later = (active.data?.items ?? [])
    .filter((task) => !hidden.has(task.id) && !dueIds.has(task.id))
    .sort(byDate)
    .slice(0, Math.max(0, ROWS - 1 - today.length));
  const total = active.data?.pagination.totalItems ?? 0;

  const row = (task: Task) => (
    <TaskRow
      key={task.id}
      task={task}
      tz={tz}
      labels={labels(task)}
      compact
      onOpen={() => {
        ask({ href: "/tasks", open: task.id });
        router.push("/tasks");
      }}
      onDone={(item, done) => setTicked((list) => [...list.filter((x) => x.id !== item.id), ...(done ? [{ ...item, status: "COMPLETED" as const }] : [])])}
    />
  );

  const failed = due.error ?? active.error;
  const ready = due.data && active.data;
  return (
    <Card className="pb-2 md:pb-3">
      <CardHeader>
        <CardTitle>{t("dashboard.todayTasks")}</CardTitle>
        <Link href="/tasks" className={cardLinkClass}>
          {t("tasks.tab.all")} {ready && <Roll>{total}</Roll>}
        </Link>
      </CardHeader>
      {!ready && !failed && <RowsSkeleton />}
      {failed && (
        <StateMessage
          tone="error"
          title={t("dashboard.tasksFailed")}
          hint={failed.message}
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void due.refetch();
                void active.refetch();
              }}
            >
              {t("dashboard.retry")}
            </Button>
          }
        />
      )}
      {ready && today.length + later.length + ticked.length === 0 && (
        <StateMessage
          title={t("dashboard.noTasksTitle")}
          hint={t("dashboard.noTasksHint")}
          action={
            <Button variant="secondary" size="sm" onClick={() => setAddOpen(true)}>
              {t("tasks.new")}
            </Button>
          }
        />
      )}
      {ready && today.length + later.length + ticked.length > 0 && (
        <ul data-flow data-glide className="mt-1.5">
          {today.map(row)}
          {today.length === 0 && ticked.length === 0 && (
            <li key="none" data-row className="flex min-h-11 items-center text-[15px] text-muted md:text-sm">
              {t("dashboard.noTasksToday")}
            </li>
          )}
          {ticked.map(row)}
          {later.length > 0 && (
            <li key="later" data-row data-out="none" className="pb-1 pt-3 text-[13px] font-semibold text-fg-2 md:text-[12.5px]">
              {t("dashboard.laterTasks")}
            </li>
          )}
          {later.map(row)}
        </ul>
      )}
    </Card>
  );
}
