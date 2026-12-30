"use client";

import type { Project, Task } from "@my-day/types";
import { Badge, Button, Card, CardHeader, CardTitle, Ring, Skeleton, StateMessage, buttonClass, cn } from "@my-day/ui";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { AddButton } from "@/components/add-button";
import { pageTitleClass } from "@/components/page-head";
import { Roll } from "@/components/roll";
import { RowsSkeleton } from "@/components/rows-skeleton";
import { useTags } from "@/components/tag-picker";
import { GROUP_TITLE, groupTasks } from "@/features/tasks/groups";
import { PRIORITY_KEY } from "@/features/tasks/labels";
import { useProjectTasks } from "@/features/tasks/queries";
import { TaskDialog, type TaskTarget } from "@/features/tasks/task-form";
import { TaskRow } from "@/features/tasks/task-row";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { FALLBACK_TIMEZONE, formatDate } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";
import { useMe } from "@/lib/use-session";
import { PROJECT_STATUS_TONE } from "./labels";
import { ProjectDialog } from "./project-form";

export function ProjectDetail({ id }: { id: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const project = useQuery({
    queryKey: ["projects", "detail", id],
    queryFn: () => api.projects.get(id),
    enabled: Boolean(id),
  });
  const tasks = useProjectTasks(id);
  const tags = useTags();
  const deletedIds = useDeletedIds();
  const [editing, setEditing] = useState<{ project: Project } | null>(null);
  const [target, setTarget] = useState<TaskTarget | null>(null);

  const groups = useMemo(
    () => groupTasks((tasks.data?.pages ?? []).flatMap((page) => page.items).filter((task) => !deletedIds.has(task.id)), tz),
    [tasks.data, deletedIds, tz],
  );
  const tagNames = (task: Task) => task.tagIds.flatMap((tagId) => tags.data?.find((tag) => tag.id === tagId)?.name ?? []);

  const back = (
    <Link href="/projects" aria-label={t("projects.back")} title={t("projects.back")} className={cn(buttonClass({ variant: "ghost", size: "icon" }), "-ml-2.5 text-fg md:-ml-2")}>
      <ArrowLeft className="h-[22px] w-[22px] md:h-[18px] md:w-[18px]" aria-hidden />
    </Link>
  );

  if (!id || project.isError) {
    return (
      <div>
        {back}
        <Card className="mt-2">
          <StateMessage
            tone="error"
            title={t("projects.openFailed")}
            hint={project.error?.message}
            action={
              id ? (
                <Button variant="outline" size="sm" onClick={() => project.refetch()}>
                  {t("common.retry")}
                </Button>
              ) : undefined
            }
          />
        </Card>
      </div>
    );
  }

  const p = project.data;
  return (
    <div className="grid content-start gap-3 md:gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_320px]">
      <div data-rise className="flex min-h-11 items-center gap-x-1 md:min-h-10 md:gap-x-1.5 min-[1180px]:col-span-2">
        {back}
        {p ? (
          <h1 className={cn(pageTitleClass, "min-w-0 break-words")}>{p.name}</h1>
        ) : (
          <Skeleton className="h-8 w-56" />
        )}
        <span className="ml-auto pl-2">
          <AddButton label={t("projects.addTask")} onClick={() => setTarget({ task: null })} />
        </span>
      </div>

      <Card aria-label={t("projects.progress")} className="self-start md:p-5 min-[1180px]:col-start-2">
        {p ? <Summary project={p} tz={tz} onEdit={() => setEditing({ project: p })} /> : <Skeleton className="h-[76px] min-[1180px]:h-80" />}
      </Card>

      <Card aria-label={t("projects.tasksTitle")} aria-busy={tasks.isFetching} className="self-start pb-2 md:pb-3 min-[1180px]:col-start-1 min-[1180px]:row-start-2">
        <CardHeader>
          <CardTitle>{t("projects.tasksTitle")}</CardTitle>
        </CardHeader>
        {tasks.isPending && <RowsSkeleton />}
        {tasks.isError && (
          <StateMessage
            tone="error"
            title={t("tasks.loadFailed")}
            hint={tasks.error.message}
            action={
              <Button variant="outline" size="sm" onClick={() => tasks.refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        )}
        {tasks.data && groups.length === 0 && (
          <StateMessage
            title={t("projects.noTasks")}
            hint={t("projects.noTasksHint")}
            action={
              <Button variant="secondary" size="sm" onClick={() => setTarget({ task: null })}>
                {t("projects.addTask")}
              </Button>
            }
          />
        )}
        <ul data-flow data-glide>
          {groups.flatMap(({ group, tasks: rows }) => [
            <li key={group} data-row data-out="none" className="pb-1 pt-3 text-[13px] font-semibold text-fg-2 md:text-[12.5px]">
              {t(GROUP_TITLE[group])}
            </li>,
            ...rows.map((task) => <TaskRow key={task.id} task={task} tz={tz} labels={tagNames(task)} onOpen={() => setTarget({ task })} />),
          ])}
        </ul>
        {tasks.hasNextPage && (
          <Button variant="outline" size="sm" className="my-3" disabled={tasks.isFetchingNextPage} onClick={() => tasks.fetchNextPage()}>
            {t("common.loadMore")}
          </Button>
        )}
      </Card>

      <TaskDialog target={target} tz={tz} onClose={() => setTarget(null)} projectId={id} />
      <ProjectDialog target={editing} tz={tz} onClose={() => setEditing(null)} onDeleted={() => router.push("/projects")} />
    </div>
  );
}

/** How far the project is, and what is known about it: a wide card on phones, a side panel where there is room. */
function Summary({ project: p, tz, onEdit }: { project: Project; tz: string; onEdit: () => void }) {
  const { t, dateLocale } = useI18n();
  const facts: [string, ReactNode][] = [
    [t("projects.statusLabel"), <Badge key="status" tone={PROJECT_STATUS_TONE[p.status]}>{t(`project.status.${p.status}`)}</Badge>],
    [t("projects.deadlineLabel"), p.deadline ? formatDate(p.deadline, dateLocale, { timeZone: tz, day: "numeric", month: "short", year: "numeric" }) : t("add.noDate")],
    [t("projects.priorityLabel"), t(PRIORITY_KEY[p.priority])],
  ];
  return (
    <>
      <div className="flex items-center gap-[18px] min-[1180px]:flex-col min-[1180px]:gap-4 min-[1180px]:pt-2">
        <Ring value={p.progressPercent / 100} size={156} width={15} label={t("projects.progressOf", { name: p.name })} className="w-[84px] min-[1180px]:w-[156px]">
          <span className="text-[17px] font-semibold tracking-[-0.02em] min-[1180px]:text-[32px]">
            <Roll>{`${p.progressPercent}%`}</Roll>
          </span>
        </Ring>
        <p className="min-w-0 flex-1 text-[15px] font-medium md:text-sm">
          <Roll className="whitespace-normal">{t("projects.count", { done: p.taskStats.completed, total: p.taskStats.total })}</Roll>
        </p>
        {/* On a phone only the pencil: "Редактировать" would push the count away. */}
        <Button variant="outline" size="sm" className="max-md:h-11 max-md:w-11 max-md:px-0 min-[1180px]:hidden" onClick={onEdit}>
          <Pencil className="h-4 w-4 md:h-3.5 md:w-3.5" aria-hidden /> <span className="max-md:sr-only">{t("common.edit")}</span>
        </Button>
      </div>
      <dl className="mt-3.5 border-t border-line pt-2">
        {facts.map(([name, value]) => (
          <div key={name} className="flex min-h-10 items-center justify-between gap-4 text-[15px] md:min-h-9 md:text-[13.5px]">
            <dt className="text-fg-2">{name}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {p.description && <p className="mt-2 whitespace-pre-wrap break-words border-t border-line pt-3.5 text-[15px] leading-relaxed text-fg-2 md:text-[13.5px]">{p.description}</p>}
      <Button variant="outline" className="mt-4 w-full max-[1179px]:hidden" onClick={onEdit}>
        <Pencil className="h-3.5 w-3.5" aria-hidden /> {t("common.edit")}
      </Button>
    </>
  );
}
