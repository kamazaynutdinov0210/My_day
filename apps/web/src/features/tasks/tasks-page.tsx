"use client";

import { ApiError } from "@my-day/api-client";
import type { Task, TaskPriority, TaskStatus } from "@my-day/types";
import { Badge, Button, Skeleton, StateMessage, TaskCheckbox, cn, fieldClass } from "@my-day/ui";
import { Plus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { cloneElement, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactElement } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { endOfZonedDay, formatDueDate, zonedYmd } from "@/lib/time";
import { useDeletedIds, useUndoableDelete } from "@/lib/undoable-delete";
import { useDebounced } from "@/lib/use-debounced";
import { TagPicker, useTags } from "@/components/tag-picker";
import {
  PRIORITY_KEY, PRIORITY_OPTIONS, STATUS_KEY, STATUS_OPTIONS, TAB_KEY, type TaskTab,
} from "./labels";
import { TASK_REFRESH, useCreateTask, useProjectOptions, useTasks, useToggleTask, useUpdateTask } from "./queries";

const TABS: TaskTab[] = ["active", "done", "all"];

const FIELD = fieldClass;

const EMPTY_TEXT: Record<TaskTab, { title: MessageKey; hint: MessageKey }> = {
  active: { title: "tasks.emptyActiveTitle", hint: "tasks.emptyActiveHint" },
  done: { title: "tasks.emptyDoneTitle", hint: "tasks.emptyDoneHint" },
  all: { title: "tasks.emptyAllTitle", hint: "tasks.emptyAllHint" },
};

export function TasksPage() {
  const { t, dateLocale } = useI18n();
  const me = useQuery({ queryKey: ["me"], queryFn: api.auth.me });
  const tz = me.data?.timezone ?? "Asia/Tashkent";

  const [tab, setTab] = useState<TaskTab>("active");
  const [priority, setPriority] = useState<TaskPriority | "">("");
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const search = useDebounced(searchInput);
  // Keep just-completed rows mounted briefly so the check/strike/collapse can play.
  const [vanishing, setVanishing] = useState<Record<string, Task>>({});
  const vanishingTimers = useRef(new Map<string, number>());

  const tasks = useTasks({ tab, priority: priority || undefined, search, page });
  const totalPages = tasks.data?.pagination.totalPages ?? 1;
  const filtered = Boolean(searchInput.trim() || priority);

  useEffect(() => {
    const timers = vanishingTimers.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const markCompleting = (task: Task) => {
    const existing = vanishingTimers.current.get(task.id);
    if (existing) window.clearTimeout(existing);
    setVanishing((prev) => ({ ...prev, [task.id]: task }));
    const timer = window.setTimeout(() => {
      vanishingTimers.current.delete(task.id);
      setVanishing((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
    }, 900);
    vanishingTimers.current.set(task.id, timer);
  };

  const cancelCompleting = (id: string) => {
    const timer = vanishingTimers.current.get(id);
    if (timer) window.clearTimeout(timer);
    vanishingTimers.current.delete(id);
    setVanishing((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  // Deleting the last task on the last page would otherwise leave an empty page.
  useEffect(() => {
    if (tasks.data && page > totalPages) setPage(totalPages);
  }, [tasks.data, page, totalPages]);

  const resetFilters = () => { setPriority(""); setSearchInput(""); setPage(1); };

  const deletedIds = useDeletedIds();
  const visibleTasks = tasks.data
    ? [
        ...tasks.data.items,
        ...Object.values(vanishing).filter((v) => !tasks.data.items.some((i) => i.id === v.id)),
      ].filter((item) => !deletedIds.has(item.id))
    : [];
  const hiddenCount = tasks.data?.items.filter((item) => deletedIds.has(item.id)).length ?? 0;

  const projects = useProjectOptions();
  const tags = useTags();
  const labels = useMemo(() => {
    const projectName = new Map((projects.data?.items ?? []).map((p) => [p.id, p.name]));
    const tagName = new Map((tags.data ?? []).map((tag) => [tag.id, tag.name]));
    return (task: Task) =>
      [task.projectId ? projectName.get(task.projectId) : undefined, ...task.tagIds.map((id) => tagName.get(id))]
        .filter((name): name is string => Boolean(name));
  }, [projects.data, tags.data]);

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 md:px-8 md:py-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t("tasks.title")}</h1>
          <p className="text-sm text-muted" aria-live="polite">
            {tasks.data ? t("tasks.found", { count: tasks.data.pagination.totalItems - hiddenCount }) : "\u00a0"}
          </p>
        </div>
        <Button onClick={() => setEditing("new")}>
          <Plus className="h-4 w-4" aria-hidden />
          {t("tasks.new")}
        </Button>
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-card p-3">
        <div role="group" aria-label={t("tasks.tabGroup")} className="flex rounded-md border border-control p-0.5">
          {TABS.map((tabKey) => (
            <button key={tabKey} type="button" aria-pressed={tab === tabKey} onClick={() => { setTab(tabKey); setPage(1); }}
              className={cn("rounded px-3 py-1.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong",
                tab === tabKey ? "bg-active font-medium text-fg" : "text-muted hover:text-fg")}>
              {t(TAB_KEY[tabKey])}
            </button>
          ))}
        </div>
        <select aria-label={t("tasks.priorityFilter")} value={priority} className={cn(FIELD, "w-auto min-w-40")}
          onChange={(e) => { setPriority(e.target.value as TaskPriority | ""); setPage(1); }}>
          <option value="">{t("tasks.anyPriority")}</option>
          {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{t(PRIORITY_KEY[p])}</option>)}
        </select>
        <input type="search" aria-label={t("tasks.searchLabel")} placeholder={t("tasks.searchPlaceholder")} value={searchInput}
          className={cn(FIELD, "min-w-48 flex-1 sm:max-w-xs")}
          onChange={(e) => { setSearchInput(e.target.value); setPage(1); }} />
      </div>

      <section aria-label={t("tasks.listLabel")} aria-busy={tasks.isFetching} className="rounded-lg border border-line bg-card p-4">
        {tasks.isPending && (
          <div className="space-y-3"><Skeleton className="h-6" /><Skeleton className="h-6" /><Skeleton className="h-6 w-2/3" /></div>
        )}
        {tasks.isError && (
          <StateMessage tone="error" title={t("tasks.loadFailed")} hint={tasks.error.message}
            action={<Button variant="outline" size="sm" onClick={() => tasks.refetch()}>{t("tasks.retry")}</Button>} />
        )}
        {tasks.data && visibleTasks.length === 0 && (
          filtered
            ? <StateMessage title={t("tasks.notFound")} hint={t("tasks.notFoundHint")}
                action={<Button variant="outline" size="sm" onClick={resetFilters}>{t("tasks.resetFilters")}</Button>} />
            : <StateMessage title={t(EMPTY_TEXT[tab].title)} hint={t(EMPTY_TEXT[tab].hint)} />
        )}
        {tasks.data && visibleTasks.length > 0 && (
          <ul className={cn("animate-content-in divide-y divide-line", tasks.isPlaceholderData && "opacity-60")}>
            {visibleTasks.map((item) => (
              <TaskRow
                key={item.id}
                task={item}
                tz={tz}
                dateLocale={dateLocale}
                labels={labels(item)}
                onOpen={() => setEditing(item)}
                exiting={Boolean(vanishing[item.id])}
                onCompleting={tab === "active" ? markCompleting : undefined}
                onCancelCompleting={cancelCompleting}
              />
            ))}
          </ul>
        )}
      </section>

      {totalPages > 1 && (
        <nav aria-label={t("tasks.pagination")} className="flex items-center justify-center gap-3 text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t("tasks.prev")}</Button>
          <span className="font-mono text-muted tabular-nums">{t("tasks.pageOf", { page, total: totalPages })}</span>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>{t("tasks.next")}</Button>
        </nav>
      )}

      <TaskDialog target={editing} tz={tz} onClose={() => setEditing(null)} />
    </div>
  );
}

export function TaskRow({
  task,
  tz,
  dateLocale,
  labels = [],
  onOpen,
  exiting = false,
  onCompleting,
  onCancelCompleting,
}: {
  task: Task;
  tz: string;
  dateLocale: string;
  /** Project and tag names shown next to the title. */
  labels?: string[];
  onOpen: () => void;
  exiting?: boolean;
  onCompleting?: (task: Task) => void;
  onCancelCompleting?: (id: string) => void;
}) {
  const { t } = useI18n();
  const toggle = useToggleTask();
  const done = task.status === "COMPLETED";
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  useEffect(() => setOptimistic(null), [task.status]);
  const effectiveDone = optimistic ?? done;
  const overdue = !effectiveDone && task.status !== "CANCELLED" && task.dueDate !== null && Date.parse(task.dueDate) < Date.now();
  const showStatus = task.status !== "TODO" && task.status !== "COMPLETED";

  const onChange = () => {
    const next = !effectiveDone;
    setOptimistic(next);
    if (next) onCompleting?.(task);
    else onCancelCompleting?.(task.id);
    toggle.mutate(
      { id: task.id, done: effectiveDone },
      {
        onError: () => {
          setOptimistic(null);
          onCancelCompleting?.(task.id);
        },
      },
    );
  };

  return (
    <li
      data-done={effectiveDone}
      data-exiting={exiting || undefined}
      className="task-row flex items-center gap-3 overflow-hidden py-3 text-sm first:pt-0 last:pb-0"
    >
      <TaskCheckbox
        checked={effectiveDone}
        disabled={toggle.isPending}
        label={effectiveDone ? t("tasks.reopenAria", { title: task.title }) : t("tasks.completeAria", { title: task.title })}
        onChange={onChange}
      />
      <button type="button" onClick={onOpen} aria-label={t("tasks.open", { title: task.title })}
        className="task-title min-w-0 flex-1 truncate text-left hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong">
        {task.title}
      </button>
      {labels.length > 0 && (
        <span className="hidden min-w-0 shrink items-center gap-1 md:flex">
          {labels.slice(0, 3).map((label, i) => (
            <Badge key={`${i}-${label}`} tone="outline" className="max-w-32"><span className="truncate">{label}</span></Badge>
          ))}
          {labels.length > 3 && <span className="text-xs text-muted" title={labels.slice(3).join(", ")}>+{labels.length - 3}</span>}
        </span>
      )}
      {showStatus && <Badge tone="outline" className="hidden shrink-0 sm:inline-flex">{t(STATUS_KEY[task.status])}</Badge>}
      {(task.priority === "URGENT" || task.priority === "HIGH") && (
        <Badge tone={task.priority === "URGENT" ? "bad" : "warn"} className="shrink-0">
          {t(PRIORITY_KEY[task.priority])}
        </Badge>
      )}
      {task.dueDate && (
        <span className={cn("shrink-0 font-mono tabular-nums", overdue ? "text-bad" : "text-muted")}>
          {overdue && <span className="sr-only">{t("tasks.overduePrefix")}</span>}
          {formatDueDate(task.dueDate, tz, dateLocale)}
        </span>
      )}
      {toggle.isError && <span role="alert" className="shrink-0 text-xs text-bad">{t("tasks.updateFailed")}</span>}
    </li>
  );
}

export function TaskDialog({ target, tz, onClose, projectId = null }: {
  target: Task | "new" | null; tz: string; onClose: () => void;
  /** Project preselected for a new task. */
  projectId?: string | null;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const open = target !== null;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} aria-labelledby="task-dialog-title" onClose={onClose}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="animate-dialog-in m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border border-line bg-card p-0 text-fg shadow-dialog backdrop:bg-black/60">
      {target && <TaskForm key={target === "new" ? "new" : target.id} task={target === "new" ? null : target} tz={tz} onDone={onClose} newProjectId={projectId} />}
    </dialog>
  );
}

function Labeled({ label, error, children }: {
  label: string; error?: string; children: ReactElement<{ id?: string; "aria-describedby"?: string }>;
}) {
  const id = useId();
  // The error is linked with aria-describedby (not nested in the label) so the field's name stays "label".
  return (
    <div className="text-sm">
      <label htmlFor={id} className="mb-1 block text-muted">{label}</label>
      {cloneElement(children, { id, "aria-describedby": error ? `${id}-error` : undefined })}
      {error && <span id={`${id}-error`} role="alert" className="mt-1 block text-bad">{error}</span>}
    </div>
  );
}

function TaskForm({ task, tz, onDone, newProjectId }: {
  task: Task | null; tz: string; onDone: () => void; newProjectId: string | null;
}) {
  const { t } = useI18n();
  const create = useCreateTask();
  const update = useUpdateTask();
  const undoableDelete = useUndoableDelete();
  const projects = useProjectOptions();

  const originalDue = task?.dueDate ? zonedYmd(task.dueDate, tz) : "";
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? "MEDIUM");
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "TODO");
  const [due, setDue] = useState(originalDue);
  const [projectId, setProjectId] = useState(task ? (task.projectId ?? "") : (newProjectId ?? ""));
  const [tagIds, setTagIds] = useState<string[]>(task?.tagIds ?? []);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const tagsChanged = [...tagIds].sort().join() !== [...(task?.tagIds ?? [])].sort().join();
  const projectOptions = projects.data?.items ?? [];

  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const apiError = error instanceof ApiError ? error : undefined;
  const titleError = apiError?.fieldError("title");
  const otherError = error && !titleError ? error.message : undefined;

  function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    if (task) {
      update.mutate({
        id: task.id,
        input: {
          title: trimmed,
          description: description.trim() || null,
          priority,
          status,
          // Only send the due date when it changed, so a time-of-day set elsewhere is not overwritten.
          ...(due !== originalDue ? { dueDate: due ? endOfZonedDay(due, tz) : null } : {}),
          ...(projectId !== (task.projectId ?? "") ? { projectId: projectId || null } : {}),
          ...(tagsChanged ? { tagIds } : {}),
        },
      }, { onSuccess: onDone });
    } else {
      create.mutate({
        title: trimmed,
        description: description.trim() || undefined,
        priority,
        dueDate: due ? endOfZonedDay(due, tz) : undefined,
        projectId: projectId || undefined,
        tagIds: tagIds.length ? tagIds : undefined,
      }, { onSuccess: onDone });
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 p-5">
      <h2 id="task-dialog-title" className="text-lg font-semibold">{task ? t("tasks.dialogEdit") : t("tasks.dialogNew")}</h2>

      <Labeled label={t("tasks.fieldTitle")} error={titleError}>
        <input className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={500}
          autoFocus aria-invalid={Boolean(titleError)} />
      </Labeled>
      <Labeled label={t("tasks.fieldDescription")}>
        <textarea className={cn(FIELD, "h-24 py-2")} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Labeled>
      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled label={t("tasks.fieldPriority")}>
          <select className={FIELD} value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)}>
            {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{t(PRIORITY_KEY[p])}</option>)}
          </select>
        </Labeled>
        <Labeled label={t("tasks.fieldDue")}>
          <input type="date" className={FIELD} value={due} onChange={(e) => setDue(e.target.value)} />
        </Labeled>
      </div>
      <Labeled label={t("tasks.fieldProject")}>
        <select className={FIELD} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">{t("tasks.noProject")}</option>
          {projectId && !projectOptions.some((p) => p.id === projectId) && <option value={projectId}>…</option>}
          {projectOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Labeled>
      {task && (
        <Labeled label={t("tasks.fieldStatus")}>
          <select className={FIELD} value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)}>
            {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{t(STATUS_KEY[s])}</option>)}
          </select>
        </Labeled>
      )}

      <TagPicker value={tagIds} onChange={setTagIds} />

      {otherError && <p role="alert" className="text-sm text-bad">{otherError}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {task && !confirmDelete && (
          <Button variant="ghost" className="mr-auto text-bad hover:text-bad" disabled={pending} onClick={() => setConfirmDelete(true)}>{t("tasks.delete")}</Button>
        )}
        {task && confirmDelete && (
          <span className="mr-auto flex items-center gap-2 text-sm">
            <span className="text-bad">{t("tasks.deleteConfirm")}</span>
            <Button variant="outline" size="sm" disabled={pending} onClick={() => {
              undoableDelete({
                id: task.id,
                message: t("tasks.deleted"),
                failed: t("tasks.deleteFailed"),
                remove: () => api.tasks.remove(task.id),
                refresh: TASK_REFRESH,
              });
              onDone();
            }}>{t("tasks.deleteYes")}</Button>
            <Button variant="ghost" size="sm" disabled={pending} onClick={() => setConfirmDelete(false)}>{t("tasks.no")}</Button>
          </span>
        )}
        {!task && <span className="mr-auto" />}
        <Button variant="outline" disabled={pending} onClick={onDone}>{t("tasks.cancel")}</Button>
        <Button type="submit" disabled={pending || !title.trim()}>{task ? t("tasks.save") : t("tasks.create")}</Button>
      </div>
    </form>
  );
}
