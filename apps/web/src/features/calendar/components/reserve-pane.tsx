"use client";

import type { Task } from "@my-day/types";
import { Button, Card, CardDescription, CardTitle, Skeleton, cn } from "@my-day/ui";
import { useDraggable } from "@dnd-kit/core";
import { inOrder } from "@/features/tasks/groups";
import { useOpenTasks } from "@/features/tasks/queries";
import { useI18n } from "@/lib/i18n";
import { formatDueDate, formatDuration } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";
import type { Held } from "../drag";
import { eventTitle } from "../labels";

const ROWS = 7;
const cardClass = "block w-full rounded-[14px] bg-elevated px-3 py-2.5 text-left";

/** Open tasks that wait for a place in the calendar. `taken` holds the titles that already have one. */
export function ReservePane({ taken, tz, onPick }: { taken: ReadonlySet<string>; tz: string; onPick: (task: Task) => void }) {
  const { t } = useI18n();
  const deletedIds = useDeletedIds();
  const open = useOpenTasks();
  const tasks = open.data?.items
    .filter((task) => !deletedIds.has(task.id) && !taken.has(eventTitle(task)))
    .sort(inOrder)
    .slice(0, ROWS);
  return (
    <Card aria-label={t("calendar.reserveTitle")} className="self-start">
      <CardTitle>{t("calendar.reserveTitle")}</CardTitle>
      <CardDescription className="mb-3 mt-1">{t("calendar.reserveHint")}</CardDescription>
      {open.isError && !tasks && (
        <Button variant="outline" size="sm" onClick={() => open.refetch()}>
          {t("common.retry")}
        </Button>
      )}
      {open.isPending && (
        <div aria-busy="true" className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[58px] rounded-[14px]" />
          ))}
        </div>
      )}
      {tasks?.length === 0 && <p className="text-[13px] text-muted">{t("calendar.reserveEmpty")}</p>}
      <ul data-flow className="flex flex-col gap-2">
        {tasks?.map((task) => (
          <TaskCard key={task.id} task={task} tz={tz} onPick={() => onPick(task)} />
        ))}
      </ul>
    </Card>
  );
}

/** Enter and Space open the form with the time to choose, so only a pointer drags this. */
function TaskCard({ task, tz, onPick }: { task: Task; tz: string; onPick: () => void }) {
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: `task:${task.id}`, data: { task } satisfies Held });
  return (
    <li ref={setNodeRef} data-row>
      <button
        type="button"
        {...listeners}
        onKeyDown={undefined}
        onClick={onPick}
        className={cn(
          cardClass,
          "cursor-grab select-none transition-[background-color,opacity] duration-200 [touch-action:manipulation] hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong",
          isDragging && "opacity-35",
        )}
      >
        <TaskText task={task} tz={tz} />
      </button>
    </li>
  );
}

/** The copy that follows the pointer. */
export function HeldTask({ task, tz }: { task: Task; tz: string }) {
  return (
    <div className={cn(cardClass, "shadow-pop")}>
      <TaskText task={task} tz={tz} />
    </div>
  );
}

function TaskText({ task, tz }: { task: Task; tz: string }) {
  const { t, locale, dateLocale } = useI18n();
  return (
    <>
      <span className="line-clamp-2 break-words text-[13px] font-medium leading-[18px]">{task.title}</span>
      <span className="mt-0.5 block text-xs text-fg-2">
        {task.estimatedDuration ? formatDuration(task.estimatedDuration, locale) : task.dueDate ? formatDueDate(task.dueDate, tz, dateLocale) : t("add.noDate")}
      </span>
    </>
  );
}
