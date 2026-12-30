"use client";

import type { Habit } from "@my-day/types";
import { Badge, Button, Dialog, StateMessage, cn } from "@my-day/ui";
import { ArrowDown, ArrowUp, Pencil } from "lucide-react";
import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { RowsSkeleton } from "@/components/rows-skeleton";
import { useI18n } from "@/lib/i18n";
import { useDeletedIds } from "@/lib/undoable-delete";
import { HabitIcon } from "../habit-icon";
import { useHabits, useReorderHabits } from "../queries";

/** All habits in their order, those in the archive too. */
export function ManageDialog({ open, onClose, onEdit }: { open: boolean; onClose: () => void; onEdit: (habit: Habit) => void }) {
  const { t } = useI18n();
  const habits = useHabits(true, open);
  const deleted = useDeletedIds();
  const reorder = useReorderHabits();
  const all = habits.data ?? [];
  const shown = all.filter((habit) => !deleted.has(habit.id));

  // A row that moves takes the focus off its button. It gets it back, so the same key can be pressed again.
  const pressed = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    pressed.current?.focus();
    pressed.current = null;
  }, [habits.data]);
  const [moved, setMoved] = useState("");

  const move = (from: number, by: 1 | -1) => (e: MouseEvent<HTMLButtonElement>) => {
    const [habit, other] = [shown[from]!, shown[from + by]];
    if (!other) return;
    pressed.current = e.currentTarget;
    setMoved(`${habit.name}: ${from + by + 1} / ${shown.length}`);
    // The server gets the whole list, also a habit whose delete can still be undone.
    reorder.mutate(all.map(({ id }) => (id === habit.id ? other.id : id === other.id ? habit.id : id)));
  };

  return (
    <Dialog open={open} onClose={onClose} title={t("habits.manage")} closeLabel={t("common.close")}>
      {habits.isLoading && <RowsSkeleton />}
      {habits.isError && (
        <StateMessage
          tone="error"
          title={t("habits.loadFailed")}
          hint={habits.error.message}
          action={
            <Button variant="outline" size="sm" onClick={() => habits.refetch()}>
              {t("common.retry")}
            </Button>
          }
        />
      )}
      {habits.data && shown.length === 0 && <StateMessage title={t("habits.emptyTitle")} hint={t("habits.emptyHint")} />}
      <ul data-flow data-glide="10">
        {shown.map((habit, i) => (
          <li key={habit.id} data-row className="flex min-h-14 items-center gap-3 text-[15px] md:min-h-[46px] md:text-sm">
            <HabitIcon habit={habit} className={cn(habit.archivedAt && "opacity-60")} />
            <span className={cn("min-w-0 flex-1 truncate", habit.archivedAt && "text-muted")}>{habit.name}</span>
            {habit.archivedAt && <Badge tone="outline">{t("habits.inArchive")}</Badge>}
            <span className="-mr-2 flex shrink-0">
              <Button variant="ghost" size="icon" className="max-md:w-10 aria-disabled:opacity-40" aria-label={`${t("habits.moveUp")}: ${habit.name}`} aria-disabled={i === 0} onClick={move(i, -1)}>
                <ArrowUp className="h-4 w-4" aria-hidden />
              </Button>
              <Button variant="ghost" size="icon" className="max-md:w-10 aria-disabled:opacity-40" aria-label={`${t("habits.moveDown")}: ${habit.name}`} aria-disabled={i === shown.length - 1} onClick={move(i, 1)}>
                <ArrowDown className="h-4 w-4" aria-hidden />
              </Button>
              <Button variant="ghost" size="icon" className="max-md:w-10" aria-label={`${t("habits.edit")}: ${habit.name}`} onClick={() => onEdit(habit)}>
                <Pencil className="h-4 w-4" aria-hidden />
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="sr-only">
        {moved}
      </p>
    </Dialog>
  );
}
