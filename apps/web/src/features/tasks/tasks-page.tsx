"use client";

import type { Task, TaskPriority } from "@my-day/types";
import { Button, Card, Segmented, StateMessage, cn, useToast } from "@my-day/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Flag, Plus, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { ChipSelect } from "@/components/chip-select";
import { pageTitleClass } from "@/components/page-head";
import { Roll } from "@/components/roll";
import { RowsSkeleton } from "@/components/rows-skeleton";
import { SearchField } from "@/components/search-field";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { FALLBACK_TIMEZONE } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";
import { useDebounced } from "@/lib/use-debounced";
import { useMedia } from "@/lib/use-media";
import { useRequest } from "@/lib/use-request";
import { useMe } from "@/lib/use-session";
import { setTaskDraft, useTaskDraft } from "./draft";
import { GROUP_TITLE, groupTasks } from "./groups";
import { PRIORITY_KEY, PRIORITY_OPTIONS, TAB_KEY, type TaskTab } from "./labels";
import { useTasks } from "./queries";
import { TaskDialog, type TaskTarget } from "./task-form";
import { TaskPane } from "./task-pane";
import { TaskRow, useTaskLabels } from "./task-row";
import { useLeaving } from "./use-leaving";

const TABS: TaskTab[] = ["active", "done", "all"];

const EMPTY_TEXT: Record<TaskTab, { title: MessageKey; hint: MessageKey }> = {
  active: { title: "tasks.emptyActiveTitle", hint: "tasks.emptyActiveHint" },
  done: { title: "tasks.emptyDoneTitle", hint: "tasks.emptyDoneHint" },
  all: { title: "tasks.emptyAllTitle", hint: "tasks.emptyAllHint" },
};

/** Room for the details next to the list; below this they open in a dialog. */
const WIDE = "(min-width: 1180px)";

export function TasksPage() {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const wide = useMedia(WIDE);
  const labels = useTaskLabels();
  const deletedIds = useDeletedIds();

  const [tab, setTab] = useState<TaskTab>("active");
  const [priority, setPriority] = useState<TaskPriority | "">("");
  const [searchInput, setSearchInput] = useState("");
  const [searching, setSearching] = useState(false);
  const [page, setPage] = useState(1);
  const search = useDebounced(searchInput);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const tasks = useTasks({ tab, priority: priority || undefined, search, page });
  const totalPages = tasks.data?.pagination.totalPages ?? 1;
  const filtered = Boolean(searchInput.trim() || priority);
  const loaded = tasks.data?.items ?? [];
  const { withLeaving, onDone } = useLeaving();
  const visible = (tab === "active" ? withLeaving(loaded) : loaded).filter((task) => !deletedIds.has(task.id));
  const groups = groupTasks(visible, tz);
  const count = (tasks.data?.pagination.totalItems ?? 0) - loaded.filter((task) => deletedIds.has(task.id)).length;

  // Deleting the last task on the last page would otherwise leave an empty page.
  useEffect(() => {
    if (tasks.data && page > totalPages) setPage(totalPages);
  }, [tasks.data, page, totalPages]);

  const turn = (to: number) => {
    setPage(to);
    listRef.current?.scrollIntoView?.({ block: "start" });
  };
  const resetFilters = () => {
    setPriority("");
    setSearchInput("");
    setPage(1);
  };

  // The details: next to the list when there is room, otherwise in a dialog.
  const [dialog, setDialog] = useState<TaskTarget | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  /** What the person wants to do next, while the panel asks about unsaved changes. */
  const [next, setNext] = useState<(() => void) | null>(null);
  const [last, setLast] = useState<Task | null>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const draftId = useTaskDraft((s) => s.draft?.id);
  // The task with unsaved edits is the picked one, also when it opened by itself: saving must not lead to another task.
  if (draftId && draftId !== picked) setPicked(draftId);
  const paneId = draftId ?? picked;
  const listed = visible.find((task) => task.id === paneId);
  if (listed && listed !== last) setLast(listed);
  // A task that is not on this page of the list: opened from the search, or ticked a moment ago.
  const other = useQuery({
    queryKey: ["tasks", "detail", paneId],
    queryFn: () => api.tasks.get(paneId!),
    enabled: wide && !closed && Boolean(tasks.data) && paneId !== null && !listed && !deletedIds.has(paneId),
    retry: false,
  });
  const gone = paneId === null || other.isError || deletedIds.has(paneId);
  const shown = !wide || closed ? undefined : gone ? groups[0]?.tasks[0] : (listed ?? other.data ?? (last?.id === paneId ? last : undefined));

  const leave = (go: () => void) => (draftId ? setNext(() => go) : go());
  const showTask = (id: string) => {
    if (id === draftId) return;
    leave(() => {
      setPicked(id);
      setClosed(false);
    });
  };
  const open = (task: Task, e: MouseEvent<HTMLElement>) => {
    if (!wide) return setDialog({ task });
    opener.current = e.currentTarget;
    showTask(task.id);
    // Opened with the keyboard: go on there. After a click the pointer is what matters, so the focus stays.
    if (e.detail === 0) requestAnimationFrame(() => paneRef.current?.querySelector("textarea")?.focus());
  };

  useRequest("/tasks", ({ open: id, title }) => {
    if (id === "new") setDialog({ task: null, start: title ? { title } : undefined });
    else if (wide) showTask(id);
    else
      qc.fetchQuery({ queryKey: ["tasks", "detail", id], queryFn: () => api.tasks.get(id) }).then(
        (task) => setDialog({ task }),
        (error: Error) => toast(t("tasks.loadFailed"), { tone: "error", description: error.message }),
      );
  });

  return (
    <div
      className={cn(
        "grid content-start gap-4 min-[1180px]:[transition:grid-template-columns_0.42s_var(--ease),column-gap_0.42s_var(--ease)]",
        shown ? "min-[1180px]:grid-cols-[minmax(0,1fr)_340px]" : "min-[1180px]:grid-cols-[minmax(0,1fr)_0px] min-[1180px]:gap-x-0",
      )}
    >
      <div className="min-w-0">
        {/* On a phone both lines are one: the title with two icons, then the tabs. */}
        <div data-rise className="mb-3 flex flex-wrap items-center gap-x-1 gap-y-2.5 md:gap-3">
          <div className="contents md:flex md:min-h-10 md:w-full md:items-center md:gap-2.5">
            <h1 className={pageTitleClass}>{t("tasks.title")}</h1>
            <p aria-live="polite" className="on-scene text-sm max-md:sr-only">
              {tasks.data && <Roll>{t(filtered ? "tasks.found" : `tasks.count.${tab}`, { count })}</Roll>}
            </p>
            <Button className="ml-auto max-md:hidden" onClick={() => setDialog({ task: null })}>
              <Plus className="h-4 w-4" aria-hidden />
              {t("tasks.new")}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="order-1 ml-auto text-fg md:hidden"
              aria-label={t("shell.search")}
              aria-expanded={searching}
              onClick={() => {
                // The keyboard only comes up when the field is focused inside the tap itself.
                flushSync(() => setSearching(!searching));
                searchRef.current?.focus();
              }}
            >
              <Search className="h-[21px] w-[21px]" aria-hidden />
            </Button>
          </div>
          <div className="contents md:flex md:w-full md:items-center md:gap-2.5">
            <Segmented
              label={t("tasks.tabGroup")}
              className="order-3 md:order-none"
              value={tab}
              onChange={(value) => {
                setTab(value);
                setPage(1);
              }}
              options={TABS.map((value) => ({ value, label: t(TAB_KEY[value]) }))}
            />
            <SearchField
              ref={searchRef}
              label={t("tasks.searchLabel")}
              placeholder={t("tasks.searchPlaceholder")}
              className={cn("order-4 basis-full md:order-none md:flex-1", !searching && !searchInput && "max-md:hidden")}
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
            />
            <ChipSelect
              label={t("tasks.priorityFilter")}
              icon={Flag}
              phoneIcon={SlidersHorizontal}
              className="order-2 md:order-none md:rounded-md md:border md:border-control md:bg-input md:font-normal md:hover:bg-input"
              value={priority}
              onChange={(value) => {
                setPriority(value as TaskPriority | "");
                setPage(1);
              }}
              options={[{ value: "", label: t("tasks.anyPriority") }, ...PRIORITY_OPTIONS.map((p) => ({ value: p, label: t(PRIORITY_KEY[p]) }))]}
            />
          </div>
        </div>

        <div ref={listRef}>
          <Card aria-label={t("tasks.listLabel")} aria-busy={tasks.isFetching} className="py-2 md:py-2.5">
            {tasks.isPending && <RowsSkeleton />}
            {tasks.isError && (
              <StateMessage
                tone="error"
                title={t("tasks.loadFailed")}
                hint={tasks.error.message}
                action={
                  <Button variant="outline" size="sm" onClick={() => tasks.refetch()}>
                    {t("tasks.retry")}
                  </Button>
                }
              />
            )}
            {tasks.data && visible.length === 0 && (
              <StateMessage
                title={t(filtered ? "tasks.notFound" : EMPTY_TEXT[tab].title)}
                hint={t(filtered ? "tasks.notFoundHint" : EMPTY_TEXT[tab].hint)}
                action={
                  filtered && (
                    <Button variant="outline" size="sm" onClick={resetFilters}>
                      {t("tasks.resetFilters")}
                    </Button>
                  )
                }
              />
            )}
            {tasks.data && visible.length > 0 && (
              <ul data-flow data-glide data-pick="row" className={cn("transition-opacity duration-200", tasks.isPlaceholderData && "opacity-60")}>
                {groups.flatMap(({ group, tasks: rows }) => [
                  ...(tab === "done"
                    ? []
                    : [
                        <li key={group} data-row data-out="none" className="pb-1 pt-3 text-[13px] font-semibold text-fg-2 md:text-[12.5px]">
                          {t(GROUP_TITLE[group])}
                        </li>,
                      ]),
                  ...rows.map((task) => (
                    <TaskRow key={task.id} task={task} tz={tz} labels={labels(task)} picked={shown?.id === task.id} onOpen={(e) => open(task, e)} onDone={onDone} />
                  )),
                ])}
              </ul>
            )}
          </Card>
        </div>

        {totalPages > 1 && (
          <nav aria-label={t("tasks.pagination")} className="mt-4 flex items-center justify-center gap-3 text-sm">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => turn(page - 1)}>
              {t("tasks.prev")}
            </Button>
            <span className="on-scene">{t("tasks.pageOf", { page, total: totalPages })}</span>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => turn(page + 1)}>
              {t("tasks.next")}
            </Button>
          </nav>
        )}
      </div>

      {shown && (
        <TaskPane
          ref={paneRef}
          task={shown}
          tz={tz}
          question={next !== null}
          onAnswer={(drop) => {
            if (drop) {
              setTaskDraft(null);
              next?.();
            }
            setNext(null);
          }}
          onDone={(task) => setPicked(task.id)}
          onClose={() =>
            leave(() => {
              setClosed(true);
              if (opener.current?.isConnected) opener.current.focus();
            })
          }
        />
      )}

      <TaskDialog target={dialog} tz={tz} onClose={() => setDialog(null)} />
    </div>
  );
}
