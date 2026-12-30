"use client";

import { habitTodayYmd } from "@my-day/types";
import { Button, Card, CardHeader, CardTitle, Skeleton, StateMessage, cardLinkClass, cn } from "@my-day/ui";
import Link from "next/link";
import { useMemo } from "react";
import { Roll } from "@/components/roll";
import { useI18n } from "@/lib/i18n";
import { useDeletedIds } from "@/lib/undoable-delete";
import { habitsOn } from "../month";
import { useHabitMatrix } from "../queries";
import { HabitRow } from "./habit-row";

/** Habits planned for today, in the person's own order. */
export function useTodayHabits(tz: string) {
  const today = habitTodayYmd(tz);
  const matrix = useHabitMatrix(today.slice(0, 7));
  const deleted = useDeletedIds();
  const rows = useMemo(() => (matrix.data ? habitsOn(matrix.data, today, deleted) : []), [matrix.data, today, deleted]);
  return { today, matrix, rows, done: rows.filter((row) => row.cell.completed).length };
}

export function TodaysHabitsCard({ tz, className }: { tz: string; className?: string }) {
  const { t } = useI18n();
  const { today, matrix, rows, done } = useTodayHabits(tz);

  return (
    <Card className={cn("pb-2 md:pb-3", className)}>
      <CardHeader>
        <CardTitle>{t("habits.todayTitle")}</CardTitle>
        <Link href="/habits" aria-label={`${t("nav.habits")}: ${done} ${t("dashboard.of")} ${rows.length}`} className={cardLinkClass}>
          <Roll>{done}</Roll> {t("dashboard.of")} <Roll>{rows.length}</Roll>
        </Link>
      </CardHeader>
      {matrix.isPending && (
        <div className="mt-3 space-y-3.5" aria-busy="true">
          <Skeleton className="h-7" />
          <Skeleton className="h-7" />
          <Skeleton className="h-7 w-2/3" />
        </div>
      )}
      {matrix.isError && (
        <StateMessage
          tone="error"
          title={t("habits.loadFailed")}
          hint={matrix.error.message}
          action={
            <Button variant="outline" size="sm" onClick={() => matrix.refetch()}>
              {t("common.retry")}
            </Button>
          }
        />
      )}
      {matrix.data && rows.length === 0 && <StateMessage title={t("habits.todayEmpty")} />}
      {rows.length > 0 && (
        <ul data-flow data-glide className="mt-1">
          {rows.map((item) => (
            <HabitRow key={item.habit.id} item={item} today={today} />
          ))}
        </ul>
      )}
    </Card>
  );
}
