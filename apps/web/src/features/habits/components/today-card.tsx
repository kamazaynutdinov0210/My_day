"use client";

import { Button, StateMessage, cn } from "@my-day/ui";
import Link from "next/link";
import { useMemo } from "react";
import { useI18n } from "@/lib/i18n";
import { useDeletedIds } from "@/lib/undoable-delete";
import { useHabits, useSetHabitLog, useClearHabitLog } from "../queries";
import { useHabitMatrix } from "../queries";
import { habitGlyph } from "../habit-glyph";

export function TodaysHabitsCard({ tz }: { tz: string }) {
  const { t } = useI18n();
  const month = useMemo(() => {
    const d = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
    return d.slice(0, 7);
  }, [tz]);
  const today = useMemo(() => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date()), [tz]);

  const habits = useHabits(false);
  const matrix = useHabitMatrix(month);
  const setLog = useSetHabitLog();
  const clearLog = useClearHabitLog();
  const deletedIds = useDeletedIds();

  const todays = useMemo(() => {
    if (!habits.data || !matrix.data) return [];
    const cells = matrix.data.cells.filter((c) => c.date === today);
    const byId = new Map(matrix.data.habits.map((h) => [h.id, h]));
    return cells
      .filter((c) => c.status !== "NOT_SCHEDULED" && !deletedIds.has(c.habitId))
      .map((c) => ({ habit: byId.get(c.habitId), completed: c.completed, date: c.date, habitId: c.habitId }))
      .filter((x): x is { habit: NonNullable<typeof x.habit>; completed: boolean; date: string; habitId: string } => Boolean(x.habit));
  }, [habits.data, matrix.data, today, deletedIds]);

  return (
    <section className="rounded-lg border border-line bg-card p-5" aria-label={t("habits.todayTitle")}>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-medium">{t("habits.todayTitle")}</h2>
        <Link href="/habits" className="text-sm text-accent-strong hover:underline">
          {t("habits.title")} →
        </Link>
      </div>
      {habits.isPending || matrix.isPending ? (
        <div className="space-y-2" aria-busy="true">
          <div className="h-6 animate-pulse rounded bg-elevated" />
          <div className="h-6 animate-pulse rounded bg-elevated" />
        </div>
      ) : habits.isError || matrix.isError ? (
        <StateMessage
          tone="error"
          title={t("habits.loadFailed")}
          action={
            <Button variant="outline" size="sm" onClick={() => { habits.refetch(); matrix.refetch(); }}>
              {t("habits.retry")}
            </Button>
          }
        />
      ) : todays.length === 0 ? (
        <p className="text-sm text-muted">{t("habits.todayEmpty")}</p>
      ) : (
        <ul className="space-y-2">
          {todays.map(({ habit, completed, date, habitId }) => (
            <li key={habitId} className="flex items-center gap-2 text-sm">
              <button
                type="button"
                aria-pressed={completed}
                aria-label={completed ? t("habits.markNotDone", { name: habit.name }) : t("habits.markDone", { name: habit.name })}
                onClick={() =>
                  completed ? clearLog.mutate({ habitId, date }) : setLog.mutate({ habitId, date, status: "COMPLETED" })
                }
                className={cn(
                  "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs",
                  completed ? "border-transparent bg-btn text-btn-fg" : "border-control text-transparent hover:border-accent-strong",
                )}
              >
                ✓
              </button>
              <span
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-xs"
                style={{ backgroundColor: `${habit.color}33` }}
                aria-hidden="true"
              >
                {habitGlyph(habit.icon)}
              </span>
              <span className={cn("truncate", completed && "text-muted line-through")}>{habit.name}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
