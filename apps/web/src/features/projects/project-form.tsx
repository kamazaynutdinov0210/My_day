"use client";

import type { Project, ProjectStatus, TaskPriority } from "@my-day/types";
import { Input, Textarea, fieldClass, useToast } from "@my-day/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { EditDialog } from "@/components/edit-dialog";
import { Field } from "@/components/field";
import { ConfirmDelete, FormActions } from "@/components/form-actions";
import { PRIORITY_KEY, PRIORITY_OPTIONS } from "@/features/tasks/labels";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { endOfZonedDay, zonedYmd } from "@/lib/time";
import { PROJECT_STATUSES } from "./labels";
import { useDeleteProject } from "./use-delete-project";

/** Creates a project, or edits `project` when it is given. */
export function ProjectForm({
  project,
  tz,
  onSaved,
  onDeleted,
  onCancel,
  onDirtyChange,
}: {
  project: Project | null;
  tz: string;
  onSaved: () => void;
  onDeleted: () => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const deleteProject = useDeleteProject();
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
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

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
      onSaved();
    },
    onError: (e) => toast(t(project ? "projects.updateFailed" : "projects.createFailed"), { tone: "error", description: e.message }),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (form.name.trim()) save.mutate();
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4 md:gap-3.5">
      <Field label={t("projects.nameLabel")}>
        <Input required maxLength={200} value={form.name} placeholder={t("projects.namePlaceholder")} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field label={t("projects.descriptionLabel")}>
        <Textarea
          grow
          rows={2}
          className="max-h-60"
          value={form.description}
          placeholder={t("projects.descriptionPlaceholder")}
          onChange={(e) => set({ description: e.target.value })}
        />
      </Field>
      <div className="grid md:grid-cols-2 md:gap-x-2.5 md:gap-y-3">
        {project && (
          <Field line label={t("projects.statusLabel")} className="md:col-span-2">
            <select className={fieldClass} value={form.status} onChange={(e) => set({ status: e.target.value as ProjectStatus })}>
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`project.status.${s}`)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field line label={t("projects.deadlineLabel")}>
          <input type="date" className={fieldClass} value={form.deadline} onChange={(e) => set({ deadline: e.target.value })} />
        </Field>
        <Field line label={t("projects.priorityLabel")}>
          <select className={fieldClass} value={form.priority} onChange={(e) => set({ priority: e.target.value as TaskPriority })}>
            {PRIORITY_OPTIONS.map((p) => (
              <option key={p} value={p}>
                {t(PRIORITY_KEY[p])}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <FormActions submit={t(project ? "common.save" : save.isPending ? "projects.creating" : "projects.create")} busy={save.isPending} disabled={!form.name.trim()} onCancel={onCancel} />
      {project && (
        <ConfirmDelete
          ask={t("projects.deleteAsk")}
          busy={save.isPending}
          onDelete={() => {
            deleteProject(project);
            onDeleted();
          }}
        />
      )}
    </form>
  );
}

/** `project: null` writes a new one. */
export function ProjectDialog({
  target,
  tz,
  onClose,
  onDeleted,
}: {
  target: { project: Project | null } | null;
  tz: string;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const { t } = useI18n();
  return (
    <EditDialog target={target} onClose={onClose} title={({ project }) => t(project ? "projects.edit" : "projects.new")}>
      {({ project }, form) => (
        <ProjectForm
          project={project}
          tz={tz}
          onSaved={form.close}
          onDeleted={() => {
            form.close();
            onDeleted?.();
          }}
          onCancel={form.cancel}
          onDirtyChange={form.onDirtyChange}
        />
      )}
    </EditDialog>
  );
}
