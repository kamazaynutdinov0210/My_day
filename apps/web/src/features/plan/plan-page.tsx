"use client";

import type { Task } from "@my-day/types";
import { Button, Card, CardTitle, Progress, Segmented, Skeleton, StateMessage, cn, toneMix } from "@my-day/ui";
import { LayoutGrid } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ListHeading } from "@/components/list-row";
import { PageHead } from "@/components/page-head";
import { Roll } from "@/components/roll";
import { TAB_KEY, type TaskTab } from "@/features/tasks/labels";
import { TaskDialog, type TaskTarget } from "@/features/tasks/task-form";
import { TaskRow, useTaskLabels } from "@/features/tasks/task-row";
import { useLeaving } from "@/features/tasks/use-leaving";
import { useI18n } from "@/lib/i18n";
import { FALLBACK_TIMEZONE, formatDueDate } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";
import { useMedia } from "@/lib/use-media";
import { useMe } from "@/lib/use-session";
import { KIND, PLAN_KINDS, inPlanOrder, kindOf } from "./kinds";
import { usePlanCounts, usePlanTasks, type PlanCounts } from "./queries";

const TABS: TaskTab[] = ["active", "done", "all"];
/** The board never looks smaller than this. */
const BOARD = 36;

export function PlanPage() {
  const { t } = useI18n();
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const phone = useMedia("(max-width: 767px)");
  const wide = useMedia("(min-width: 1180px)");
  const labels = useTaskLabels();
  const deletedIds = useDeletedIds();
  const { withLeaving, onDone } = useLeaving();
  const [tab, setTab] = useState<TaskTab>("active");
  const [target, setTarget] = useState<TaskTarget | null>(null);

  const list = usePlanTasks(tab);
  const loaded = list.data?.pages.flatMap((page) => page.items) ?? [];
  const tasks = (tab === "active" ? withLeaving(loaded) : loaded).filter((task) => !deletedIds.has(task.id));
  const groups = inPlanOrder(tasks);
  const gone = loaded.filter((task) => deletedIds.has(task.id));
  const total = (list.data?.pages[0]?.pagination.totalItems ?? 0) - gone.length;

  const columns = phone ? 6 : wide && tasks.length > BOARD ? 12 : 9;
  const cells = Math.max(BOARD, Math.ceil(tasks.length / columns) * columns);
  const board = (children: ReactNode) => (
    <ul aria-hidden data-flow className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {children}
    </ul>
  );

  const fade = cn("transition-opacity duration-200", list.isPlaceholderData && "opacity-60");
  return (
    <div>
      <PageHead title={t("nav.plans")}>
        <p className="on-scene text-sm max-md:-mt-1 max-md:w-full">{t("plans.subtitle")}</p>
        <Segmented className="md:ml-auto" label={t("plans.filterAria")} value={tab} onChange={setTab} options={TABS.map((value) => ({ value, label: t(TAB_KEY[value]) }))} />
      </PageHead>

      <div className="grid gap-3 md:gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_340px]">
        <Card aria-label={t("nav.plans")} aria-busy={list.isFetching} className={cn("min-w-0 self-start md:p-5", fade)}>
          {list.isPending && board(Array.from({ length: BOARD }, (_, i) => <Skeleton key={i} className="aspect-square rounded-[14px]" />))}
          {list.isError && !list.data && (
            <StateMessage
              tone="error"
              title={t("plans.loadFailed")}
              hint={list.error.message}
              action={
                <Button variant="outline" size="sm" onClick={() => void list.refetch()}>
                  {t("common.retry")}
                </Button>
              }
            />
          )}
          {list.data && tasks.length === 0 && (
            <StateMessage
              align="center"
              icon={<LayoutGrid className="h-5 w-5" aria-hidden />}
              title={t("plans.emptyTitle")}
              hint={t("plans.emptyHint")}
              action={
                tab !== "done" && (
                  <Button size="sm" onClick={() => setTarget({ task: null })}>
                    {t("tasks.new")}
                  </Button>
                )
              }
            />
          )}
          {/* A picture of the plan and a shortcut for the pointer. The list below says the same in words. */}
          {tasks.length > 0 &&
            board([
              ...groups
                .flatMap((g) => g.tasks)
                .map((task, i) => <Tile key={task.id} task={task} tz={tz} toLeft={i % columns >= columns / 2} onOpen={() => setTarget({ task })} />),
              ...Array.from({ length: cells - tasks.length }, (_, i) => (
                <li key={`empty ${i}`} data-row data-out="none" className="aspect-square rounded-[14px] border border-dashed border-line" />
              )),
            ])}
          {list.hasNextPage && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm text-fg-2">
              {t("plans.shown", { count: tasks.length, total })}
              <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                {t("common.loadMore")}
              </Button>
            </div>
          )}
        </Card>

        <div className="min-[1180px]:col-start-2 min-[1180px]:row-span-2 min-[1180px]:row-start-1">
          <Summary gone={gone} />
        </div>

        {tasks.length > 0 && (
          <Card aria-label={t("plans.listLabel")} className={cn("min-w-0 py-2 md:py-2.5", fade)}>
            <ul data-flow data-glide>
              {groups.flatMap(({ kind, tasks: rows }) => {
                const { icon: Icon, label } = KIND[kind];
                return [
                  <ListHeading key={kind}>
                    <span className="flex items-center gap-1.5">
                      <Icon className="h-3.5 w-3.5" aria-hidden /> {t(label)}
                    </span>
                  </ListHeading>,
                  ...rows.map((task) => <TaskRow key={task.id} task={task} tz={tz} labels={labels(task)} onOpen={() => setTarget({ task })} onDone={onDone} />),
                ];
              })}
            </ul>
          </Card>
        )}
      </div>

      <TaskDialog target={target} tz={tz} onClose={() => setTarget(null)} />
    </div>
  );
}

function Tile({ task, tz, toLeft, onOpen }: { task: Task; tz: string; toLeft: boolean; onOpen: () => void }) {
  const { t, dateLocale } = useI18n();
  const { icon: Icon, label, tone } = KIND[kindOf(task)];
  return (
    <li data-row className="group relative">
      <button
        type="button"
        tabIndex={-1}
        onClick={onOpen}
        style={toneMix(tone)}
        className="grid aspect-square w-full cursor-pointer place-items-center rounded-[14px] outline-none transition-[background-color] duration-200 [background-color:color-mix(in_srgb,rgb(var(--c))_var(--mix,26%),rgb(var(--base)))] hover:[--mix:46%]"
      >
        <Icon className={cn("h-5 w-5 md:h-[18px] md:w-[18px]", task.status === "CANCELLED" && "opacity-60")} strokeWidth={1.75} />
      </button>
      <span
        className={cn(
          "pointer-events-none absolute bottom-full z-50 mb-1.5 w-max max-w-[240px] rounded-[10px] border border-line bg-card px-2.5 py-1.5 text-xs opacity-0 shadow-pop transition-opacity duration-150 group-hover:opacity-100 max-md:hidden",
          toLeft ? "right-0" : "left-0",
        )}
      >
        <span className="line-clamp-2 break-words font-medium">{task.title}</span>
        <span className="text-fg-2">{[t(label), task.dueDate && formatDueDate(task.dueDate, tz, dateLocale)].filter(Boolean).join(", ")}</span>
      </span>
    </li>
  );
}

/** The whole plan in numbers. It also explains the icons on the tiles. */
function Summary({ gone }: { gone: Task[] }) {
  const { t } = useI18n();
  const counts = usePlanCounts();
  const kinds = PLAN_KINDS.filter((kind): kind is keyof PlanCounts => kind !== "cancelled");
  // A deleted task can still be brought back, so the server still counts it.
  const count = (kind: keyof PlanCounts) => (counts.data?.[kind] ?? 0) - gone.filter((task) => kindOf(task) === kind).length;
  const done = count("done");
  const total = kinds.reduce((sum, kind) => sum + count(kind), 0);
  // "100%" only when nothing is left.
  const progress = total === 0 ? 0 : done === total ? 100 : Math.min(99, Math.round((done / total) * 100));
  if (counts.isError && !counts.data) return null;
  return (
    <Card className="md:p-5 min-[1180px]:sticky min-[1180px]:top-16" aria-busy={counts.isPending}>
      {counts.data ? (
        <>
          <CardTitle>
            <Roll>{t("plans.percentComplete", { progress })}</Roll>
          </CardTitle>
          <Progress value={progress} label={t("plans.completionLabel")} className="mb-2 mt-3" />
          <dl className="grid gap-x-8 text-[15px] sm:grid-cols-2 md:text-sm min-[1180px]:grid-cols-1">
            {kinds.map((kind) => {
              const { icon: Icon, label } = KIND[kind];
              return (
                <div key={kind} className="flex min-h-10 items-center gap-2.5 border-line [&+&]:border-t sm:[&:nth-child(2)]:border-t-0 min-[1180px]:[&:nth-child(2)]:border-t">
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
                  <dt className="min-w-0 flex-1">{t(label)}</dt>
                  <dd className="font-medium">
                    <Roll>{count(kind)}</Roll>
                  </dd>
                </div>
              );
            })}
          </dl>
        </>
      ) : (
        <div className="space-y-3.5">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-1.5" />
          <Skeleton className="h-28" />
        </div>
      )}
    </Card>
  );
}
