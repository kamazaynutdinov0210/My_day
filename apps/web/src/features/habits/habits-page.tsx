"use client";

import type { Habit, HabitCell } from "@my-day/types";
import { Button, Card, Skeleton, StateMessage, cn } from "@my-day/ui";
import { ChevronLeft, ChevronRight, Repeat, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AddButton } from "@/components/add-button";
import { PageHead } from "@/components/page-head";
import { Roll } from "@/components/roll";
import { RowsSkeleton } from "@/components/rows-skeleton";
import { addDaysYmd, weekDaysOf } from "@/features/calendar/range";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { FALLBACK_TIMEZONE, formatDay, zonedYmd } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";
import { useMedia } from "@/lib/use-media";
import { useNow } from "@/lib/use-now";
import { useRequest } from "@/lib/use-request";
import { useMe } from "@/lib/use-session";
import { HabitDialog, type HabitTarget } from "./components/habit-form";
import { HabitRow } from "./components/habit-row";
import { ManageDialog } from "./components/manage-dialog";
import { MonthStrips } from "./components/month-strips";
import { MonthRing, MonthSummary, WeekBars } from "./components/month-summary";
import { DayMark, MonthTable, STATE_NAME } from "./components/month-table";
import { RankedLists } from "./components/ranked-lists";
import { StarterPrompt } from "./components/starter-prompt";
import { TrendChart } from "./components/trend-chart";
import { WeekRings } from "./components/week-rings";
import { habitsOn, monthTitle, readMonth, shiftMonth, tallyOf, type HabitMonth } from "./month";
import { useHabitMatrix, useHabits, useToggleHabitDay } from "./queries";

export function HabitsPage() {
  const { t, dateLocale } = useI18n();
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const today = zonedYmd(useNow().toISOString(), tz);
  const phone = useMedia("(max-width: 767px)");

  const [editing, setEditing] = useState<HabitTarget | null>(null);
  const [managing, setManaging] = useState(false);
  useRequest("/habits", ({ title }) => setEditing({ habit: null, name: title }));

  // `null` is the current month, also after midnight on the last day.
  const [picked, setPicked] = useState<string | null>(null);
  const thisMonth = today.slice(0, 7);
  const month = picked ?? thisMonth;
  const goTo = (next: string) => setPicked(next === thisMonth ? null : next);

  const habits = useHabits();
  const matrix = useHabitMatrix(month, true);
  const deleted = useDeletedIds();
  const data = useMemo(() => (matrix.data ? readMonth(matrix.data, deleted) : null), [matrix.data, deleted]);
  const toggle = useToggleHabitDay();
  const onToggle = (cell: HabitCell) => toggle.mutate({ habitId: cell.habitId, date: cell.date, completed: !cell.completed });
  const onEdit = (habit: Habit) => setEditing({ habit });

  // Someone without any habit is offered a set to begin with, once per visit.
  const none = habits.data?.length === 0;
  const [offered, setOffered] = useState<"open" | "closed" | null>(null);
  useEffect(() => {
    if (none) setOffered((state) => state ?? "open");
  }, [none]);

  const failed = matrix.error ?? habits.error;
  const title = monthTitle(month, dateLocale);
  const name = month === thisMonth ? t("habits.thisMonth") : title;
  const waiting = cn("transition-opacity duration-200", matrix.isPlaceholderData && "opacity-60");

  const turn = (dir: 1 | -1, label: MessageKey) => (
    <Button variant="ghost" size="icon" aria-label={t(label)} onClick={() => goTo(shiftMonth(month, dir))}>
      {dir < 0 ? <ChevronLeft className="h-5 w-5 md:h-[18px] md:w-[18px]" aria-hidden /> : <ChevronRight className="h-5 w-5 md:h-[18px] md:w-[18px]" aria-hidden />}
    </Button>
  );
  const arrows = (
    <>
      {turn(-1, "habits.prevMonth")}
      {turn(1, "habits.nextMonth")}
      {month !== thisMonth && (
        <Button variant="secondary" size="sm" className="ml-1" onClick={() => setPicked(null)}>
          {t("habits.today")}
        </Button>
      )}
    </>
  );

  return (
    <div>
      {phone ? (
        <PageHead title={t("nav.habits")} className="gap-x-0">
          <Button variant="ghost" size="icon" className="ml-auto" aria-label={t("habits.manage")} onClick={() => setManaging(true)}>
            <SlidersHorizontal className="h-[22px] w-[22px]" strokeWidth={1.75} aria-hidden />
          </Button>
          <AddButton label={t("habits.add")} onClick={() => setEditing({ habit: null })} />
        </PageHead>
      ) : (
        <PageHead
          title={
            <>
              <span className="sr-only">{t("nav.habits")}: </span>
              <Roll>{title}</Roll>
            </>
          }
        >
          <div className="flex items-center gap-1">{arrows}</div>
          <Button variant="outline" className="ml-auto" onClick={() => setManaging(true)}>
            {t("habits.manage")}
          </Button>
          <AddButton label={t("habits.add")} onClick={() => setEditing({ habit: null })} />
        </PageHead>
      )}

      {failed && !data ? (
        <Card>
          <StateMessage
            tone="error"
            title={t("habits.loadFailed")}
            hint={failed.message}
            action={
              <Button variant="outline" size="sm" onClick={() => void Promise.all([habits.refetch(), matrix.refetch()])}>
                {t("common.retry")}
              </Button>
            }
          />
        </Card>
      ) : !data ? (
        <Waiting phone={phone} />
      ) : data.lines.length === 0 ? (
        <Card>
          <StateMessage
            align="center"
            icon={<Repeat className="h-5 w-5" aria-hidden />}
            title={t("habits.emptyTitle")}
            hint={t("habits.emptyHint")}
            action={
              <Button size="sm" onClick={() => setEditing({ habit: null })}>
                {t("habits.add")}
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-3 md:gap-4">
          {phone ? (
            <>
              <Days today={today} deleted={deleted} onMonth={goTo} />
              <Card aria-label={t("habits.calendarLabel", { month: title })} className={waiting}>
                <div className="-mr-2.5 -mt-1 mb-2 flex items-center">
                  <h2 className="mr-auto truncate text-[17px] font-semibold tracking-[-0.01em]">
                    <Roll>{title}</Roll>
                  </h2>
                  {arrows}
                </div>
                <MonthRing total={data.total} size={76} width={8} className="gap-4">
                  <p className="font-medium">
                    <Roll>{t("habits.completedCount", { completed: data.total.done, scheduled: data.total.planned })}</Roll>
                  </p>
                  <p className="text-sm text-fg-2">{`${t("habits.bestStreak")}: ${t("duration.days", { count: Math.max(...data.lines.map((line) => line.longest)) })}`}</p>
                </MonthRing>
                <MonthStrips key={data.days[0]?.date} month={data} today={today} onEdit={onEdit} />
              </Card>
              <WeekBars weeks={data.weeks} className={waiting} />
            </>
          ) : (
            <>
              <MonthSummary month={data} name={name} today={today} />
              <Card aria-label={t("habits.calendarLabel", { month: title })} className={waiting}>
                <MonthTable key={data.days[0]?.date} month={data} today={today} label={t("habits.calendarLabel", { month: title })} onToggle={onToggle} onEdit={onEdit} />
                <Legend />
              </Card>
            </>
          )}
          <Rest month={data} />
        </div>
      )}

      <HabitDialog target={editing} today={today} onClose={() => setEditing(null)} />
      <ManageDialog open={managing} onClose={() => setManaging(false)} onEdit={onEdit} />
      <StarterPrompt open={offered === "open" && editing === null} today={today} onClose={() => setOffered("closed")} />
    </div>
  );
}

/** Phones: the week as rings and the habits of the picked day, which can be ticked for any past day too. */
function Days({ today, deleted, onMonth }: { today: string; deleted: ReadonlySet<string>; onMonth: (month: string) => void }) {
  const { t, dateLocale } = useI18n();
  // `null` is today, also after midnight.
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? today;
  const week = weekDaysOf(day);
  // A week can lie in two months.
  const first = useHabitMatrix(week[0]!.slice(0, 7), true).data;
  const last = useHabitMatrix(week[6]!.slice(0, 7), true).data;
  const on = (date: string) => {
    const matrix = [first, last].find((m) => m?.month === date.slice(0, 7));
    return matrix ? habitsOn(matrix, date, deleted) : undefined;
  };
  const goTo = (next: string) => {
    setPicked(next === today ? null : next);
    onMonth(next.slice(0, 7));
  };
  const step = (dir: 1 | -1) => goTo(addDaysYmd(day, dir * 7));
  const rows = on(day);
  return (
    <div>
      <div data-rise className="-mt-2 mb-1 flex min-h-11 items-center">
        <h2 className="on-scene mr-auto truncate text-[15px] font-medium first-letter:uppercase">
          {day === today && `${t("habits.today")}, `}
          {formatDay(day, dateLocale, { weekday: "short", day: "numeric", month: "long" })}
        </h2>
        <Button variant="ghost" size="icon" aria-label={t("calendar.prev")} onClick={() => step(-1)}>
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </Button>
        <Button variant="ghost" size="icon" className="-mr-2" aria-label={t("calendar.next")} onClick={() => step(1)}>
          <ChevronRight className="h-5 w-5" aria-hidden />
        </Button>
        {day !== today && (
          <Button variant="secondary" size="sm" className="ml-3" onClick={() => goTo(today)}>
            {t("habits.today")}
          </Button>
        )}
      </div>
      <WeekRings days={week} value={day} today={today} tallyOn={(date) => tallyOf(on(date)?.map((item) => item.cell) ?? [])} onPick={goTo} onTurn={step} />
      <Card aria-label={formatDay(day, dateLocale)} className="py-2">
        {!rows && <RowsSkeleton />}
        {rows?.length === 0 && <StateMessage title={t(day === today ? "habits.todayEmpty" : "habits.dayEmpty")} />}
        <ul data-flow data-glide>
          {rows?.map((item) => <HabitRow key={item.habit.id} item={item} today={today} />)}
        </ul>
      </Card>
    </div>
  );
}

function Legend() {
  const { t } = useI18n();
  return (
    <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-8 gap-y-1.5 text-[13px] text-fg-2">
      <p>{t("habits.bandHint")}</p>
      <div className="flex flex-wrap gap-x-5 gap-y-1.5">
        {(["done", "due", "missed", "later"] as const).map((state) => (
          <span key={state} className="flex items-center gap-2">
            <span aria-hidden className="grid h-5 min-w-5 place-items-center">
              {state === "done" ? <span className="h-3.5 w-7 rounded-full bg-accent" /> : <DayMark state={state} />}
            </span>
            {t(STATE_NAME[state])}
          </span>
        ))}
      </div>
    </div>
  );
}

/** What stands under the month on every screen. */
function Rest({ month }: { month: HabitMonth }) {
  const { t } = useI18n();
  if (month.total.planned === 0)
    return (
      <Card>
        <p className="text-sm text-fg-2">{t("habits.monthEmpty")}</p>
      </Card>
    );
  return (
    <>
      <TrendChart days={month.days} />
      <RankedLists lines={month.lines} />
    </>
  );
}

function Waiting({ phone }: { phone: boolean }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-3 md:gap-4">
      {phone ? (
        <Skeleton className="h-16 rounded-2xl" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 min-[1180px]:grid-cols-[300px_minmax(0,1fr)_minmax(0,1fr)]">
          {[0, 1, 2].map((i) => (
            <Card key={i} className={cn("flex h-[134px] items-center gap-[18px]", i === 2 && "md:max-[1179px]:col-span-2")}>
              {i === 0 && <Skeleton className="h-24 w-24 rounded-full" />}
              <span className="flex-1 space-y-2.5">
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-4 w-1/3" />
              </span>
            </Card>
          ))}
        </div>
      )}
      <Card>
        <RowsSkeleton />
      </Card>
    </div>
  );
}
