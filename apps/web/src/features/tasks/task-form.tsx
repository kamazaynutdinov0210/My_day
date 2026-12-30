"use client";

import { ApiError } from "@my-day/api-client";
import type { Task, TaskPriority, TaskStatus } from "@my-day/types";
import { Button, TaskCheckbox, Textarea, cn, fieldClass } from "@my-day/ui";
import { Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { EditDialog } from "@/components/edit-dialog";
import { Field } from "@/components/field";
import { ConfirmDelete } from "@/components/form-actions";
import { TagPicker } from "@/components/tag-picker";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { endOfZonedDay } from "@/lib/time";
import { useUndoableDelete } from "@/lib/undoable-delete";
import { useUi } from "@/stores/ui";
import { changedFields, rebase, valuesOf, type TaskValues } from "./draft";
import { PRIORITY_KEY, PRIORITY_OPTIONS, STATUS_KEY, STATUS_OPTIONS } from "./labels";
import { TASK_REFRESH, useCreateTask, useProjectOptions, useUpdateTask } from "./queries";

/** Everything about one task: in the panel next to the list, or in a dialog (a sheet on phones). */
export function TaskForm({
  task,
  tz,
  projectId = "",
  start,
  onDone,
  onCancel,
  onChange,
}: {
  /** `null` writes a new one. */
  task: Task | null;
  tz: string;
  /** Project preselected for a new task. */
  projectId?: string;
  /** Text that was typed before the form opened. */
  start?: Partial<TaskValues>;
  onDone: (what: "saved" | "deleted") => void;
  onCancel?: () => void;
  /** Told about unsaved values, and `null` when there is nothing to save. */
  onChange?: (unsaved: TaskValues | null) => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const ask = useUi((s) => s.ask);
  const create = useCreateTask();
  const update = useUpdateTask();
  const undoableDelete = useUndoableDelete();
  const projects = useProjectOptions();
  const errorId = useId();

  const saved = useMemo(() => valuesOf(task, tz, projectId), [task, tz, projectId]);
  const [base, setBase] = useState(saved);
  const [values, setValues] = useState<TaskValues>({ ...saved, ...start });
  if (base !== saved) {
    setBase(saved);
    setValues(rebase(values, base, saved));
  }
  const set = (patch: Partial<TaskValues>) => setValues((v) => ({ ...v, ...patch }));

  const changed = changedFields(values, saved);
  const dirty = changed.length > 0;
  useEffect(() => onChange?.(dirty ? values : null), [dirty, values, onChange]);

  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const titleError = error instanceof ApiError ? error.fieldError("title") : undefined;
  const otherError = error && !titleError ? error.message : undefined;
  const title = values.title.trim();
  const done = task?.status === "COMPLETED";
  const open = task && !done && task.status !== "CANCELLED";
  const projectOptions = projects.data?.items ?? [];

  const save = (status: TaskStatus = values.status, after = () => onDone("saved")) => {
    if (!title || pending) return;
    const { description, priority, due } = values;
    if (!task) {
      create.mutate(
        {
          title,
          description: description.trim() || undefined,
          priority,
          dueDate: due ? endOfZonedDay(due, tz) : undefined,
          projectId: values.projectId || undefined,
          tagIds: values.tagIds.length ? values.tagIds : undefined,
        },
        { onSuccess: after },
      );
      return;
    }
    update.mutate(
      {
        id: task.id,
        input: {
          title,
          description: description.trim() || null,
          priority,
          status,
          // Only send the due date when it changed, so a time of day set elsewhere is not overwritten.
          ...(changed.includes("due") ? { dueDate: due ? endOfZonedDay(due, tz) : null } : {}),
          ...(changed.includes("projectId") ? { projectId: values.projectId || null } : {}),
          ...(changed.includes("tagIds") ? { tagIds: values.tagIds } : {}),
        },
      },
      { onSuccess: after },
    );
  };

  const startFocus = () => {
    if (!task) return;
    const go = () => {
      ask({ href: "/focus", open: task.id });
      router.push("/focus");
    };
    if (dirty) save(undefined, go);
    else go();
  };

  return (
    <form
      className="flex flex-col gap-4 md:gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div>
        <div className="flex items-start gap-3">
          {task && (
            <TaskCheckbox
              className="mt-2.5 md:mt-1.5"
              checked={done}
              disabled={pending || !title}
              label={t(done ? "tasks.reopenAria" : "tasks.completeAria", { title: task.title })}
              // Ticking here also keeps what was changed in the other fields.
              onChange={() => save(done ? "TODO" : "COMPLETED")}
            />
          )}
          <Textarea
            grow
            rows={1}
            required
            maxLength={500}
            value={values.title}
            aria-label={t("tasks.fieldTitle")}
            aria-invalid={Boolean(titleError)}
            aria-describedby={titleError ? errorId : undefined}
            placeholder={t("add.placeholder")}
            className={cn(
              "leading-snug",
              task
                ? "-mx-1.5 max-h-48 rounded-sm border-transparent bg-transparent px-1.5 py-2 text-xl font-semibold tracking-[-0.014em] hover:border-line md:px-1.5 md:py-1 md:text-lg"
                : "rounded-2xl px-4 py-3.5 md:px-4 md:py-3 md:text-[15px]",
            )}
            onChange={(e) => set({ title: e.target.value.replace(/\s*\n\s*/g, " ") })}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              save();
            }}
          />
        </div>
        {titleError && (
          <p id={errorId} role="alert" className="mt-1 text-[13px] text-bad">
            {titleError}
          </p>
        )}
      </div>

      <Field label={t("tasks.fieldDescription")}>
        <Textarea grow rows={task ? 1 : 2} className="max-h-60" value={values.description} onChange={(e) => set({ description: e.target.value })} />
      </Field>

      <div className="grid md:grid-cols-2 md:gap-x-2.5 md:gap-y-3">
        <Field line label={t("tasks.fieldDue")}>
          <input type="date" className={fieldClass} value={values.due} onChange={(e) => set({ due: e.target.value })} />
        </Field>
        <Field line label={t("tasks.fieldPriority")}>
          <select className={fieldClass} value={values.priority} onChange={(e) => set({ priority: e.target.value as TaskPriority })}>
            {PRIORITY_OPTIONS.map((p) => (
              <option key={p} value={p}>
                {t(PRIORITY_KEY[p])}
              </option>
            ))}
          </select>
        </Field>
        <Field line label={t("tasks.fieldProject")} className={task ? undefined : "md:col-span-2"}>
          <select className={fieldClass} value={values.projectId} onChange={(e) => set({ projectId: e.target.value })}>
            <option value="">{t("tasks.noProject")}</option>
            {values.projectId && !projectOptions.some((p) => p.id === values.projectId) && <option value={values.projectId}>…</option>}
            {projectOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        {task && (
          <Field line label={t("tasks.fieldStatus")}>
            <select className={fieldClass} value={values.status} onChange={(e) => set({ status: e.target.value as TaskStatus })}>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {t(STATUS_KEY[s])}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>

      <TagPicker value={values.tagIds} onChange={(tagIds) => set({ tagIds })} />

      {otherError && (
        <p role="alert" className="text-sm text-bad">
          {otherError}
        </p>
      )}

      {/* The bright button is what the person most likely wants: save after a change, otherwise get to work. */}
      <div className="sheet-foot flex gap-2.5">
        {open && (
          <Button variant={dirty ? "secondary" : "primary"} className="flex-1 max-md:h-[52px]" disabled={pending || !title} onClick={startFocus}>
            <Play className="h-[15px] w-[15px]" fill="currentColor" strokeWidth={1} aria-hidden />
            {t("tasks.startFocus")}
          </Button>
        )}
        {!task && onCancel && (
          <Button variant="outline" className="max-md:h-[52px]" disabled={pending} onClick={onCancel}>
            {t("tasks.cancel")}
          </Button>
        )}
        <Button type="submit" variant={open && !dirty ? "outline" : "primary"} className={cn("max-md:h-[52px]", !open && "flex-1")} disabled={pending || !title}>
          {t(task ? "tasks.save" : "tasks.create")}
        </Button>
      </div>
      {task && (
        <ConfirmDelete
          ask={t("tasks.deleteConfirm")}
          busy={pending}
          onDelete={() => {
            undoableDelete({
              id: task.id,
              message: t("tasks.deleted"),
              failed: t("tasks.deleteFailed"),
              remove: () => api.tasks.remove(task.id),
              refresh: TASK_REFRESH,
            });
            onDone("deleted");
          }}
        />
      )}
    </form>
  );
}

/** What a dialog is open for: a task, or a new one with the text that is already there. */
export interface TaskTarget {
  task: Task | null;
  start?: Partial<TaskValues>;
}

export function TaskDialog({ target, tz, onClose, projectId }: { target: TaskTarget | null; tz: string; onClose: () => void; projectId?: string }) {
  const { t } = useI18n();
  return (
    <EditDialog target={target} onClose={onClose} title={({ task }) => t(task ? "tasks.details" : "tasks.dialogNew")}>
      {({ task, start }, form) => (
        <TaskForm task={task} tz={tz} projectId={projectId} start={start} onDone={form.close} onCancel={form.cancel} onChange={(unsaved) => form.onDirtyChange(unsaved !== null)} />
      )}
    </EditDialog>
  );
}
