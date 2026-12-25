"use client";

import type { HabitStatsResponse } from "@my-day/types";
import { useI18n } from "@/lib/i18n";
import { useDeletedIds } from "@/lib/undoable-delete";
import { habitGlyph } from "../habit-glyph";

type RankedEntry = HabitStatsResponse["topHabits"][number];

function RankedList({ title, entries }: { title: string; entries: RankedEntry[] }) {
  const { t } = useI18n();
  return (
    <section className="rounded-lg border border-line bg-card p-4" aria-label={title}>
      <h2 className="mb-3 text-base font-medium">{title}</h2>
      {entries.length === 0 ? (
        <p className="text-sm text-muted">—</p>
      ) : (
        <ul className="space-y-3">
          {entries.map(({ habit, stats }) => {
            const pct = stats.completionRate === null ? 0 : Math.round(stats.completionRate * 100);
            return (
              <li key={habit.id}>
                <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px]"
                      style={{ backgroundColor: `${habit.color}33` }}
                      aria-hidden="true"
                    >
                      {habitGlyph(habit.icon)}
                    </span>
                    <span className="truncate font-medium">{habit.name}</span>
                  </span>
                  <span className="shrink-0 font-mono tabular-nums text-muted">{pct}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-line/40" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={habit.name}>
                  <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1 text-xs text-muted">
                  {t("habits.completedCount", { completed: stats.completed, scheduled: stats.scheduled })} ·{" "}
                  {t("habits.currentStreak")}: {stats.currentStreak} {t("habits.daysShort")} · {t("habits.longestStreak")}:{" "}
                  {stats.longestStreak} {t("habits.daysShort")}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function HabitRankedLists({ stats }: { stats: HabitStatsResponse }) {
  const { t } = useI18n();
  const deletedIds = useDeletedIds();
  const visible = (entries: RankedEntry[]) => entries.filter((e) => !deletedIds.has(e.habit.id));
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <RankedList title={t("habits.topTitle")} entries={visible(stats.topHabits)} />
      <RankedList title={t("habits.attentionTitle")} entries={visible(stats.needsAttention)} />
    </div>
  );
}
