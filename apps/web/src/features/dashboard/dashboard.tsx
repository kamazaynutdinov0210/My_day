"use client";

import type { CalendarEvent, Notification, Task } from "@my-day/types";
import { Button, Skeleton, StateMessage, cn } from "@my-day/ui";
import { useQuery } from "@tanstack/react-query";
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

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-surface p-5">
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

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm capitalize text-muted">
            {new Intl.DateTimeFormat(dateLocale, { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(now)}
          </p>
          <h1 className="text-3xl font-semibold">{greeting}{me.data ? `, ${me.data.name}` : ""}</h1>
        </div>
        <div className="text-right">
          <p className="text-4xl font-semibold tabular-nums">{formatTime(now.toISOString(), tz, dateLocale)}</p>
          <p className="text-sm text-muted">{events.data ? t("dashboard.calendarToday", { duration: formatDuration(Math.round(scheduled), locale) }) : "\u00a0"}</p>
        </div>
      </header>

      <Section title={t("dashboard.scheduleTitle")}>
        <DayRibbon events={events.data ?? []} tz={tz} now={now} />
        {events.isPending && <ListSkeleton />}
        {events.isError && <StateMessage tone="error" title={t("dashboard.eventsFailed")} hint={events.error.message}
          action={<Button variant="outline" size="sm" onClick={() => events.refetch()}>{t("dashboard.retry")}</Button>} />}
        {events.data && events.data.length === 0 && (
          <StateMessage title={t("dashboard.noEventsTitle")} hint={t("dashboard.noEventsHint")} />
        )}
        {events.data && events.data.length > 0 && (
          <ul className="mt-4 space-y-1.5 text-sm">
            {events.data.slice(0, 6).map((e) => (
              <li key={e.id} className="flex gap-3">
                <span className="w-24 shrink-0 tabular-nums text-muted">{formatTime(e.startAt, tz, dateLocale)}–{formatTime(e.endAt, tz, dateLocale)}</span>
                <span className="truncate">{e.title}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <div className="grid gap-6 md:grid-cols-2">
        <TasksSection overdueBefore={range.from} />
        <NotificationsSection />
      </div>

      <TodaysHabitsCard tz={tz} />
    </div>
  );
}

function DayRibbon({ events, tz, now }: { events: CalendarEvent[]; tz: string; now: Date }) {
  const { t, dateLocale } = useI18n();
  const pct = (min: number) => Math.max(0, Math.min(100, ((min - RIBBON_START) / RIBBON_SPAN) * 100));
  const nowPct = pct(minutesOfDay(now.toISOString(), tz));
  return (
    <div className="relative h-14 rounded-md bg-raised" role="img"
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
            className="absolute inset-y-2 min-w-1 overflow-hidden rounded-sm bg-accent/80 px-1.5 text-xs leading-10 text-accent-fg"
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
  return (
    <li className="flex items-center gap-3 text-sm">
      <input type="checkbox" className="size-4 accent-[rgb(var(--accent))]" aria-label={t("dashboard.completeTask", { title: task.title })}
        disabled={complete.isPending} checked={complete.isPending} onChange={() => complete.mutate(task.id)} />
      <span className="truncate">{task.title}</span>
      {(task.priority === "URGENT" || task.priority === "HIGH") && (
        <span className={cn("ml-auto shrink-0 text-xs", task.priority === "URGENT" ? "text-bad" : "text-muted")}>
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
      ? <span className="text-sm text-bad">{t("dashboard.overdueCount", { count: overdue.data.pagination.totalItems })}</span> : null}>
      {(active.isPending || overdue.isPending) && <ListSkeleton />}
      {(active.isError || overdue.isError) && (
        <StateMessage tone="error" title={t("dashboard.tasksFailed")} hint={(active.error ?? overdue.error)?.message}
          action={<Button variant="outline" size="sm" onClick={retry}>{t("dashboard.retry")}</Button>} />
      )}
      {active.data && overdue.data && (
        active.data.items.length + overdue.data.items.length === 0 ? (
          <StateMessage title={t("dashboard.noTasksTitle")} hint={t("dashboard.noTasksHint")} />
        ) : (
          <ul className="space-y-2.5">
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
        : <ul className="space-y-3 text-sm">
            {unread.data.items.map((n: Notification) => (
              <li key={n.id}>
                <p className="font-medium">{n.title}</p>
                <p className="text-muted">{n.message}</p>
              </li>
            ))}
            {unread.data.pagination.totalItems > unread.data.items.length && (
              <li className="text-muted">{t("dashboard.moreCount", { count: unread.data.pagination.totalItems - unread.data.items.length })}</li>
            )}
          </ul>)}
    </Section>
  );
}
