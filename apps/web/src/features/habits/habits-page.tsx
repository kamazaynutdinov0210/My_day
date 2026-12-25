"use client";

import type { Habit, HabitCellStatus } from "@my-day/types";
import { Button, Skeleton, StateMessage, cn } from "@my-day/ui";
import { Check, ChevronLeft, ChevronRight, Pencil, Plus, Repeat } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { formatDate, weekdayName, zonedYmd } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";
import { useHabitsUi } from "@/stores/habits";
import { useClearHabitLog, useHabitMatrix, useHabitStats, useHabits, useSetHabitLog } from "./queries";
import { HabitSummaryRow } from "./components/summary-row";
import { HabitTrendChart } from "./components/trend-chart";
import { HabitRankedLists } from "./components/ranked-lists";
import { HabitDrawer } from "./components/habit-drawer";
import { StarterPrompt } from "./components/starter-prompt";
import { habitGlyph } from "./habit-glyph";

function monthLabel(monthKey: string, locale: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return formatDate(new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, 1)), locale, { timeZone: "UTC", month: "long", year: "numeric" });
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay();
}

export function HabitsPage() {
  const { t, dateLocale } = useI18n();
  const { month, setMonth, setEditing, setStarterOpen, starterOpen, setManageOpen } = useHabitsUi();
  const [firstVisitChecked, setFirstVisitChecked] = useState(false);

  const me = useQuery({ queryKey: ["me"], queryFn: api.auth.me });
  const tz = me.data?.timezone ?? "Asia/Tashkent";
  const today = zonedYmd(new Date().toISOString(), tz);
  const habits = useHabits(false);
  const matrix = useHabitMatrix(month);
  const stats = useHabitStats(month);
  const setLog = useSetHabitLog();
  const clearLog = useClearHabitLog();

  // First-visit starter prompt: show once when the user has zero habits.
  const hasZeroHabits = habits.data !== undefined && habits.data.length === 0;
  useEffect(() => {
    if (!hasZeroHabits || firstVisitChecked) return;
    setFirstVisitChecked(true);
    setStarterOpen(true);
  }, [hasZeroHabits, firstVisitChecked, setStarterOpen]);

  const cellsByKey = useMemo(() => {
    const map = new Map<string, HabitCellStatus>();
    for (const cell of matrix.data?.cells ?? []) {
      map.set(`${cell.habitId}|${cell.date}`, cell.status);
    }
    return map;
  }, [matrix.data]);

  const completedByKey = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const cell of matrix.data?.cells ?? []) {
      map.set(`${cell.habitId}|${cell.date}`, cell.completed);
    }
    return map;
  }, [matrix.data]);

  const days = matrix.data?.days ?? [];
  const deletedIds = useDeletedIds();
  const habitRows: Habit[] = (matrix.data?.habits ?? []).filter((h) => !deletedIds.has(h.id));

  const handleCellClick = (habitId: string, date: string, status: HabitCellStatus, completed: boolean) => {
    if (status === "UPCOMING") return; // future cells are not clickable
    if (completed) {
      clearLog.mutate({ habitId, date });
    } else {
      setLog.mutate({ habitId, date, status: "COMPLETED" });
    }
  };

  const isLoading = habits.isPending || matrix.isPending || stats.isPending;
  const isError = habits.isError || matrix.isError || stats.isError;

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" className="h-8 w-8" aria-label={t("habits.prevMonth")} onClick={() => setMonth(shiftMonth(month, -1))}>
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </Button>
          <h1 className="min-w-40 text-center text-xl font-semibold tracking-tight first-letter:uppercase">{monthLabel(month, dateLocale)}</h1>
          <Button variant="outline" size="icon" className="h-8 w-8" aria-label={t("habits.nextMonth")} onClick={() => setMonth(shiftMonth(month, 1))}>
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setMonth(zonedYmd(new Date().toISOString(), tz).slice(0, 7))} className="hidden sm:inline-flex">
            {t("habits.today")}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setManageOpen(true)}>
            {t("habits.manage")}
          </Button>
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            {t("habits.add")}
          </Button>
        </div>
      </header>

      {isLoading && (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-32" />
          <Skeleton className="h-64" />
          <Skeleton className="h-40" />
        </div>
      )}

      {isError && (
        <StateMessage
          tone="error"
          title={t("habits.loadFailed")}
          hint={(habits.error ?? matrix.error ?? stats.error)?.message}
          action={
            <Button
              variant="outline"
              onClick={() => {
                habits.refetch();
                matrix.refetch();
                stats.refetch();
              }}
            >
              {t("habits.retry")}
            </Button>
          }
        />
      )}

      {!isLoading && !isError && habitRows.length === 0 && (
        <StateMessage
          icon={<Repeat className="h-5 w-5" aria-hidden />}
          title={t("habits.emptyTitle")}
          hint={t("habits.emptyHint")}
          action={<Button onClick={() => setEditing("new")}>{t("habits.add")}</Button>}
        />
      )}

      {stats.data && <HabitSummaryRow stats={stats.data} today={today} />}

      {!isLoading && !isError && habitRows.length > 0 && (
        <>
          {/* Matrix */}
          <section className="overflow-hidden rounded-lg border border-line bg-card" aria-label={t("habits.calendarLabel", { month: monthLabel(month, dateLocale) })}>
            <div className="overflow-x-auto">
              <table className="min-w-full border-collapse text-xs" role="grid">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 min-w-36 bg-card px-3 py-2 text-left font-medium text-muted" scope="col">
                      {t("habits.title")}
                    </th>
                    {days.map((day) => {
                      const wd = weekdayOf(day.date);
                      const dayNum = Number(day.date.slice(8));
                      return (
                        <th key={day.date} scope="col" className="px-0.5 py-1 text-center" aria-label={`${t("habits.weekdayLabel")} ${weekdayName(wd, dateLocale, "long")} ${t("habits.dateLabel")} ${dayNum}`}>
                          <div className="text-[10px] leading-tight text-muted">{weekdayName(wd, dateLocale)}</div>
                          <div className="font-mono leading-tight tabular-nums">{dayNum}</div>
                        </th>
                      );
                    })}
                    {/* Daily-complete column */}
                    <th scope="col" className="px-1 py-1 text-center text-[10px] leading-tight text-muted">
                      {t("habits.day")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {habitRows.map((habit) => {
                    const habitDays = days.map((d) => d.date);
                    const dailyCompleted = habitDays.filter((date) => completedByKey.get(`${habit.id}|${date}`)).length;
                    return (
                      <tr key={habit.id} className="border-t border-line">
                        <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-1.5 text-left">
                          <span className="flex items-center gap-2">
                            <span
                              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px]"
                              style={{ backgroundColor: `${habit.color}33` }}
                              aria-hidden="true"
                            >
                              {habitGlyph(habit.icon)}
                            </span>
                            <span className="truncate font-medium text-fg">{habit.name}</span>
                            <button
                              type="button"
                              className="ml-auto shrink-0 cursor-pointer rounded-md p-[5px] text-muted transition-colors hover:bg-hover hover:text-fg"
                              aria-label={`${t("habits.edit")}: ${habit.name}`}
                              onClick={() => setEditing(habit)}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden />
                            </button>
                          </span>
                        </th>
                        {habitDays.map((date) => {
                          const status = cellsByKey.get(`${habit.id}|${date}`) ?? "NOT_SCHEDULED";
                          const completed = completedByKey.get(`${habit.id}|${date}`) ?? false;
                          const clickable = status !== "UPCOMING" && status !== "NOT_SCHEDULED";
                          return (
                            <td key={date} className="px-0.5 py-1 text-center">
                              <button
                                type="button"
                                disabled={!clickable}
                                onClick={() => handleCellClick(habit.id, date, status, completed)}
                                aria-label={completed ? t("habits.markNotDone", { name: habit.name }) : t("habits.markDone", { name: habit.name })}
                                aria-pressed={completed}
                                className={cn(
                                  "inline-flex h-6 w-6 items-center justify-center rounded-md border text-[11px] transition-colors",
                                  status === "COMPLETED" && "border-transparent bg-btn text-btn-fg",
                                  status === "MISSED" && "border-bad/70 bg-bad/10 text-bad",
                                  status === "DUE_TODAY" && "border-accent-strong border-2 bg-accent/10 text-accent-strong",
                                  status === "UPCOMING" && "border-line bg-elevated/40 text-muted",
                                  status === "NOT_SCHEDULED" && "border-transparent text-muted/30",
                                  clickable && "cursor-pointer hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong",
                                  !clickable && "cursor-default",
                                )}
                              >
                                {status === "COMPLETED" ? <Check className="h-3.5 w-3.5" aria-hidden /> : status === "MISSED" ? "–" : status === "NOT_SCHEDULED" ? "·" : ""}
                              </button>
                            </td>
                          );
                        })}
                        <td className="px-1 py-1 text-center font-mono tabular-nums text-muted">{dailyCompleted}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line">
                    <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-1.5 text-left font-medium text-muted">
                      {t("habits.day")} %
                    </th>
                    {days.map((day) => (
                      <td key={day.date} className="px-0.5 py-1 text-center font-mono tabular-nums text-muted">
                        {day.completionRate === null ? "—" : `${Math.round(day.completionRate * 100)}`}
                      </td>
                    ))}
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-4 text-xs text-muted" aria-label={t("habits.title")}>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-flex h-4 w-4 items-center justify-center rounded border border-transparent bg-btn text-btn-fg"><Check className="h-3 w-3" aria-hidden /></span>
              {t("habits.legendCompleted")}
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-flex h-4 w-4 items-center justify-center rounded border border-bad/70 bg-bad/10 text-[10px] text-bad">–</span>
              {t("habits.legendMissed")}
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-flex h-4 w-4 rounded border-2 border-accent-strong bg-accent/10" />
              {t("habits.legendDue")}
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-flex h-4 w-4 rounded border border-line bg-elevated/40" />
              {t("habits.legendUpcoming")}
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-flex h-4 w-4 items-center justify-center text-muted/30">·</span>
              {t("habits.legendNotScheduled")}
            </span>
          </div>

          {stats.data && (
            <>
              <HabitTrendChart daily={stats.data.daily} />
              <HabitRankedLists stats={stats.data} />
            </>
          )}
        </>
      )}

      <HabitDrawer />
      {starterOpen && <StarterPrompt />}
      {setLog.isError && <StateMessage tone="error" title={t("habits.actionFailed")} hint={setLog.error.message} />}
    </div>
  );
}
