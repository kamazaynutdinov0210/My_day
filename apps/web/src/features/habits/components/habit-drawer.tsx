"use client";

import type { CreateHabitInput, Habit, UpdateHabitInput } from "@my-day/types";
import { Button, cn } from "@my-day/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n";
import { weekdayName } from "@/lib/time";
import { useDeletedIds, useUndoableDelete } from "@/lib/undoable-delete";
import { useModalFocus } from "@/lib/use-modal-focus";
import { useHabitsUi } from "@/stores/habits";
import { api } from "@/lib/api";
import { useCreateHabit, useHabits, useReorderHabits, useUpdateHabit } from "../queries";
import { habitGlyph } from "../habit-glyph";

const FIELD =
  "h-10 w-full rounded-md border border-control bg-input px-3 text-sm text-fg placeholder:text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong";

const COLOR_PRESETS = ["#8b5cf6", "#06b6d4", "#22c55e", "#f59e0b", "#ef4444", "#3b82f6", "#ec4899", "#14b8a6"];
const ICON_PRESETS = ["star", "✓", "♥", "☀", "◆", "●", "▲", "✿"];
export function HabitDrawer() {
  const { t, dateLocale } = useI18n();
  const { editing, setEditing, manageOpen, setManageOpen, month } = useHabitsUi();
  const habits = useHabits(true);
  const create = useCreateHabit();
  const update = useUpdateHabit();
  const deletedIds = useDeletedIds();
  const undoableDelete = useUndoableDelete();
  const reorder = useReorderHabits();

  const [name, setName] = useState("");
  const [icon, setIcon] = useState("star");
  const [color, setColor] = useState(COLOR_PRESETS[0]!);
  const [schedule, setSchedule] = useState<number[]>([]);
  const [reminderTime, setReminderTime] = useState("");
  const [startDate, setStartDate] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (editing && editing !== "new") {
      setName(editing.name);
      setIcon(editing.icon);
      setColor(editing.color);
      setSchedule(editing.scheduleDays ?? []);
      setReminderTime(editing.reminderTime ?? "");
      setStartDate(editing.startDate.slice(0, 10));
    } else if (editing === "new") {
      setName("");
      setIcon("star");
      setColor(COLOR_PRESETS[0]!);
      setSchedule([]);
      setReminderTime("");
      setStartDate(new Date().toISOString().slice(0, 10));
    }
  }, [editing]);

  const close = () => {
    setEditing(null);
    setManageOpen(false);
    setConfirmDeleteId(null);
  };

  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, Boolean(editing || manageOpen), close);

  if (!editing && !manageOpen) return null;

  const toggleDay = (d: number) =>
    setSchedule((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));

  const sorted = (habits.data ?? []).filter((h) => !deletedIds.has(h.id)).sort((a, b) => a.position - b.position);

  const move = (id: string, delta: number) => {
    const idx = sorted.findIndex((h) => h.id === id);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= sorted.length) return;
    const next = [...sorted];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item!);
    reorder.mutate(next.map((h) => h.id));
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const input: CreateHabitInput = {
      name: name.trim(),
      icon: icon || "star",
      color,
      scheduleDays: schedule,
      reminderTime: reminderTime || null,
      startDate: startDate ? `${startDate}T00:00:00.000Z` : undefined,
    };
    if (editing === "new") {
      create.mutate(input, { onSuccess: close });
    } else if (editing) {
      const upd: UpdateHabitInput = {
        name: input.name,
        icon: input.icon,
        color: input.color,
        scheduleDays: input.scheduleDays,
        reminderTime: input.reminderTime,
      };
      update.mutate({ id: editing.id, input: upd }, { onSuccess: close });
    }
  };

  const isNew = editing === "new";

  // Portal: the page wrapper keeps a transform after its fade-in, which would
  // size this fixed overlay to the wrapper instead of the viewport.
  return createPortal(
    <div ref={dialogRef} className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={isNew ? t("habits.drawerNew") : t("habits.drawerEdit")}>
      <button type="button" tabIndex={-1} className="absolute inset-0 bg-black/60" aria-label={t("habits.cancel")} onClick={close} />
      <aside className="relative flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-line bg-card shadow-dialog">
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-lg font-semibold">{isNew ? t("habits.drawerNew") : t("habits.drawerEdit")}</h2>
          <Button variant="ghost" size="sm" onClick={close} aria-label={t("habits.cancel")}>
            ✕
          </Button>
        </header>

        <form onSubmit={onSubmit} className="flex flex-col gap-4 px-5 py-4">
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">{t("habits.fieldName")}</span>
            <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={FIELD} aria-label={t("habits.fieldName")} />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">{t("habits.fieldIcon")}</span>
              <div className="flex flex-wrap gap-1">
                {ICON_PRESETS.map((ic) => (
                  <button
                    key={ic}
                    type="button"
                    onClick={() => setIcon(ic)}
                    aria-pressed={icon === ic}
                    aria-label={ic}
                    className={cn("h-9 w-9 rounded-md border text-sm", icon === ic ? "border-accent-strong bg-accent/10" : "border-control")}
                  >
                    {habitGlyph(ic)}
                  </button>
                ))}
              </div>
              <input value={icon} onChange={(e) => setIcon(e.target.value)} className={FIELD} aria-label={t("habits.fieldIcon")} maxLength={4} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">{t("habits.fieldColor")}</span>
              <div className="flex flex-wrap gap-1">
                {COLOR_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    aria-pressed={color === c}
                    aria-label={c}
                    className={cn("h-9 w-9 rounded-md border", color === c ? "border-card ring-2 ring-fg" : "border-control")}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className={cn(FIELD, "h-10 p-1")} aria-label={t("habits.fieldColor")} />
            </label>
          </div>

          <fieldset className="flex flex-col gap-1.5 text-sm">
            <legend className="font-medium">{t("habits.fieldSchedule")}</legend>
            <div className="flex gap-1">
              {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDay(d)}
                  aria-pressed={schedule.includes(d)}
                  aria-label={`${t("habits.fieldSchedule")} ${weekdayName(d, dateLocale, "long")}`}
                  className={cn(
                    "h-9 flex-1 rounded-md border text-sm",
                    schedule.includes(d) ? "border-accent-strong bg-btn text-btn-fg" : "border-control text-muted",
                  )}
                >
                  {weekdayName(d, dateLocale)}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted">{t("habits.daysPlanned", { count: schedule.length })}</p>
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">{t("habits.fieldReminder")}</span>
              <input type="time" value={reminderTime} onChange={(e) => setReminderTime(e.target.value)} className={FIELD} aria-label={t("habits.fieldReminder")} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">{t("habits.fieldStart")}</span>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={FIELD} aria-label={t("habits.fieldStart")} />
            </label>
          </div>

          {(create.isError || update.isError) && (
            <p role="alert" className="text-sm text-bad">
              {(create.error ?? update.error)?.message}
            </p>
          )}

          <div className="flex gap-2">
            <Button type="submit" disabled={create.isPending || update.isPending}>
              {isNew ? t("habits.create") : t("habits.save")}
            </Button>
            <Button type="button" variant="outline" onClick={close}>
              {t("habits.cancel")}
            </Button>
          </div>

          {editing && editing !== "new" && (
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    update.mutate({ id: editing.id, input: { archivedAt: editing.archivedAt ? null : new Date().toISOString() } })
                  }
                >
                  {t("habits.archive")}
                </Button>
                {confirmDeleteId === editing.id ? (
                  <Button type="button" variant="outline" size="sm" className="text-bad" onClick={() => {
                    undoableDelete({
                      id: editing.id,
                      message: t("habits.deleted"),
                      failed: t("habits.deleteFailed"),
                      remove: () => api.habits.remove(editing.id),
                      refresh: [["habits"], ["analytics"]],
                    });
                    close();
                  }}>
                    {t("habits.confirmDelete")}
                  </Button>
                ) : (
                  <Button type="button" variant="outline" size="sm" className="text-bad" onClick={() => setConfirmDeleteId(editing.id)}>
                    {t("habits.delete")}
                  </Button>
                )}
              </div>
            </div>
          )}
        </form>

        {/* Manage / reorder list */}
        <section className="border-t border-line px-5 py-4" aria-label={t("habits.manage")}>
          <h3 className="mb-2 text-sm font-semibold">{t("habits.manage")}</h3>
          <ul className="space-y-1">
            {sorted.map((h: Habit) => (
              <li key={h.id} className="flex items-center gap-2 rounded-md border border-line px-2 py-1.5 text-sm">
                <span
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-xs"
                  style={{ backgroundColor: `${h.color}33` }}
                  aria-hidden="true"
                >
                  {habitGlyph(h.icon)}
                </span>
                <span className={cn("min-w-0 flex-1 truncate", h.archivedAt && "text-muted line-through")}>{h.name}</span>
                <button type="button" className="text-xs text-muted hover:text-fg" aria-label={`${t("habits.moveUp")}: ${h.name}`} onClick={() => move(h.id, -1)}>
                  ↑
                </button>
                <button type="button" className="text-xs text-muted hover:text-fg" aria-label={`${t("habits.moveDown")}: ${h.name}`} onClick={() => move(h.id, 1)}>
                  ↓
                </button>
                <button type="button" className="text-xs text-muted hover:text-fg" aria-label={`${t("habits.edit")}: ${h.name}`} onClick={() => setEditing(h)}>
                  ✎
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">{month}</p>
        </section>
      </aside>
    </div>,
    document.body,
  );
}
