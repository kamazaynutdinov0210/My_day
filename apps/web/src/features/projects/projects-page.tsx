"use client";

import type { Project, ProjectStatus, Task } from "@my-day/types";
import { Badge, Button, Card, Ring, Segmented, Skeleton, StateMessage, cn } from "@my-day/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FolderKanban, ListFilter, Pencil, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AddButton } from "@/components/add-button";
import { ChipSelect } from "@/components/chip-select";
import { PageHead } from "@/components/page-head";
import { inOrder } from "@/features/tasks/groups";
import { tabStatuses } from "@/features/tasks/labels";
import { useOpenTasks } from "@/features/tasks/queries";
import { TaskDialog, type TaskTarget } from "@/features/tasks/task-form";
import { TaskRow } from "@/features/tasks/task-row";
import { useLeaving } from "@/features/tasks/use-leaving";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { FALLBACK_TIMEZONE } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";
import { useMe } from "@/lib/use-session";
import { PROJECT_STATUSES, PROJECT_STATUS_TONE } from "./labels";
import { ProjectDialog } from "./project-form";
import { ProjectLine } from "./project-line";

/** Tasks shown on a card. */
const NEXT = 2;

export function ProjectsPage() {
  const { t } = useI18n();
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const deletedIds = useDeletedIds();
  const [status, setStatus] = useState<ProjectStatus | "">("");
  const [editing, setEditing] = useState<{ project: Project | null } | null>(null);
  const [task, setTask] = useState<TaskTarget | null>(null);
  const { withLeaving, onDone } = useLeaving();

  const projects = useQuery({
    queryKey: ["projects", "list", status],
    queryFn: () => api.projects.list({ page: 1, pageSize: 100, status: status ? [status] : undefined }),
    placeholderData: keepPreviousData,
  });
  const items = (projects.data?.items ?? []).filter((p) => !deletedIds.has(p.id));
  const open = useOpenTasks().data;
  const tasks = withLeaving(open?.items ?? []).sort(inOrder);

  const choices = [{ value: "" as const, label: t("tasks.tab.all") }, ...PROJECT_STATUSES.map((s) => ({ value: s, label: t(`project.status.${s}`) }))];
  return (
    <div>
      <PageHead title={t("nav.projects")} className="max-md:gap-x-1">
        <Segmented label={t("projects.filterByStatus")} className="ml-auto max-md:hidden md:max-xl:hidden" value={status} onChange={setStatus} options={choices} />
        <ChipSelect
          label={t("projects.filterByStatus")}
          icon={ListFilter}
          phoneIcon={SlidersHorizontal}
          className="ml-auto xl:hidden"
          value={status}
          onChange={(value) => setStatus(value as ProjectStatus | "")}
          options={choices.map((c) => (c.value ? c : { ...c, label: t("projects.allStatuses") }))}
        />
        <AddButton label={t("projects.new")} onClick={() => setEditing({ project: null })} />
      </PageHead>

      {projects.isPending && (
        <div className="grid gap-3 md:gap-4 min-[1180px]:grid-cols-2" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="flex items-center gap-[18px] md:p-5">
              <Skeleton className="h-[76px] w-[76px] rounded-full" />
              <span className="flex-1 space-y-2.5">
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-4 w-1/3" />
              </span>
            </Card>
          ))}
        </div>
      )}
      {projects.isError && (
        <Card>
          <StateMessage
            tone="error"
            title={t("projects.loadFailed")}
            hint={projects.error.message}
            action={
              <Button variant="outline" size="sm" onClick={() => projects.refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        </Card>
      )}
      {projects.data && items.length === 0 && (
        <Card>
          <StateMessage
            align="center"
            icon={<FolderKanban className="h-5 w-5" aria-hidden />}
            title={t(status ? "projects.emptyFiltered" : "projects.emptyTitle")}
            hint={status ? undefined : t("projects.emptyHint")}
            action={
              !status && (
                <Button size="sm" onClick={() => setEditing({ project: null })}>
                  {t("projects.new")}
                </Button>
              )
            }
          />
        </Card>
      )}
      <ul data-flow className={cn("grid gap-3 transition-opacity duration-200 md:gap-4 min-[1180px]:grid-cols-2", projects.isPlaceholderData && "opacity-60")}>
        {items.map((p) => (
          <ProjectCard
            key={p.id}
            project={p}
            tz={tz}
            next={tasks.filter((x) => x.projectId === p.id)}
            complete={open && open.pagination.totalPages <= 1}
            onEdit={() => setEditing({ project: p })}
            onOpenTask={(x) => setTask({ task: x })}
            onTicked={onDone}
          />
        ))}
      </ul>

      <ProjectDialog target={editing} tz={tz} onClose={() => setEditing(null)} />
      <TaskDialog target={task} tz={tz} onClose={() => setTask(null)} />
    </div>
  );
}

/** The name opens the project from anywhere on the upper half of the card. */
function ProjectCard({
  project: p,
  tz,
  next,
  complete,
  onEdit,
  onOpenTask,
  onTicked,
}: {
  project: Project;
  tz: string;
  /** Its open tasks among those that were loaded for all cards together. */
  next: Task[];
  /** Whether those were all open tasks there are; undefined while they load. */
  complete?: boolean;
  onEdit: () => void;
  onOpenTask: (task: Task) => void;
  onTicked: (task: Task, done: boolean) => void;
}) {
  const { t } = useI18n();
  const deletedIds = useDeletedIds();
  // With very many open tasks a project can be missing from the common list. Then the card asks for its own.
  const own = useQuery({
    queryKey: ["tasks", "next", p.id],
    queryFn: () => api.tasks.list({ projectId: p.id, status: tabStatuses("active"), pageSize: NEXT }),
    enabled: complete === false && next.length === 0 && p.taskStats.total > p.taskStats.completed,
  });
  const known = complete || next.length > 0 || own.data !== undefined || p.taskStats.total === p.taskStats.completed;
  const rows = (next.length ? next : (own.data?.items ?? [])).filter((task) => !deletedIds.has(task.id)).slice(0, NEXT);
  return (
    <Card as="li" data-row className="flex flex-col md:p-5">
      {/* On phones the chips stand under the name, so that the name keeps its room. */}
      <div className="relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 md:grid-cols-[auto_minmax(0,1fr)_auto_auto] md:gap-x-[18px]">
        <Ring value={p.progressPercent / 100} size={76} width={8} label={t("projects.progressOf", { name: p.name })} className="row-span-2 md:row-span-1">
          <span className="text-[15px] font-semibold">{p.progressPercent}%</span>
        </Ring>
        <div className="min-w-0">
          <h2 className="line-clamp-2 break-words text-[17px] font-semibold leading-snug tracking-[-0.012em]">
            <Link
              href={`/projects/view?id=${encodeURIComponent(p.id)}`}
              className="outline-none after:absolute after:-inset-2 after:rounded-lg after:content-[''] hover:underline hover:decoration-control hover:underline-offset-4 focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-accent-strong"
            >
              {p.name}
            </Link>
          </h2>
          <ProjectLine project={p} tz={tz} className="mt-0.5" />
          {p.description && <p className="mt-0.5 truncate text-[13px] text-muted max-md:hidden">{p.description}</p>}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="z-10 -mr-3 -mt-2 self-start md:col-start-4 md:-ml-3.5 md:-mr-2 md:-mt-1.5"
          aria-label={t("projects.editAria", { name: p.name })}
          onClick={onEdit}
        >
          <Pencil className="h-4 w-4 md:h-[15px] md:w-[15px]" aria-hidden />
        </Button>
        <div className="col-span-2 col-start-2 mt-2 flex flex-wrap gap-1.5 md:col-span-1 md:col-start-3 md:row-start-1 md:mt-0 md:flex-col md:items-end md:self-start">
          <Badge tone={PROJECT_STATUS_TONE[p.status]}>{t(`project.status.${p.status}`)}</Badge>
          {(p.priority === "URGENT" || p.priority === "HIGH") && (
            <Badge tone={p.priority === "URGENT" ? "bad" : "warn"}>
              <span aria-hidden>{t(`task.priority.${p.priority}`)}</span>
              <span className="sr-only">{t("projects.prioritySuffix", { priority: t(`task.priority.${p.priority}`) })}</span>
            </Badge>
          )}
        </div>
      </div>
      <div className="mt-4 border-t border-line pt-1.5">
        {rows.length > 0 ? (
          <ul data-flow data-glide>
            {rows.map((task) => (
              <TaskRow key={task.id} compact task={task} tz={tz} onOpen={() => onOpenTask(task)} onDone={onTicked} />
            ))}
          </ul>
        ) : (
          <p className="flex min-h-11 items-center text-sm text-muted">
            {known && t(p.taskStats.total ? "projects.noOpen" : "projects.noTasks")}
          </p>
        )}
      </div>
    </Card>
  );
}
