"use client";

import type { TaskStatus } from "@my-day/types";
import { Badge, Button, Progress, Skeleton, StateMessage, cn } from "@my-day/ui";
import type { Translate } from "@/lib/i18n";
import { useQuery } from "@tanstack/react-query";
import { Check, Clock, Flag, Hourglass, LayoutGrid, Square } from "lucide-react";
import { useState, type ComponentType } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";

const ACTIVE = ["TODO", "IN_PROGRESS", "WAITING"] as const;
/** Everything still to be done; cancelled tasks are not part of the plan. */
const OPEN: TaskStatus[] = ["BACKLOG", ...ACTIVE];
const GRID_SIZE = 36;

type Filter = "all" | "active" | "done";

const FILTER_KEY: Record<Filter, MessageKey> = {
  active: "tasks.tab.active",
  done: "tasks.tab.done",
  all: "tasks.tab.all",
};

function tileKind(
  t: Translate,
  task: { status: string; priority: string },
): {
  Icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  label: string;
  className: string;
} {
  if (task.status === "COMPLETED")
    return { Icon: Check, label: t("plans.kindCompleted"), className: "border-good/40 bg-good/20 text-good" };
  if (task.status === "IN_PROGRESS")
    return { Icon: Clock, label: t("plans.kindInProgress"), className: "border-accent-strong/40 bg-accent/20 text-accent-strong" };
  if (task.status === "WAITING")
    return { Icon: Hourglass, label: t("plans.kindWaiting"), className: "border-line bg-elevated text-muted" };
  if (task.priority === "URGENT" || task.priority === "HIGH")
    return {
      Icon: Flag,
      label: t("plans.kindPriority", { level: t(`task.priority.${task.priority}` as MessageKey) }),
      className: "border-bad/40 bg-bad/10 text-bad",
    };
  return { Icon: Square, label: t("plans.kindToDo"), className: "border-line bg-elevated text-muted" };
}

export default function PlansPage() {
  const { t } = useI18n();
  const [filter, setFilter] = useState<Filter>("active");
  const tasks = useQuery({
    queryKey: ["tasks", "plans", filter],
    queryFn: () =>
      api.tasks.list({
        status: filter === "done" ? ["COMPLETED", "CANCELLED"] : filter === "all" ? undefined : [...ACTIVE],
        pageSize: GRID_SIZE,
      }),
    staleTime: 15_000,
  });

  const items = tasks.data?.items ?? [];
  // Progress covers the whole plan, not only the filtered tiles on screen.
  const totals = useQuery({
    queryKey: ["tasks", "plans", "totals"],
    queryFn: async () => {
      const count = async (status: TaskStatus[]) => (await api.tasks.list({ status, pageSize: 1 })).pagination.totalItems;
      const [open, done] = await Promise.all([count(OPEN), count(["COMPLETED"])]);
      return { total: open + done, done };
    },
    staleTime: 15_000,
  });
  const totalCount = totals.data?.total ?? 0;
  const doneCount = totals.data?.done ?? 0;
  const progress = totalCount ? Math.round((doneCount / totalCount) * 100) : 0;

  const legend: { Icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>; label: string; className: string }[] = [
    { Icon: Check, label: t("plans.kindCompleted"), className: "border-good/40 bg-good/20 text-good" },
    { Icon: Clock, label: t("plans.kindInProgress"), className: "border-accent-strong/40 bg-accent/20 text-accent-strong" },
    { Icon: Flag, label: t("plans.kindHighUrgent"), className: "border-bad/40 bg-bad/10 text-bad" },
    { Icon: Hourglass, label: t("plans.kindWaiting"), className: "border-line bg-elevated text-muted" },
    { Icon: Square, label: t("plans.kindToDoOther"), className: "border-line bg-elevated text-muted" },
  ];

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t("nav.plans")}</h1>
          <p className="mt-1 text-sm text-muted">{t("plans.subtitle")}</p>
        </div>
        <div role="group" aria-label={t("plans.filterAria")} className="flex gap-1 rounded-lg border border-line bg-card p-1">
          {(Object.keys(FILTER_KEY) as Filter[]).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={cn(
                "cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                filter === value ? "bg-btn text-btn-fg" : "text-muted hover:bg-hover hover:text-fg",
              )}
            >
              {t(FILTER_KEY[value])}
            </button>
          ))}
        </div>
      </header>

      {/* Square visualization */}
      <div className="mx-auto aspect-square w-full max-w-md">
        <div
          className="grid h-full w-full grid-cols-6 gap-1.5 rounded-lg border border-line bg-card p-3"
          role="img"
          aria-label={
            tasks.isPending
              ? t("plans.gridLoading")
              : t("plans.gridLabel", {
                  count: totalCount,
                  done: doneCount,
                  progress,
                  list: items.slice(0, GRID_SIZE).map((task) => `${task.title} (${tileKind(t, task).label})`).join(", "),
                })
          }
        >
          {tasks.isPending &&
            Array.from({ length: GRID_SIZE }).map((_, i) => <Skeleton key={i} className="aspect-square rounded-md" />)}
          {!tasks.isPending &&
            items.slice(0, GRID_SIZE).map((task) => {
              const kind = tileKind(t, task);
              return (
                <div
                  key={task.id}
                  title={t("plans.titleHover", { title: task.title, kind: kind.label })}
                  className={cn("flex aspect-square items-center justify-center rounded-md border transition-colors", kind.className)}
                >
                  <kind.Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden />
                </div>
              );
            })}
          {!tasks.isPending &&
            Array.from({ length: Math.max(0, GRID_SIZE - items.length) }).map((_, i) => (
              <div key={`empty-${i}`} className="aspect-square rounded-md border border-dashed border-line/30" aria-hidden />
            ))}
        </div>
      </div>

      {/* Legend — meaning is never carried by color alone */}
      <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-muted" aria-label={t("plans.legendAria")}>
        {legend.map(({ Icon, label, className }) => (
          <li key={label} className="flex items-center gap-1.5">
            <span className={cn("flex h-5 w-5 items-center justify-center rounded border", className)} aria-hidden>
              <Icon className="h-3 w-3" aria-hidden />
            </span>
            {label}
          </li>
        ))}
      </ul>

      <div className="mx-auto w-full max-w-md">
        <div className="mb-1.5 flex items-center justify-between text-sm">
          <span className="text-muted">{t("plans.countsLine", { count: totalCount, done: doneCount })}</span>
          <span className="font-medium font-mono tabular-nums">{t("plans.percentComplete", { progress })}</span>
        </div>
        <Progress value={progress} label={t("plans.completionLabel")} />
      </div>

      {tasks.isError && (
        <StateMessage
          tone="error"
          title={t("plans.loadFailed")}
          hint={tasks.error.message}
          action={
            <Button variant="outline" size="sm" onClick={() => tasks.refetch()}>
              {t("common.retry")}
            </Button>
          }
        />
      )}

      {!tasks.isPending && !tasks.isError && items.length === 0 && (
        <StateMessage
          icon={<LayoutGrid className="h-5 w-5" aria-hidden />}
          align="center"
          title={t("plans.emptyTitle")}
          hint={t("plans.emptyHint")}
        />
      )}

      {/* Readable list equivalent of the tile grid */}
      {!tasks.isPending && items.length > 0 && (
        <section aria-label={t("plans.listLabel")} className="mx-auto w-full max-w-2xl">
          <h2 className="mb-2 text-sm font-medium text-muted">{t("plans.listLabel")}</h2>
          <ul className="divide-y divide-line rounded-lg border border-line bg-card">
            {items.map((task) => (
              <li key={task.id} className="flex items-center gap-2.5 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{task.title}</span>
                {(task.priority === "URGENT" || task.priority === "HIGH") && (
                  <Badge tone={task.priority === "URGENT" ? "bad" : "warn"} className="shrink-0">
                    {t(`task.priority.${task.priority}` as MessageKey)}
                  </Badge>
                )}
                <Badge
                  tone={task.status === "COMPLETED" ? "good" : task.status === "IN_PROGRESS" ? "accent" : "outline"}
                  className="shrink-0"
                >
                  {t(`task.status.${task.status}` as MessageKey)}
                </Badge>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
