"use client";

import type { Habit } from "@my-day/types";
import { Button, Input, cn, fieldClass, useToast } from "@my-day/ui";
import { Palette } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { EditDialog } from "@/components/edit-dialog";
import { Field } from "@/components/field";
import { ConfirmDelete, FormActions } from "@/components/form-actions";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { weekdayName } from "@/lib/time";
import { useUndoableDelete } from "@/lib/undoable-delete";
import { HabitIcon, HabitSymbol, ICON_CHOICES } from "../habit-icon";
import { HABIT_REFRESH, useCreateHabit, useHabits, useUpdateHabit } from "../queries";

/** Soft tones that read as bands on a dark and on a light panel. Older habits keep the colour they have. */
export const HABIT_COLORS = ["#ffcb33", "#f4a460", "#f28e84", "#e79bb8", "#c9a7e0", "#9da0e6", "#8fb6d9", "#c8a27c"];
/** Monday first; 0 is Sunday. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

export interface HabitTarget {
  /** `null` writes a new one. */
  habit: Habit | null;
  /** A name that was already typed somewhere else. */
  name?: string;
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-[13px] text-fg-2 md:text-[12.5px]">{label}</legend>
      {children}
    </fieldset>
  );
}

function HabitForm({
  habit,
  name = "",
  today,
  onDone,
  onCancel,
  onDirtyChange,
}: HabitTarget & {
  today: string;
  onDone: () => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { t, dateLocale } = useI18n();
  const { toast } = useToast();
  const undoableDelete = useUndoableDelete();
  const create = useCreateHabit();
  const update = useUpdateHabit();
  const others = useHabits().data;

  // A new habit gets a colour that no other one has yet.
  const [initial] = useState(() => ({
    name: habit?.name ?? "",
    icon: habit?.icon ?? "star",
    color: habit?.color ?? HABIT_COLORS.find((color) => !others?.some((h) => h.color === color)) ?? HABIT_COLORS[0]!,
    // Stored as an empty list when it is every day.
    days: habit?.scheduleDays.length ? [...habit.scheduleDays].sort() : [0, 1, 2, 3, 4, 5, 6],
    reminderTime: habit?.reminderTime ?? "",
    startDate: habit?.startDate.slice(0, 10) ?? today,
  }));
  const [form, setForm] = useState({ ...initial, name: habit?.name ?? name });
  const set = (patch: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...patch }));
  const changed = (key: keyof typeof form) => String(form[key]) !== String(initial[key]);
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some(changed);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const failed = (error: Error) => toast(t("habits.saveFailed"), { tone: "error", description: error.message });
  const complete = Boolean(form.name.trim()) && form.days.length > 0;
  const busy = create.isPending || update.isPending;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!complete || busy) return;
    const values = {
      name: form.name.trim(),
      icon: form.icon.trim() || "star",
      color: form.color,
      scheduleDays: form.days.length === 7 ? [] : form.days,
      reminderTime: form.reminderTime || null,
    };
    if (!habit) {
      create.mutate(
        { ...values, startDate: `${form.startDate || today}T00:00:00.000Z` },
        {
          onSuccess: () => {
            toast(t("habits.created"));
            onDone();
          },
          onError: failed,
        },
      );
      return;
    }
    if (!dirty) return onDone();
    // Only what changed.
    const input = {
      ...(changed("name") && { name: values.name }),
      ...(changed("icon") && { icon: values.icon }),
      ...(changed("color") && { color: values.color }),
      ...(changed("days") && { scheduleDays: values.scheduleDays }),
      ...(changed("reminderTime") && { reminderTime: values.reminderTime }),
    };
    update.mutate(
      { id: habit.id, input },
      {
        onSuccess: () => {
          toast(t("habits.saved"));
          onDone();
        },
        onError: failed,
      },
    );
  };

  const archive = (h: Habit) =>
    update.mutate(
      { id: h.id, input: { archivedAt: h.archivedAt ? null : new Date().toISOString() } },
      {
        onSuccess: () => {
          toast(t(h.archivedAt ? "habits.broughtBack" : "habits.archived"));
          onDone();
        },
        onError: failed,
      },
    );

  const ownIcon = !ICON_CHOICES.includes(form.icon);
  const ownColor = !HABIT_COLORS.includes(form.color);
  const swatch = "grid h-11 cursor-pointer place-items-center rounded-full md:h-9";
  const dot = (on: boolean) => cn("block h-7 w-7 rounded-full transition-shadow duration-200 md:h-6 md:w-6", on && "shadow-[0_0_0_2px_rgb(var(--card)),0_0_0_4px_rgb(var(--accent-strong))]");
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4 md:gap-3.5">
      <div className="flex items-end gap-2.5">
        <HabitIcon habit={form} className="h-12 w-12 rounded-2xl text-lg md:h-[38px] md:w-[38px] md:rounded-[13px] md:text-base" />
        <Field label={t("habits.fieldName")} className="flex-1">
          <Input required maxLength={80} autoComplete="off" value={form.name} placeholder={t("habits.namePlaceholder")} onChange={(e) => set({ name: e.target.value })} />
        </Field>
      </div>

      <Group label={t("habits.fieldIcon")}>
        <div data-pick="solid" className="grid grid-cols-8 md:grid-cols-[repeat(16,minmax(0,1fr))]">
          {ICON_CHOICES.map((icon, i) => (
            <button
              key={icon}
              type="button"
              aria-pressed={form.icon === icon}
              aria-label={`${t("habits.fieldIcon")} ${i + 1}`}
              onClick={() => set({ icon })}
              className="grid h-11 cursor-pointer place-items-center rounded-2xl text-fg-2 transition-colors duration-200 hover:text-fg aria-pressed:text-btn-fg md:h-[30px]"
            >
              <HabitSymbol icon={icon} />
            </button>
          ))}
        </div>
      </Group>

      <Group label={t("habits.fieldColor")}>
        <div className="grid grid-cols-9 md:flex md:gap-1.5">
          {HABIT_COLORS.map((color, i) => (
            <button key={color} type="button" aria-pressed={form.color === color} aria-label={`${t("habits.fieldColor")} ${i + 1}`} onClick={() => set({ color })} className={cn(swatch, "md:w-9")}>
              <span className={dot(form.color === color)} style={{ backgroundColor: color }} />
            </button>
          ))}
          <label className={cn(swatch, "relative has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-strong md:w-9")} title={t("habits.ownColor")}>
            <span className={cn(dot(ownColor), "grid place-items-center", !ownColor && "border border-dashed border-control text-fg-2")} style={ownColor ? { backgroundColor: form.color } : undefined}>
              {!ownColor && <Palette className="h-3.5 w-3.5" aria-hidden />}
            </span>
            <input type="color" aria-label={t("habits.ownColor")} value={form.color} onChange={(e) => set({ color: e.target.value })} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
          </label>
        </div>
      </Group>

      <Group label={t("habits.fieldSchedule")}>
        <div className="flex gap-1 md:gap-1.5">
          {WEEK.map((day) => {
            const on = form.days.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                aria-label={`${weekdayName(day, dateLocale, "short")}, ${weekdayName(day, dateLocale, "long")}`}
                onClick={() => set({ days: on ? form.days.filter((d) => d !== day) : [...form.days, day].sort() })}
                className={cn(
                  "h-11 min-w-0 flex-1 cursor-pointer rounded-full text-[13px] font-medium transition-colors duration-200 md:h-[34px]",
                  on ? "bg-accent/15 text-accent-strong" : "bg-elevated text-fg-2 hover:bg-hover hover:text-fg",
                )}
              >
                {weekdayName(day, dateLocale, "short")}
              </button>
            );
          })}
        </div>
        <p className={cn("mt-1.5 text-[13px] md:text-xs", form.days.length ? "text-muted" : "text-bad")}>
          {form.days.length === 7 ? t("habits.everyDay") : form.days.length ? t("habits.daysPlanned", { count: form.days.length }) : t("habits.pickDay")}
        </p>
      </Group>

      <div className="grid md:grid-cols-3 md:gap-x-2.5">
        <Field line label={t("habits.ownIcon")}>
          <Input maxLength={4} autoComplete="off" placeholder="☺" value={ownIcon ? form.icon : ""} onChange={(e) => set({ icon: e.target.value })} />
        </Field>
        <Field line label={t("habits.fieldReminder")}>
          <input type="time" className={fieldClass} value={form.reminderTime} onChange={(e) => set({ reminderTime: e.target.value })} />
        </Field>
        {/* The server keeps the first day of a habit as it was set. */}
        <Field line label={t("habits.fieldStart")}>
          <input type="date" className={fieldClass} disabled={habit !== null} value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} />
        </Field>
      </div>

      <FormActions submit={t(habit ? "common.save" : "habits.create")} busy={busy} disabled={!complete} onCancel={onCancel} />
      {habit && (
        <div className="flex flex-wrap items-center justify-center gap-1">
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => archive(habit)}>
            {t(habit.archivedAt ? "habits.bringBack" : "habits.archive")}
          </Button>
          <ConfirmDelete
            ask={t("habits.confirmDelete")}
            busy={busy}
            onDelete={() => {
              undoableDelete({
                id: habit.id,
                message: t("habits.deleted"),
                failed: t("habits.deleteFailed"),
                remove: () => api.habits.remove(habit.id),
                refresh: HABIT_REFRESH,
              });
              onDone();
            }}
          />
        </div>
      )}
    </form>
  );
}

export function HabitDialog({ target, today, onClose }: { target: HabitTarget | null; today: string; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <EditDialog target={target} onClose={onClose} title={({ habit }) => t(habit ? "habits.drawerEdit" : "habits.drawerNew")}>
      {(item, form) => <HabitForm {...item} today={today} onDone={form.close} onCancel={form.cancel} onDirtyChange={form.onDirtyChange} />}
    </EditDialog>
  );
}
