"use client";

import { Button } from "@my-day/ui";
import { useRef } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n";
import { useModalFocus } from "@/lib/use-modal-focus";
import { useHabitsUi } from "@/stores/habits";
import { useCreateHabit } from "../queries";
import { habitGlyph } from "../habit-glyph";

const STARTERS = [
  { name: "Wake up 06:00", icon: "☀", color: "#f59e0b", reminderTime: "06:00" },
  { name: "Meditation", icon: "✿", color: "#06b6d4", reminderTime: "07:00" },
  { name: "Gym", icon: "●", color: "#ef4444", reminderTime: "08:00" },
  { name: "Cold shower", icon: "◆", color: "#3b82f6", reminderTime: null },
  { name: "Deep work", icon: "▲", color: "#8b5cf6", reminderTime: "09:00" },
  { name: "Read 10 pages", icon: "✓", color: "#22c55e", reminderTime: "21:00" },
  { name: "Learn a skill", icon: "star", color: "#ec4899", reminderTime: "20:00" },
  { name: "Sleep before 23:00", icon: "♥", color: "#14b8a6", reminderTime: "22:30" },
] as const;

export function StarterPrompt() {
  const { t } = useI18n();
  const setStarterOpen = useHabitsUi((s) => s.setStarterOpen);
  const create = useCreateHabit();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, true, () => setStarterOpen(false));

  const accept = async () => {
    for (const s of STARTERS) {
      await create.mutateAsync({
        name: s.name,
        icon: s.icon,
        color: s.color,
        scheduleDays: [0, 1, 2, 3, 4, 5, 6],
        reminderTime: s.reminderTime,
      });
    }
    setStarterOpen(false);
  };

  // Portal: see HabitDrawer. The page wrapper's transform would shrink this overlay.
  return createPortal(
    <div ref={dialogRef} className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={t("habits.starterTitle")}>
      <button type="button" tabIndex={-1} className="absolute inset-0 bg-black/60" aria-label={t("habits.cancel")} onClick={() => setStarterOpen(false)} />
      <div className="relative w-full max-w-md rounded-lg border border-line bg-card p-6 shadow-dialog">
        <h2 className="mb-2 text-lg font-semibold">{t("habits.starterTitle")}</h2>
        <p className="mb-4 text-sm text-muted">{t("habits.starterHint")}</p>
        <ul className="mb-5 grid grid-cols-2 gap-2 text-sm">
          {STARTERS.map((s) => (
            <li key={s.name} className="flex items-center gap-2">
              <span
                className="inline-flex h-6 w-6 items-center justify-center rounded text-xs"
                style={{ backgroundColor: `${s.color}33` }}
                aria-hidden="true"
              >
                {habitGlyph(s.icon)}
              </span>
              <span className="truncate">{s.name}</span>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Button onClick={accept} disabled={create.isPending}>
            {t("habits.starterAccept")}
          </Button>
          <Button variant="outline" onClick={() => setStarterOpen(false)}>
            {t("habits.starterSkip")}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
