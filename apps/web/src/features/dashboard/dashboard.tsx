"use client";

import type { CalendarEvent } from "@my-day/types";
import { Button, Skeleton } from "@my-day/ui";
import { Plus, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { Avatar } from "@/components/account-menu";
import { Roll } from "@/components/roll";
import { BellLink } from "@/components/top-bar";
import { FocusCard } from "@/features/focus/components/focus-card";
import { TodaysHabitsCard, useTodayHabits } from "@/features/habits/components/today-card";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { FALLBACK_TIMEZONE, formatDate, formatDuration, formatTime, minutesOfDay, zonedDayRange, zonedYmd } from "@/lib/time";
import { useNow } from "@/lib/use-now";
import { useMe } from "@/lib/use-session";
import { useUi } from "@/stores/ui";
import { DayArc } from "./components/day-arc";
import { ScheduleCard } from "./components/schedule-card";
import { SummaryCard } from "./components/summary-card";
import { TasksCard } from "./components/tasks-card";
import { useCompletedToday, useTasksDueBefore, useTodayEvents } from "./queries";

/** An event this close is named even while another one is still going on. */
const SOON = 15 * 60_000;

function greetingKey(hour: number): MessageKey {
  if (hour < 5) return "dashboard.goodNight";
  if (hour < 12) return "dashboard.goodMorning";
  if (hour < 18) return "dashboard.goodAfternoon";
  return "dashboard.goodEvening";
}

export function Dashboard() {
  const { t, dateLocale } = useI18n();
  const router = useRouter();
  const { setAddOpen, setPaletteOpen, ask } = useUi();
  const me = useMe();
  const tz = me.data?.timezone ?? FALLBACK_TIMEZONE;
  const now = useNow();

  const dayKey = zonedYmd(now.toISOString(), tz);
  const range = useMemo(() => zonedDayRange(tz), [tz, dayKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const events = useTodayEvents(range);
  const hour = Math.floor(minutesOfDay(now.toISOString(), tz) / 60);
  const date = formatDate(now, dateLocale, { timeZone: tz, weekday: "long", day: "numeric", month: "long" });

  const arc = { events: events.data ?? [], tz, now, dayStart: range.from };
  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <div className="grid gap-3 md:gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col md:px-6 md:pb-3 md:pt-2.5">
          <div data-rise className="flex min-h-11 items-center gap-1">
            <div className="min-w-0 flex-1">
              <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.022em] md:text-2xl">
                {t(greetingKey(hour))}
                {me.data && <span className="max-md:hidden">, {me.data.name}</span>}
              </h1>
              <p className="on-scene first-letter:uppercase">
                {date}
                <span className="max-md:hidden">, {formatTime(now.toISOString(), tz, dateLocale)}</span>
              </p>
            </div>
            <div className="flex gap-2 self-start max-md:hidden">
              <Button variant="secondary" onClick={() => setAddOpen(true)}>
                <Plus className="h-[15px] w-[15px]" aria-hidden /> {t("add.task")}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  ask({ href: "/calendar", open: "new" });
                  router.push("/calendar");
                }}
              >
                <Plus className="h-[15px] w-[15px]" aria-hidden /> {t("add.event")}
              </Button>
              <Button variant="secondary" onClick={() => router.push("/ai")}>
                <Sparkles className="h-[15px] w-[15px]" aria-hidden /> {t("dashboard.ask")}
              </Button>
            </div>
            <div className="-mr-1 flex items-center self-start md:hidden">
              <Button variant="ghost" size="icon" aria-label={t("shell.search")} onClick={() => setPaletteOpen(true)}>
                <Search className="h-[22px] w-[22px]" strokeWidth={1.75} aria-hidden />
              </Button>
              <BellLink />
              <Link href="/settings" aria-label={t("nav.settings")} className="grid h-11 w-11 place-items-center">
                <Avatar name={me.data?.name} className="h-9 w-9 text-sm" />
              </Link>
            </div>
          </div>

          <div className="relative mx-auto mt-2 w-full max-w-[660px] md:mt-1">
            <DayArc {...arc} className="max-md:hidden" />
            <DayArc {...arc} thin className="md:hidden" />
            <div data-rise className="absolute inset-x-0 top-[53%] text-center md:top-[42%]">
              <DayProgress tz={tz} range={range} />
              <p className="mt-3 truncate px-4 font-medium max-md:hidden">{events.data && <NextEvent events={events.data} tz={tz} now={now} />}</p>
            </div>
          </div>
          <p data-rise className="mt-2 min-h-6 text-center font-medium md:hidden">
            {events.data && <NextEvent events={events.data} tz={tz} now={now} />}
          </p>
        </div>
        <FocusCard />
      </div>

      <div className="grid gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_340px]">
        <TasksCard range={range} tz={tz} />
        <ScheduleCard events={events} range={range} tz={tz} now={now} />
        <TodaysHabitsCard tz={tz} className="md:max-xl:col-span-2" />
      </div>
      <SummaryCard events={events.data?.length} range={range} now={now} />
    </div>
  );
}

/** Everything finished today out of that plus what is still open for today: tasks and habits together. */
function DayProgress({ tz, range }: { tz: string; range: { from: string; to: string } }) {
  const { t } = useI18n();
  const completed = useCompletedToday(range);
  const open = useTasksDueBefore(range.to);
  const habits = useTodayHabits(tz);
  if (completed.isError || open.isError || habits.matrix.isError) return null;
  if (!completed.data && completed.isPending) return <Skeleton className="mx-auto h-12 w-36" />;
  if (!open.data || !habits.matrix.data) return <Skeleton className="mx-auto h-12 w-36" />;

  const done = (completed.data ?? 0) + habits.done;
  const total = done + open.data.pagination.totalItems + habits.rows.length - habits.done;
  if (total === 0) return <p className="text-lg font-semibold tracking-[-0.018em]">{t("dashboard.freeDay")}</p>;
  return (
    <>
      <p className="text-[38px] font-semibold leading-[1.1] tracking-[-0.035em] md:text-[44px]">
        <Roll>{done}</Roll> {t("dashboard.of")} <Roll>{total}</Roll>
      </p>
      <p className="on-scene text-[13px] md:text-sm">{t("dashboard.doneToday")}</p>
    </>
  );
}

function NextEvent({ events, tz, now }: { events: CalendarEvent[]; tz: string; now: Date }) {
  const { t, locale, dateLocale } = useI18n();
  const time = now.getTime();
  const next = events.find((e) => Date.parse(e.startAt) > time);
  const current = events.find((e) => Date.parse(e.startAt) <= time && Date.parse(e.endAt) > time);
  const wait = next ? Date.parse(next.startAt) - time : Infinity;
  if (current && wait > SOON) return t("dashboard.nowUntil", { title: current.title, time: formatTime(current.endAt, tz, dateLocale) });
  if (next) return t("dashboard.nextIn", { title: next.title, duration: formatDuration(Math.max(1, Math.round(wait / 60_000)), locale) });
  return t(events.length > 0 ? "dashboard.noMoreEvents" : "dashboard.noEventsTitle");
}
