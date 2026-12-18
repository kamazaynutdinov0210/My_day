"use client";

import type { CalendarEvent, Notification, Task, TimeEntry } from "@my-day/types";
import { Button, Skeleton, StateMessage, TaskCheckbox, cn } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CalendarDays, ListChecks, Play, Plus, Sparkles, Square, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { formatDuration, formatTime, minutesOfDay, zonedDayRange } from "@/lib/time";
import {
  useActiveTasks, useCompleteTask, useMarkAllRead, useOverdueTasks, useTodayEvents, useUnreadNotifications,
} from "./queries";
import { TodaysHabitsCard } from "@/features/habits/components/today-card";

const RIBBON_START = 6 * 60; // 06:00
const RIBBON_SPAN = 18 * 60; // until 24:00

/** Stable entrance keys (not array indices); stagger 30ms, capped at 8 steps. */
const ENTER_ORDER = {
  header: 0,
  stats: 1,
  briefing: 2,
  schedule: 3,
  tasks: 4,
  notifications: 5,
  habits: 6,
  time: 7,
} as const;
type EnterKey = keyof typeof ENTER_ORDER;
const enterDelay = (key: EnterKey) => `${Math.min(ENTER_ORDER[key], 8) * 30}ms`;

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="h-full rounded-lg border border-line bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-medium">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function ListSkeleton() {
  return <div className="space-y-2"><Skeleton className="h-6" /><Skeleton className="h-6" /><Skeleton className="h-6 w-2/3" /></div>;
}

function greetingKey(hour: number): MessageKey {
  if (hour < 5) return "dashboard.goodNight";
  if (hour < 12) return "dashboard.goodMorning";
  if (hour < 18) return "dashboard.goodAfternoon";
  return "dashboard.goodEvening";
}

export function Dashboard() {
  const { t, dateLocale, locale } = useI18n();
  const router = useRouter();
  const me = useQuery({ queryKey: ["me"], queryFn: api.auth.me });
  const tz = me.data?.timezone ?? "Asia/Tashkent";
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // Display-only clock. Reminders are server-side (BullMQ); this timer never triggers anything.
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
  const range = useMemo(() => zonedDayRange(tz), [tz, dayKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const events = useTodayEvents(range);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(now));
  const greeting = t(greetingKey(hour));
  const scheduled = (events.data ?? []).reduce((sum, e) => {
    const start = Date.parse(e.startAt);
    const end = Date.parse(e.endAt);
    return sum + Math.max(0, (end - start) / 60000);
  }, 0);

  const activeStat = useActiveTasks();
  const overdueStat = useOverdueTasks(range.from);
  const unreadStat = useUnreadNotifications();

  const stats = [
    {
      label: t("dashboard.statEvents"),
      value: events.data ? String(events.data.length) : "—",
      icon: CalendarDays,
      tone: "text-accent-strong",
    },
    {
      label: t("dashboard.statActiveTasks"),
      value: activeStat.data ? String(activeStat.data.pagination.totalItems) : "—",
      icon: ListChecks,
      tone: "text-accent-strong",
    },
    {
      label: t("dashboard.statOverdue"),
      value: overdueStat.data ? String(overdueStat.data.pagination.totalItems) : "—",
      icon: TriangleAlert,
      tone: overdueStat.data && overdueStat.data.pagination.totalItems > 0 ? "text-bad" : "text-muted",
    },
    {
      label: t("dashboard.statUnread"),
      value: unreadStat.data ? String(unreadStat.data.pagination.totalItems) : "—",
      icon: Bell,
      tone: "text-accent-strong",
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <header data-enter="header" style={{ animationDelay: enterDelay("header") }} className="stagger-child flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm capitalize text-muted">
            {new Intl.DateTimeFormat(dateLocale, { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(now)}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">{greeting}{me.data ? `, ${me.data.name}` : ""}</h1>
        </div>
        <div className="flex flex-col items-end gap-2.5">
          <div className="text-right">
            <p className="text-3xl font-semibold font-mono tabular-nums sm:text-4xl">{formatTime(now.toISOString(), tz, dateLocale)}</p>
            <p className="text-sm text-muted">{events.data ? t("dashboard.calendarToday", { duration: formatDuration(Math.round(scheduled), locale) }) : "\u00a0"}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => router.push("/tasks")}>
              <Plus className="h-3.5 w-3.5" aria-hidden /> {t("nav.tasks")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/calendar")}>
              <CalendarDays className="h-3.5 w-3.5" aria-hidden /> {t("nav.calendar")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/ai")}>
              <Sparkles className="h-3.5 w-3.5" aria-hidden /> {t("nav.ai")}
            </Button>
          </div>
        </div>
      </header>

      <div data-enter="stats" style={{ animationDelay: enterDelay("stats") }} className="stagger-child grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-lg border border-line bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="line-clamp-2 text-[11px] leading-tight font-medium tracking-wide text-muted uppercase sm:text-xs">{s.label}</p>
              <s.icon className={cn("h-4 w-4 shrink-0", s.tone)} aria-hidden />
            </div>
            <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums">{s.value}</p>
          </div>
        ))}
      </div>

      <div data-enter="briefing" style={{ animationDelay: enterDelay("briefing") }} className="stagger-child">
        <BriefingSection />
      </div>

      <div data-enter="schedule" style={{ animationDelay: enterDelay("schedule") }} className="stagger-child">
        <Section title={t("dashboard.scheduleTitle")}>
          <DayRibbon events={events.data ?? []} tz={tz} now={now} />
          {events.isPending && <ListSkeleton />}
          {events.isError && <StateMessage tone="error" title={t("dashboard.eventsFailed")} hint={events.error.message}
            action={<Button variant="outline" size="sm" onClick={() => events.refetch()}>{t("dashboard.retry")}</Button>} />}
          {events.data && events.data.length === 0 && (
            <StateMessage title={t("dashboard.noEventsTitle")} hint={t("dashboard.noEventsHint")} />
          )}
          {events.data && events.data.length > 0 && (
            <ul className="animate-content-in mt-4 space-y-1.5 text-sm">
              {events.data.slice(0, 6).map((e) => (
                <li key={e.id} className="flex gap-3">
                  <span className="w-24 shrink-0 font-mono tabular-nums text-muted">{formatTime(e.startAt, tz, dateLocale)}–{formatTime(e.endAt, tz, dateLocale)}</span>
                  <span className="truncate">{e.title}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div data-enter="tasks" style={{ animationDelay: enterDelay("tasks") }} className="stagger-child">
          <TasksSection overdueBefore={range.from} />
        </div>
        <div data-enter="notifications" style={{ animationDelay: enterDelay("notifications") }} className="stagger-child">
          <NotificationsSection />
        </div>
      </div>

      <div data-enter="habits" style={{ animationDelay: enterDelay("habits") }} className="stagger-child">
        <TodaysHabitsCard tz={tz} />
      </div>

      <div data-enter="time" style={{ animationDelay: enterDelay("time") }} className="stagger-child">
        <TimeTrackingSection tz={tz} range={range} />
      </div>
    </div>
  );
}

function DayRibbon({ events, tz, now }: { events: CalendarEvent[]; tz: string; now: Date }) {
  const { t, dateLocale } = useI18n();
  const pct = (min: number) => Math.max(0, Math.min(100, ((min - RIBBON_START) / RIBBON_SPAN) * 100));
  const nowPct = pct(minutesOfDay(now.toISOString(), tz));
  return (
    <div className="relative h-14 rounded-md bg-elevated" role="img"
      aria-label={t("dashboard.ribbonLabel", { count: events.length })}>
      {[6, 9, 12, 15, 18, 21].map((h) => (
        <span key={h} aria-hidden className="absolute top-full mt-1 -translate-x-1/2 text-xs text-muted" style={{ left: `${pct(h * 60)}%` }}>
          {String(h).padStart(2, "0")}
        </span>
      ))}
      {events.map((e) => {
        const start = minutesOfDay(e.startAt, tz);
        const end = Math.max(start + 15, minutesOfDay(e.endAt, tz) || 24 * 60);
        return (
          <div key={e.id} title={`${e.title}, ${formatTime(e.startAt, tz, dateLocale)}–${formatTime(e.endAt, tz, dateLocale)}`}
            className="absolute inset-y-2 min-w-1 overflow-hidden rounded-[3px] bg-btn/90 px-1.5 text-xs leading-10 text-btn-fg"
            style={{ left: `${pct(start)}%`, width: `${Math.max(0.8, pct(end) - pct(start))}%` }}>
            <span className="hidden sm:inline">{e.title}</span>
          </div>
        );
      })}
      <div aria-hidden className="absolute inset-y-0 w-0.5 bg-fg" style={{ left: `${nowPct}%` }} />
    </div>
  );
}

function TaskRow({ task }: { task: Task }) {
  const { t } = useI18n();
  const complete = useCompleteTask();
  const [optimistic, setOptimistic] = useState(false);
  const done = optimistic || complete.isPending;
  return (
    <li data-done={done} className="task-row flex items-center gap-3 overflow-hidden text-sm">
      <TaskCheckbox
        checked={done}
        disabled={complete.isPending}
        label={t("dashboard.completeTask", { title: task.title })}
        onChange={() => {
          setOptimistic(true);
          complete.mutate(task.id, { onError: () => setOptimistic(false) });
        }}
      />
      <span className="task-title truncate">{task.title}</span>
      {(task.priority === "URGENT" || task.priority === "HIGH") && (
        <span className={cn("ml-auto shrink-0 text-xs font-medium", task.priority === "URGENT" ? "text-bad" : "text-muted")}>
          {task.priority === "URGENT" ? t("dashboard.urgent") : t("dashboard.important")}
        </span>
      )}
    </li>
  );
}

function TasksSection({ overdueBefore }: { overdueBefore: string }) {
  const { t } = useI18n();
  const active = useActiveTasks();
  const overdue = useOverdueTasks(overdueBefore);
  // Build once so the active-list filter below is O(n) instead of O(n*m).
  const overdueIds = new Set((overdue.data?.items ?? []).map((t) => t.id));
  const retry = () => { void active.refetch(); void overdue.refetch(); };
  return (
    <Section title={t("dashboard.tasksTitle")} aside={overdue.data && overdue.data.pagination.totalItems > 0
      ? <span className="font-mono text-sm tabular-nums text-bad">{t("dashboard.overdueCount", { count: overdue.data.pagination.totalItems })}</span> : null}>
      {(active.isPending || overdue.isPending) && <ListSkeleton />}
      {(active.isError || overdue.isError) && (
        <StateMessage tone="error" title={t("dashboard.tasksFailed")} hint={(active.error ?? overdue.error)?.message}
          action={<Button variant="outline" size="sm" onClick={retry}>{t("dashboard.retry")}</Button>} />
      )}
      {active.data && overdue.data && (
        active.data.items.length + overdue.data.items.length === 0 ? (
          <StateMessage title={t("dashboard.noTasksTitle")} hint={t("dashboard.noTasksHint")} />
        ) : (
          <ul className="animate-content-in space-y-2.5">
            {overdue.data.items.map((t) => <TaskRow key={t.id} task={t} />)}
            {active.data.items.filter((t) => !overdueIds.has(t.id)).map((t) => <TaskRow key={t.id} task={t} />)}
          </ul>
        )
      )}
    </Section>
  );
}

function NotificationsSection() {
  const { t } = useI18n();
  const unread = useUnreadNotifications();
  const markAll = useMarkAllRead();
  return (
    <Section title={t("dashboard.notificationsTitle")} aside={unread.data && unread.data.pagination.totalItems > 0 && (
      <Button variant="ghost" size="sm" disabled={markAll.isPending} onClick={() => markAll.mutate()}>{t("dashboard.markAllRead")}</Button>
    )}>
      {unread.isPending && <ListSkeleton />}
      {unread.isError && <StateMessage tone="error" title={t("dashboard.notificationsFailed")} hint={unread.error.message}
        action={<Button variant="outline" size="sm" onClick={() => unread.refetch()}>{t("dashboard.retry")}</Button>} />}
      {unread.data && (unread.data.items.length === 0
        ? <StateMessage title={t("dashboard.noNotifications")} />
        : <ul className="animate-content-in space-y-3 text-sm">
            {unread.data.items.map((n: Notification) => (
              <li key={n.id} className="flex gap-2.5">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" aria-hidden />
                <span className="min-w-0">
                  <span className="block font-medium">{n.title}</span>
                  <span className="block text-muted">{n.message}</span>
                </span>
              </li>
            ))}
            {unread.data.pagination.totalItems > unread.data.items.length && (
              <li className="text-muted">{t("dashboard.moreCount", { count: unread.data.pagination.totalItems - unread.data.items.length })}</li>
            )}
          </ul>)}
    </Section>
  );
}

function BriefingSection() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const briefing = useQuery({ queryKey: ["briefing", "today"], queryFn: () => api.briefing.today() });
  const regenerate = useMutation({
    mutationFn: () => api.briefing.generate({}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["briefing"] }),
  });
  const stats = briefing.data?.stats as unknown as
    | { meetingsCount?: number; activeTasks?: number; overdueTasks?: number; yesterdayCompleted?: number; yesterdayCompletedTasks?: number; focusMinutes?: number; yesterdayFocusMinutes?: number }
    | undefined;
  const items = stats
    ? [
        { label: t("dashboard.briefingMeetings"), value: stats.meetingsCount ?? 0 },
        { label: t("dashboard.briefingActiveTasks"), value: stats.activeTasks ?? 0 },
        { label: t("dashboard.briefingOverdue"), value: stats.overdueTasks ?? 0 },
        { label: t("dashboard.briefingYesterdayCompleted"), value: stats.yesterdayCompletedTasks ?? stats.yesterdayCompleted ?? 0 },
        { label: t("dashboard.briefingFocusToday"), value: formatDuration(stats.focusMinutes ?? stats.yesterdayFocusMinutes ?? 0, locale) },
      ]
    : [];
  return (
    <Section
      title={t("dashboard.briefingTitle")}
      aside={
        <Button variant="ghost" size="sm" disabled={regenerate.isPending} onClick={() => regenerate.mutate()}>
          {t("dashboard.briefingRegenerate")}
        </Button>
      }
    >
      {briefing.isPending && <ListSkeleton />}
      {briefing.isError && (
        <StateMessage
          tone="error"
          title={t("dashboard.briefingFailed")}
          hint={briefing.error.message}
          action={<Button variant="outline" size="sm" onClick={() => briefing.refetch()}>{t("dashboard.retry")}</Button>}
        />
      )}
      {regenerate.isError && <StateMessage tone="error" title={t("dashboard.briefingFailed")} hint={regenerate.error.message} />}
      {briefing.data && (
        <div className="animate-content-in space-y-3">
          <p className="text-sm">
            {briefing.data.generatedBy === "ai"
              ? briefing.data.summary
              : t("dashboard.briefingSummary", {
                  meetings: stats?.meetingsCount ?? 0,
                  tasks: stats?.activeTasks ?? 0,
                })}
          </p>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {items.map((item) => (
              <div key={item.label}>
                <dt className="text-[11px] font-medium tracking-wide text-muted uppercase">{item.label}</dt>
                <dd className="mt-0.5 text-lg font-semibold font-mono tabular-nums">{item.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </Section>
  );
}

function TimeTrackingSection({ tz, range }: { tz: string; range: { from: string; to: string } }) {
  const { t, dateLocale, locale } = useI18n();
  const qc = useQueryClient();
  const [taskId, setTaskId] = useState("");
  const [note, setNote] = useState("");
  const entries = useQuery({
    queryKey: ["time-entries", "recent"],
    queryFn: () => api.timeEntries.list({ page: 1, pageSize: 20 }),
  });
  const tasks = useQuery({
    queryKey: ["tasks", "active-for-timer"],
    queryFn: () => api.tasks.list({ status: [...(["TODO", "IN_PROGRESS"] as const)], pageSize: 50 }),
  });
  const running = (entries.data?.items ?? []).find((e: TimeEntry) => !e.endedAt) ?? null;
  const todayMs = (entries.data?.items ?? []).reduce((sum: number, e: TimeEntry) => {
    if (e.startedAt < range.from || e.startedAt >= range.to) return sum;
    const end = e.endedAt ? Date.parse(e.endedAt) : Date.now();
    return sum + Math.max(0, end - Date.parse(e.startedAt));
  }, 0);

  function invalidate() {
    void qc.invalidateQueries({ queryKey: ["time-entries"] });
    void qc.invalidateQueries({ queryKey: ["briefing"] });
    void qc.invalidateQueries({ queryKey: ["analytics"] });
  }
  const start = useMutation({
    mutationFn: () =>
      api.timeEntries.create({
        startedAt: new Date().toISOString(),
        ...(taskId ? { taskId } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    onSuccess: () => {
      setNote("");
      invalidate();
    },
  });
  const stop = useMutation({
    mutationFn: (id: string) => api.timeEntries.stop(id),
    onSuccess: invalidate,
  });

  return (
    <Section title={t("dashboard.timeTitle")} aside={<span className="font-mono text-sm tabular-nums text-muted">{t("dashboard.timeTodayTotal")}: {formatDuration(Math.round(todayMs / 60000), locale)}</span>}>
      {entries.isPending && <ListSkeleton />}
      {entries.isError && (
        <StateMessage
          tone="error"
          title={t("dashboard.timeFailed")}
          hint={entries.error.message}
          action={<Button variant="outline" size="sm" onClick={() => entries.refetch()}>{t("dashboard.retry")}</Button>}
        />
      )}
      {(start.isError || stop.isError) && (
        <StateMessage tone="error" title={t("dashboard.timeFailed")} hint={(start.error ?? stop.error)?.message} />
      )}
      {entries.data && (
        <div className="animate-content-in space-y-4">
          <p className="text-sm font-medium" role="status">
            {running ? t("dashboard.timeRunning") : t("dashboard.timeIdle")}
            {running ? ` · ${formatTime(running.startedAt, tz, dateLocale)}` : ""}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block text-sm">
              <span className="text-muted">{t("dashboard.timeTaskLabel")}</span>
              <select
                className="mt-1 h-10 rounded-md border border-line bg-input px-3 text-sm"
                value={taskId}
                onChange={(e) => setTaskId(e.target.value)}
                disabled={Boolean(running)}
              >
                <option value="">{t("dashboard.timeNoTask")}</option>
                {(tasks.data?.items ?? []).map((task) => (
                  <option key={task.id} value={task.id}>{task.title}</option>
                ))}
              </select>
            </label>
            <label className="block min-w-48 flex-1 text-sm">
              <span className="text-muted">{t("dashboard.timeNotePlaceholder")}</span>
              <input
                className="mt-1 h-10 w-full rounded-md border border-line bg-input px-3 text-sm"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("dashboard.timeNotePlaceholder")}
                disabled={Boolean(running)}
              />
            </label>
            {running ? (
              <Button disabled={stop.isPending} onClick={() => stop.mutate(running.id)}>
                <Square className="h-3.5 w-3.5" aria-hidden /> {t("dashboard.timeStop")}
              </Button>
            ) : (
              <Button disabled={start.isPending} onClick={() => start.mutate()}>
                <Play className="h-3.5 w-3.5" aria-hidden /> {t("dashboard.timeStart")}
              </Button>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-sm font-medium">{t("dashboard.timeHistoryTitle")}</h3>
            {entries.data.items.length === 0 ? (
              <StateMessage title={t("dashboard.timeEmpty")} />
            ) : (
              <ul className="space-y-1.5 text-sm">
                {entries.data.items.slice(0, 8).map((e: TimeEntry) => (
                  <li key={e.id} className="flex flex-wrap gap-x-3 gap-y-1">
                    <span className="font-mono tabular-nums text-muted">{formatTime(e.startedAt, tz, dateLocale)}</span>
                    <span className="font-mono tabular-nums">{e.endedAt ? formatDuration(e.durationMinutes ?? 0, locale) : t("dashboard.timeRunning")}</span>
                    {e.note && <span className="min-w-0 truncate">{e.note}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Section>
  );
}
