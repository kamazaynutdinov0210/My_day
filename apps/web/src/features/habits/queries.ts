import type { CreateHabitInput, Habit, HabitMatrixResponse, UpdateHabitInput } from "@my-day/types";
import { useToast } from "@my-day/ui";
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export const useHabits = (includeArchived = false, enabled = true) =>
  useQuery({
    queryKey: ["habits", "list", includeArchived],
    queryFn: () => api.habits.list(includeArchived),
    enabled,
  });

/** One month of days. With `keep`, the last month stays on the screen until the next one is there. */
export const useHabitMatrix = (month: string, keep = false) =>
  useQuery({
    queryKey: ["habits", "matrix", month],
    queryFn: () => api.habits.matrix(month),
    placeholderData: keep ? keepPreviousData : undefined,
  });

/** What every habit change can affect: lists, days and analytics. */
export const HABIT_REFRESH = [["habits"], ["analytics"]];

export function useRefreshHabits() {
  const qc = useQueryClient();
  return () => Promise.all(HABIT_REFRESH.map((queryKey) => qc.invalidateQueries({ queryKey })));
}

/** For quick changes in a row: asks the server again after the last one only, so nothing jumps back in between. */
function useRefreshAfterLast(mutationKey: QueryKey) {
  const qc = useQueryClient();
  const refresh = useRefreshHabits();
  return () => (qc.isMutating({ mutationKey }) === 1 ? refresh() : undefined);
}

export const useCreateHabit = () => {
  const refresh = useRefreshHabits();
  return useMutation({ mutationFn: (input: CreateHabitInput) => api.habits.create(input), onSuccess: refresh });
};

export const useUpdateHabit = () => {
  const refresh = useRefreshHabits();
  return useMutation({ mutationFn: ({ id, input }: { id: string; input: UpdateHabitInput }) => api.habits.update(id, input), onSuccess: refresh });
};

const ORDER = ["habit-order"];

/** Shows the new order at once. */
export function useReorderHabits() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const list = ["habits", "list", true];
  return useMutation({
    mutationKey: ORDER,
    scope: { id: "habit-order" },
    mutationFn: (orderedIds: string[]) => api.habits.reorder(orderedIds),
    onMutate: async (orderedIds) => {
      await qc.cancelQueries({ queryKey: list });
      qc.setQueryData<Habit[]>(list, (old) => old && orderedIds.flatMap((id) => old.find((habit) => habit.id === id) ?? []));
    },
    onError: (error) => toast(t("habits.actionFailed"), { tone: "error", description: error.message }),
    onSettled: useRefreshAfterLast(ORDER),
  });
}

const DAY = ["habit-day"];

/** Ticks a day or takes the tick back. Everything that counts days follows at once, the server's answer comes after. */
export function useToggleHabitDay() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const show = (habitId: string, date: string, completed: boolean) =>
    qc.setQueryData<HabitMatrixResponse>(
      ["habits", "matrix", date.slice(0, 7)],
      (old) => old && { ...old, cells: old.cells.map((cell) => (cell.habitId === habitId && cell.date === date ? { ...cell, completed } : cell)) },
    );
  return useMutation({
    mutationKey: DAY,
    // One after the other, so quick clicks reach the server in the order they were made.
    scope: { id: "habit-day" },
    mutationFn: async ({ habitId, date, completed }: { habitId: string; date: string; completed: boolean }) => {
      if (completed) await api.habits.setLog(habitId, date, { status: "COMPLETED" });
      else await api.habits.clearLog(habitId, date);
    },
    onMutate: async ({ habitId, date, completed }) => {
      await qc.cancelQueries({ queryKey: ["habits", "matrix"] });
      show(habitId, date, completed);
    },
    onError: (error, { habitId, date, completed }) => {
      show(habitId, date, !completed);
      toast(t("habits.actionFailed"), { tone: "error", description: error.message });
    },
    onSettled: useRefreshAfterLast(DAY),
  });
}
