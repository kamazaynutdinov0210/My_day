"use client";

import { Button, Dialog, useToast } from "@my-day/ui";
import { useMutation } from "@tanstack/react-query";
import { useRef } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { HabitIcon } from "../habit-icon";
import { useRefreshHabits } from "../queries";
import { HABIT_COLORS } from "./habit-form";

const STARTERS: { name: MessageKey; icon: string; reminderTime: string | null }[] = [
  { name: "habits.starter.wakeUp", icon: "☀", reminderTime: "06:00" },
  { name: "habits.starter.meditation", icon: "✿", reminderTime: "07:00" },
  { name: "habits.starter.gym", icon: "dumbbell", reminderTime: "08:00" },
  { name: "habits.starter.coldShower", icon: "water", reminderTime: null },
  { name: "habits.starter.deepWork", icon: "brain", reminderTime: "09:00" },
  { name: "habits.starter.read", icon: "book", reminderTime: "21:00" },
  { name: "habits.starter.learn", icon: "learn", reminderTime: "20:00" },
  { name: "habits.starter.sleep", icon: "moon", reminderTime: "22:30" },
];

/** Offers eight habits to someone who has none yet. */
export function StarterPrompt({ open, today, onClose }: { open: boolean; today: string; onClose: () => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const refresh = useRefreshHabits();
  // After an error "Add all" goes on with the first one that is missing.
  const added = useRef(0);
  const add = useMutation({
    mutationFn: async () => {
      for (; added.current < STARTERS.length; added.current++) {
        const { name, icon, reminderTime } = STARTERS[added.current]!;
        await api.habits.create({ name: t(name), icon, color: HABIT_COLORS[added.current], scheduleDays: [], reminderTime, startDate: `${today}T00:00:00.000Z` });
      }
    },
    onSuccess: () => {
      toast(t("habits.starterAdded"));
      onClose();
    },
    onError: (error) => toast(t("habits.starterFailed"), { tone: "error", description: error.message }),
    onSettled: refresh,
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("habits.starterTitle")}
      description={t("habits.starterHint")}
      closeLabel={t("common.close")}
      footer={
        <>
          <Button variant="outline" className="max-md:h-[52px]" disabled={add.isPending} onClick={onClose}>
            {t("habits.starterSkip")}
          </Button>
          <Button className="flex-1 max-md:h-[52px]" disabled={add.isPending} onClick={() => add.mutate()}>
            {t("habits.starterAccept")}
          </Button>
        </>
      }
    >
      <ul className="grid gap-x-4 gap-y-2.5 text-[15px] md:grid-cols-2 md:text-sm">
        {STARTERS.map(({ name, icon }, i) => (
          <li key={name} className="flex items-center gap-3">
            <HabitIcon habit={{ icon, color: HABIT_COLORS[i]! }} />
            <span className="min-w-0 truncate">{t(name)}</span>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
