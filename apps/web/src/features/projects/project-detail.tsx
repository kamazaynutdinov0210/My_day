"use client";

import type { Project, Task } from "@my-day/types";
import { Badge, Button, Progress, Skeleton, StateMessage } from "@my-day/ui";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { EditDialog } from "@/components/edit-dialog";
import { PRIORITY_KEY } from "@/features/tasks/labels";
import { useProjectTasks } from "@/features/tasks/queries";
import { TaskDialog, TaskRow } from "@/features/tasks/tasks-page";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { formatDueDate } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";
import { PROJECT_STATUS_TONE } from "./labels";
import { ProjectForm } from "./project-form";
import { useDeleteProject } from "./use-delete-project";

const isClosed = (task: Task) => task.status === "COMPLETED" || task.status === "CANCELLED";

export function ProjectDetail({ id }: { id: string }) {
  const { t, dateLocale } = useI18n();
  const router = useRouter();
  const me = useQuery({ queryKey: ["me"], queryFn: api.auth.me });
  const tz = me.data?.timezone ?? "Asia/Tashkent";
  const project = useQuery({
    queryKey: ["projects", "detail", id],
    queryFn: () => api.projects.get(id),
    enabled: Boolean(id),
  });
  const tasks = useProjectTasks(id);
  const deletedIds = useDeletedIds();
  const deleteProject = useDeleteProject();
  const [editing, setEditing] = useState<Project | null>(null);
  const [taskTarget, setTaskTarget] = useState<Task | "new" | null>(null);
  const [confirming, setConfirming] = useState(false);

  // Open tasks first; the API order (due date) is kept inside each group.
  const items = useMemo(() => {
    const loaded = (tasks.data?.pages ?? []).flatMap((page) => page.items).filter((task) => !deletedIds.has(task.id));
    return [...loaded.filter((task) => !isClosed(task)), ...loaded.filter(isClosed)];
  }, [tasks.data, deletedIds]);

  const back = (
    <Link
      href="/projects"
      className="inline-flex w-fit items-center gap-1.5 rounded-md text-sm text-muted hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden /> {t("projects.back")}
    </Link>
  );

  if (!id || project.isError) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
        {back}
        <StateMessage
          tone="error"
          title={t("projects.openFailed")}
          hint={project.error?.message}
          action={id ? <Button variant="outline" size="sm" onClick={() => project.refetch()}>{t("common.retry")}</Button> : undefined}
        />
      </div>
    );
  }

  const p = project.data;
  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      {back}
      {!p ? (
        <div className="space-y-3" aria-busy="true"><Skeleton className="h-9 w-64" /><Skeleton className="h-28" /></div>
      ) : (
        <>
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="text-3xl font-semibold tracking-tight break-words">{p.name}</h1>
              {p.description && <p className="mt-1 text-sm whitespace-pre-wrap text-muted">{p.description}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge tone={PROJECT_STATUS_TONE[p.status]}>{t(`project.status.${p.status}` as MessageKey)}</Badge>
                <Badge tone={p.priority === "URGENT" ? "bad" : p.priority === "HIGH" ? "warn" : "muted"}>
                  {t("projects.prioritySuffix", { priority: t(PRIORITY_KEY[p.priority]) })}
                </Badge>
              </div>
            </div>
            {confirming ? (
              <span className="flex flex-wrap items-center gap-1.5 text-sm">
                <span className="text-bad">{t("projects.deleteAsk")}</span>
                <Button variant="destructive" size="sm" onClick={() => { deleteProject(p); router.push("/projects"); }}>
                  {t("common.delete")}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>{t("common.cancel")}</Button>
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <Button variant="outline" onClick={() => setEditing(p)}>
                  <Pencil className="h-4 w-4" aria-hidden /> {t("common.edit")}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 text-muted hover:text-bad"
                  aria-label={t("projects.deleteAria", { name: p.name })}
                  onClick={() => setConfirming(true)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              </span>
            )}
          </header>

          <section className="rounded-lg border border-line bg-card p-4" aria-label={t("projects.progress")}>
            <Progress value={p.progressPercent} label={t("projects.progressOf", { name: p.name })} />
            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                [t("projects.progress"), `${p.progressPercent}%`],
                [t("projects.statTotal"), p.taskStats.total],
                [t("projects.statDone"), p.taskStats.completed],
                [t("projects.due"), p.deadline ? formatDueDate(p.deadline, tz, dateLocale) : "—"],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </>
      )}

      <section aria-label={t("projects.tasksTitle")} className="rounded-lg border border-line bg-card p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-base font-medium">{t("projects.tasksTitle")}</h2>
          <Button size="sm" onClick={() => setTaskTarget("new")}>
            <Plus className="h-3.5 w-3.5" aria-hidden /> {t("projects.addTask")}
          </Button>
        </div>
        {tasks.isPending && <div className="space-y-3" aria-busy="true"><Skeleton className="h-6" /><Skeleton className="h-6 w-2/3" /></div>}
        {tasks.isError && (
          <StateMessage tone="error" title={t("tasks.loadFailed")} hint={tasks.error.message}
            action={<Button variant="outline" size="sm" onClick={() => tasks.refetch()}>{t("common.retry")}</Button>} />
        )}
        {tasks.data && items.length === 0 && <StateMessage title={t("projects.noTasks")} hint={t("projects.noTasksHint")} />}
        {items.length > 0 && (
          <ul className="divide-y divide-line">
            {items.map((task) => (
              <TaskRow key={task.id} task={task} tz={tz} dateLocale={dateLocale} onOpen={() => setTaskTarget(task)} />
            ))}
          </ul>
        )}
        {tasks.hasNextPage && (
          <Button variant="outline" size="sm" className="mt-3" disabled={tasks.isFetchingNextPage} onClick={() => tasks.fetchNextPage()}>
            {t("common.loadMore")}
          </Button>
        )}
      </section>

      <TaskDialog target={taskTarget} tz={tz} onClose={() => setTaskTarget(null)} projectId={id} />
      <EditDialog target={editing} onClose={() => setEditing(null)} title={t("projects.edit")}>
        {(item, form) => (
          <ProjectForm project={item} tz={tz} onSaved={form.close} onCancel={form.cancel} onDirtyChange={form.onDirtyChange} />
        )}
      </EditDialog>
    </div>
  );
}
