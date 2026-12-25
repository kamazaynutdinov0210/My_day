"use client";

import type { Project, ProjectStatus, TaskPriority } from "@my-day/types";
import { Button, Input, fieldClass, useToast } from "@my-day/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { PRIORITY_KEY, PRIORITY_OPTIONS } from "@/features/tasks/labels";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { endOfZonedDay, zonedYmd } from "@/lib/time";
import { PROJECT_STATUSES } from "./labels";

/** Creates a project, or edits `project` when it is given. */
export function ProjectForm({
  project,
  tz,
  onSaved,
  onCancel,
  onDirtyChange,
}: {
  project?: Project;
  tz: string;
  onSaved?: () => void;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const initial = {
    name: project?.name ?? "",
    description: project?.description ?? "",
    priority: project?.priority ?? ("MEDIUM" as TaskPriority),
    status: project?.status ?? ("PLANNING" as ProjectStatus),
    deadline: project?.deadline ? zonedYmd(project.deadline, tz) : "",
  };
  const [form, setForm] = useState(initial);
  const set = (patch: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...patch }));
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((key) => form[key] !== initial[key]);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  const save = useMutation({
    mutationFn: () => {
      const name = form.name.trim();
      const description = form.description.trim();
      const deadline = form.deadline ? endOfZonedDay(form.deadline, tz) : null;
      return project
        ? api.projects.update(project.id, {
            name,
            description: description || null,
            priority: form.priority,
            status: form.status,
            // Sent only when changed, so a time of day set elsewhere is not overwritten.
            ...(form.deadline !== initial.deadline ? { deadline } : {}),
          })
        : api.projects.create({
            name,
            priority: form.priority,
            ...(description ? { description } : {}),
            ...(deadline ? { deadline } : {}),
          });
    },
    onSuccess: () => {
      toast(t(project ? "projects.updated" : "projects.created"));
      void qc.invalidateQueries({ queryKey: ["projects"] });
      void qc.invalidateQueries({ queryKey: ["analytics"] });
      if (!project) setForm(initial);
      onSaved?.();
    },
    onError: (e) => toast(t(project ? "projects.updateFailed" : "projects.createFailed"), { tone: "error", description: e.message }),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (form.name.trim()) save.mutate();
  };

  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
        <span className="font-medium text-muted">{t("projects.nameLabel")}</span>
        <Input
          value={form.name}
          onChange={(e) => set({ name: e.target.value })}
          placeholder={t("projects.namePlaceholder")}
          maxLength={200}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
        <span className="font-medium text-muted">
          {t("projects.descriptionLabel")} <span className="font-normal">{t("common.optional")}</span>
        </span>
        <Input
          value={form.description}
          onChange={(e) => set({ description: e.target.value })}
          placeholder={t("projects.descriptionPlaceholder")}
          maxLength={500}
        />
      </label>
      {project && (
        <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
          <span className="font-medium text-muted">{t("projects.statusLabel")}</span>
          <select value={form.status} onChange={(e) => set({ status: e.target.value as ProjectStatus })} className={fieldClass}>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>{t(`project.status.${s}` as MessageKey)}</option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium text-muted">{t("projects.priorityLabel")}</span>
        <select
          aria-label={t("projects.priorityAria")}
          value={form.priority}
          onChange={(e) => set({ priority: e.target.value as TaskPriority })}
          className={fieldClass}
        >
          {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{t(PRIORITY_KEY[p])}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium text-muted">
          {t("projects.deadlineLabel")} <span className="font-normal">{t("common.optional")}</span>
        </span>
        <Input type="date" value={form.deadline} onChange={(e) => set({ deadline: e.target.value })} />
      </label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" disabled={!form.name.trim() || save.isPending}>
          {!project && <Plus className="h-4 w-4" aria-hidden />}
          {project ? t("common.save") : save.isPending ? t("projects.creating") : t("projects.create")}
        </Button>
        {onCancel && <Button variant="outline" onClick={onCancel}>{t("common.cancel")}</Button>}
      </div>
    </form>
  );
}
