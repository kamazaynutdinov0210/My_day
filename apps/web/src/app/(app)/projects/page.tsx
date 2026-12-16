"use client";

import type { ProjectStatus, TaskPriority } from "@my-day/types";
import { Badge, Button, Card, CardContent, Input, Progress, Skeleton, StateMessage, fieldClass, useToast } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderKanban, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { endOfZonedDay } from "@/lib/time";

const STATUSES: ProjectStatus[] = ["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "ARCHIVED"];
const PRIORITIES: TaskPriority[] = ["LOW", "MEDIUM", "HIGH", "URGENT"];

const STATUS_TONE: Record<ProjectStatus, "good" | "muted" | "warn" | "accent" | "outline"> = {
  PLANNING: "muted",
  ACTIVE: "good",
  ON_HOLD: "warn",
  COMPLETED: "accent",
  ARCHIVED: "outline",
};

export default function ProjectsPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t, dateLocale } = useI18n();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("MEDIUM");
  const [deadline, setDeadline] = useState("");
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | "">("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const me = useQuery({ queryKey: ["me"], queryFn: api.auth.me });
  const tz = me.data?.timezone ?? "Asia/Tashkent";

  const projects = useQuery({
    queryKey: ["projects", statusFilter],
    queryFn: () => api.projects.list({ page: 1, pageSize: 50, status: statusFilter ? [statusFilter] : undefined }),
  });

  const createMut = useMutation({
    mutationFn: () =>
      api.projects.create({
        name: name.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        priority,
        ...(deadline ? { deadline: endOfZonedDay(deadline, tz) } : {}),
      }),
    onSuccess: () => {
      setName("");
      setDescription("");
      setDeadline("");
      setPriority("MEDIUM");
      toast(t("projects.created"));
      void qc.invalidateQueries({ queryKey: ["projects"] });
    },
    onError: (e) => toast(t("projects.createFailed"), { tone: "error", description: e.message }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.projects.remove(id),
    onSuccess: () => {
      setConfirmingId(null);
      toast(t("projects.deleted"));
      void qc.invalidateQueries({ queryKey: ["projects"] });
    },
    onError: (e) => toast(t("projects.deleteFailed"), { tone: "error", description: e.message }),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) createMut.mutate();
  };

  const items = projects.data?.items ?? [];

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
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`project.status.${s}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
      </header>

      <Card>
        <CardContent className="pt-5">
          <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
              <span className="font-medium text-muted">{t("projects.nameLabel")}</span>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("projects.namePlaceholder")} maxLength={200} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
              <span className="font-medium text-muted">
                {t("projects.descriptionLabel")} <span className="font-normal">{t("common.optional")}</span>
              </span>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t("projects.descriptionPlaceholder")}
                maxLength={500}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-muted">{t("projects.priorityLabel")}</span>
              <select
                aria-label={t("projects.priorityAria")}
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className={fieldClass}
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {t(`task.priority.${p}` as MessageKey)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-muted">
                {t("projects.deadlineLabel")} <span className="font-normal">{t("common.optional")}</span>
              </span>
              <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </label>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={!name.trim() || createMut.isPending}>
                <Plus className="h-4 w-4" aria-hidden />
                {createMut.isPending ? t("projects.creating") : t("projects.create")}
              </Button>
            </div>
          </form>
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
                <h2 className="min-w-0 font-medium break-words">{p.name}</h2>
                <Badge tone={STATUS_TONE[p.status]} className="shrink-0">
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
                        {new Intl.DateTimeFormat(dateLocale, { timeZone: tz, day: "numeric", month: "short", year: "numeric" }).format(
                          new Date(p.deadline),
                        )}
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
                    <Button variant="destructive" size="sm" disabled={deleteMut.isPending} onClick={() => deleteMut.mutate(p.id)}>
                      {t("common.delete")}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmingId(null)}>
                      {t("common.cancel")}
                    </Button>
                  </span>
                ) : (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted hover:text-bad"
                    aria-label={t("projects.deleteAria", { name: p.name })}
                    onClick={() => setConfirmingId(p.id)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
