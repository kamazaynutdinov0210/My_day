import { create } from "zustand";
import type { Habit } from "@my-day/types";

interface HabitsUiState {
  /** Currently viewed month (yyyy-mm), defaults to current month. */
  month: string;
  setMonth: (month: string) => void;
  /** Habit being edited in the drawer, "new" for create, null when closed. */
  editing: Habit | "new" | null;
  setEditing: (editing: Habit | "new" | null) => void;
  /** Whether the starter-habits prompt is visible. */
  starterOpen: boolean;
  setStarterOpen: (open: boolean) => void;
  /** Whether the management drawer (list of habits) is open. */
  manageOpen: boolean;
  setManageOpen: (open: boolean) => void;
}

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export const useHabitsUi = create<HabitsUiState>((set) => ({
  month: currentMonth(),
  setMonth: (month) => set({ month }),
  editing: null,
  setEditing: (editing) => set({ editing }),
  starterOpen: false,
  setStarterOpen: (starterOpen) => set({ starterOpen }),
  manageOpen: false,
  setManageOpen: (manageOpen) => set({ manageOpen }),
}));
