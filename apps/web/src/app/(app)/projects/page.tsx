"use client";

import type { Project, ProjectStatus } from "@my-day/types";
import { Badge, Button, Card, CardContent, Progress, Skeleton, StateMessage, fieldClass } from "@my-day/ui";
import { useQuery } from "@tanstack/react-query";
import { FolderKanban, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EditDialog } from "@/components/edit-dialog";
import { PROJECT_STATUSES, PROJECT_STATUS_TONE } from "@/features/projects/labels";
import { ProjectForm } from "@/features/projects/project-form";
import { useDeleteProject } from "@/features/projects/use-delete-project";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { formatDate } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";

export default function ProjectsPage() {
  const { t, dateLocale } = useI18n();
  const deletedIds = useDeletedIds();
  const deleteProject = useDeleteProject();
  const [editing, setEditing] = useState<Project | null>(null);
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | "">("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const me = useQuery({ queryKey: ["me"], queryFn: api.auth.me });
  const tz = me.data?.timezone ?? "Asia/Tashkent";

  const projects = useQuery({
    queryKey: ["projects", statusFilter],
    queryFn: () => api.projects.list({ page: 1, pageSize: 50, status: statusFilter ? [statusFilter] : undefined }),
  });

  const items = (projects.data?.items ?? []).filter((p) => !deletedIds.has(p.id));

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t("nav.projects")}</h1>
          <p className="mt-1 text-sm text-muted">{t("projects.subtitle")}</p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted">{t("projects.statusLabel")}</span>
          <select
            aria-label={t("projects.filterByStatus")}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ProjectStatus | "")}
            className={`${fieldClass} w-auto min-w-36`}
          >
            <option value="">{t("projects.allStatuses")}</option>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`project.status.${s}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
      </header>

      <Card>
        <CardContent className="pt-5">
          <ProjectForm tz={tz} />
        </CardContent>
      </Card>

      {projects.isPending && (
        <div className="grid gap-3 sm:grid-cols-2" aria-busy="true">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
      )}

      {projects.isError && (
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
      )}

      {!projects.isPending && !projects.isError && items.length === 0 && (
        <StateMessage
          icon={<FolderKanban className="h-5 w-5" aria-hidden />}
          title={statusFilter ? t("projects.emptyFiltered") : t("projects.emptyTitle")}
          hint={t("projects.emptyHint")}
        />
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {items.map((p) => (
          <Card key={p.id} className="flex flex-col">
            <CardContent className="flex flex-1 flex-col gap-3 pt-5">
              <div className="flex items-start justify-between gap-3">
                <h2 className="min-w-0 font-medium break-words">
                  <Link
                    href={`/projects/view?id=${encodeURIComponent(p.id)}`}
                    className="rounded-sm hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong"
                  >
                    {p.name}
                  </Link>
                </h2>
                <Badge tone={PROJECT_STATUS_TONE[p.status]} className="shrink-0">
                  {t(`project.status.${p.status}` as MessageKey)}
                </Badge>
              </div>
              {p.description && <p className="line-clamp-2 text-sm text-muted">{p.description}</p>}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs text-muted">
                  <span>
                    {t("projects.progress")} · <span className="font-medium text-fg font-mono tabular-nums">{p.progressPercent}%</span>
                  </span>
                  {p.deadline && (
                    <span>
                      {t("projects.due")}{" "}
                      <time dateTime={p.deadline} className="font-mono tabular-nums">
                        {formatDate(p.deadline, dateLocale, { timeZone: tz, day: "numeric", month: "short", year: "numeric" })}
                      </time>
                    </span>
                  )}
                </div>
                <Progress value={p.progressPercent} label={t("projects.progressOf", { name: p.name })} />
              </div>
              <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                <Badge tone={p.priority === "URGENT" ? "bad" : p.priority === "HIGH" ? "warn" : "muted"}>
                  {t("projects.prioritySuffix", { priority: t(`task.priority.${p.priority}` as MessageKey) })}
                </Badge>
                {confirmingId === p.id ? (
                  <span className="flex items-center gap-1.5 text-xs">
                    <span className="text-bad">{t("projects.deleteAsk")}</span>
                    <Button variant="destructive" size="sm" onClick={() => { setConfirmingId(null); deleteProject(p); }}>
                      {t("common.delete")}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmingId(null)}>
                      {t("common.cancel")}
                    </Button>
                  </span>
                ) : (
                  <span className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted hover:text-fg"
                    aria-label={t("projects.editAria", { name: p.name })}
                    onClick={() => setEditing(p)}
                  >
                    <Pencil className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted hover:text-bad"
                    aria-label={t("projects.deleteAria", { name: p.name })}
                    onClick={() => setConfirmingId(p.id)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                  </span>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <EditDialog target={editing} onClose={() => setEditing(null)} title={t("projects.edit")}>
        {(item, form) => (
          <ProjectForm project={item} tz={tz} onSaved={form.close} onCancel={form.cancel} onDirtyChange={form.onDirtyChange} />
        )}
      </EditDialog>
    </div>
  );
}
