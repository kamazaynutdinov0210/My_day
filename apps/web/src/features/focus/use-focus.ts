"use client";

import type { TimeEntry } from "@my-day/types";
import type { Page } from "@my-day/api-client";
import { useToast } from "@my-day/ui";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useOpenTasks, useToggleTask } from "@/features/tasks/queries";
import { api } from "@/lib/api";
import { useI18n, type Locale } from "@/lib/i18n";
import { FALLBACK_TIMEZONE, formatDuration, trackedMsWithin, zonedDayRange } from "@/lib/time";
import { useMe } from "@/lib/use-session";
import { clearFocus, readSession, useFocusStore } from "./session";

const ENTRIES = ["time-entries", "recent"];

const SECOND = 1000;

/** Ticks on the full seconds of what is running, so none is shown twice or skipped; otherwise twice a minute, for the date. */
function useNow(since: string | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const step = since ? SECOND : 30 * SECOND;
    const origin = since ? Date.parse(since) : 0;
    let timer = 0;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      timer = window.setTimeout(tick, step - ((((time - origin) % step) + step) % step));
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [since]);
  return now;
}

/** "50 min", and "<1 min" instead of a zero. */
export const sessionLength = (minutes: number, locale: Locale) => (minutes < 1 ? `<${formatDuration(1, locale)}` : formatDuration(minutes, locale));

const useEntries = () => useQuery({ queryKey: ENTRIES, queryFn: () => api.timeEntries.list({ page: 1, pageSize: 50 }) });

/** Minutes tracked in the range so far, a running timer included. */
export function useTrackedMinutes(range: { from: string; to: string }, now: Date): number | undefined {
  const items = useEntries().data?.items;
  return items && Math.round(trackedMsWithin(items, range, now.getTime()) / 60_000);
}

/** One focus session on top of time entries: start, pause, continue and finish. Used by My Day and the focus page. */
export function useFocus() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const { since, taskId, note, goal } = useFocusStore();

  const entries = useEntries();
  const tasks = useOpenTasks();
  const items = entries.data?.items ?? [];
  const now = useNow(items.find((e) => !e.endedAt)?.startedAt);
  const range = zonedDayRange(tz, new Date(now));
  const session = readSession(items, since, range.from, now);

  // Says once that the length is reached, when that happens in front of the person and not when an older session loads.
  const goalMs = goal ? goal * 60_000 : Infinity;
  const before = useRef<number | null>(null);
  useEffect(() => {
    if (!entries.data) return;
    if (goal && session.state === "running" && before.current !== null && before.current < goalMs && session.ms >= goalMs)
      toast(t("focus.reached", { count: goal }), { description: t("focus.reachedHint"), tone: "success", duration: 12_000 });
    before.current = session.ms;
  }, [entries.data, goal, goalMs, session.state, session.ms, toast, t]);

  // A finished or deleted task is no longer offered, so it cannot be continued with either.
  const offered = tasks.data?.items ?? [];
  const complete = tasks.data && tasks.data.pagination.totalItems <= offered.length;
  const chosen = session.running ? (session.running.taskId ?? "") : complete && !offered.some((x) => x.id === taskId) ? "" : taskId;

  /** Puts a changed entry into the list at once; without it the button would flash back until the list is loaded again. */
  const show = (entry: TimeEntry) => {
    qc.setQueryData<Page<TimeEntry>>(ENTRIES, (old) => old && { ...old, items: [entry, ...old.items.filter((e) => e.id !== entry.id)] });
    for (const queryKey of [["time-entries"], ["briefing"], ["analytics"]]) void qc.invalidateQueries({ queryKey });
  };
  const onError = (error: Error) => {
    toast(t("focus.failed"), { tone: "error", description: error.message });
    void qc.invalidateQueries({ queryKey: ["time-entries"] });
  };
  const start = useMutation({
    mutationFn: (task: string) =>
      api.timeEntries.create({
        startedAt: new Date().toISOString(),
        ...(task ? { taskId: task } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    onSuccess: (entry, task) => {
      if (session.state === "idle") useFocusStore.setState({ since: entry.startedAt, taskId: task });
      show(entry);
    },
    onError,
  });
  const stop = useMutation({ mutationFn: (id: string) => api.timeEntries.stop(id), onSuccess: show, onError });
  const toggleTask = useToggleTask();

  const finish = async () => {
    const minutes = Math.round(session.ms / 60_000);
    if (session.running) {
      // The error is already on the screen, and the session goes on.
      const ended = await stop.mutateAsync(session.running.id).catch(() => null);
      if (!ended) return;
    }
    clearFocus();
    toast(t("focus.saved", { duration: sessionLength(minutes, locale) }), {
      duration: 8000,
      ...(offered.some((x) => x.id === chosen)
        ? { action: { label: t("focus.taskDone"), onClick: () => toggleTask.mutate({ id: chosen, done: false }) } }
        : {}),
    });
  };

  return {
    ...session,
    entries,
    tasks: offered,
    range,
    tz,
    taskId: chosen,
    note: session.running ? (session.running.note ?? "") : note,
    goal,
    /** 0 to 1; stays 0 without a goal. */
    part: Math.min(1, session.ms / goalMs),
    reached: session.ms >= goalMs,
    todayMinutes: Math.round(trackedMsWithin(items, range, now) / 60_000),
    choose: (patch: { taskId?: string; note?: string; goal?: number | null }) => useFocusStore.setState(patch),
    /** Starts or continues; `task` is for a session that begins with another task than the chosen one. */
    start: (task = chosen) => start.mutate(task),
    pause: () => session.running && stop.mutate(session.running.id),
    finish: () => void finish(),
    busy: start.isPending || stop.isPending,
  };
}

export type Focus = ReturnType<typeof useFocus>;

/** Titles of the tasks behind time entries, also of finished ones, which the timer no longer offers. */
export function useTaskTitles(focus: Focus): (taskId: string | null) => string | undefined {
  const known = new Map(focus.tasks.map((task) => [task.id, task.title]));
  const missing = [...new Set([focus.taskId, ...(focus.entries.data?.items ?? []).map((e) => e.taskId)])].filter((id): id is string => !!id && !known.has(id));
  const loaded = useQueries({
    queries: missing.map((id) => ({ queryKey: ["task-title", id], queryFn: () => api.tasks.get(id), staleTime: 60_000, retry: false })),
  });
  missing.forEach((id, i) => {
    const title = loaded[i]?.data?.title;
    if (title) known.set(id, title);
  });
  return (id) => (id ? known.get(id) : undefined);
}
