import type { CreateHabitInput, Habit, HabitLogStatus, UpdateHabitInput } from "@my-day/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const useHabits = (includeArchived = false) =>
  useQuery({
    queryKey: ["habits", "list", includeArchived],
    queryFn: () => api.habits.list(includeArchived),
  });

export const useHabitMatrix = (month: string) =>
  useQuery({
    queryKey: ["habits", "matrix", month],
    queryFn: () => api.habits.matrix(month),
  });

export const useHabitStats = (month: string) =>
  useQuery({
    queryKey: ["habits", "stats", month],
    queryFn: () => api.habits.stats(month),
  });

/** Every habit mutation refreshes habit lists, matrix, dashboard and analytics. */
function useRefreshHabits() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["habits"] }),
      qc.invalidateQueries({ queryKey: ["analytics"] }),
    ]);
}

export const useCreateHabit = () => {
  const refresh = useRefreshHabits();
  return useMutation({
    mutationFn: (input: CreateHabitInput) => api.habits.create(input),
    onSuccess: refresh,
  });
};

export const useUpdateHabit = () => {
  const refresh = useRefreshHabits();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateHabitInput }) => api.habits.update(id, input),
    onSuccess: refresh,
  });
};

export const useDeleteHabit = () => {
  const refresh = useRefreshHabits();
  return useMutation({
    mutationFn: (id: string) => api.habits.remove(id),
    onSuccess: refresh,
  });
};

export const useReorderHabits = () => {
  const refresh = useRefreshHabits();
  return useMutation({
    mutationFn: (orderedIds: string[]) => api.habits.reorder(orderedIds),
    onSuccess: refresh,
  });
};

export const useSetHabitLog = () => {
  const refresh = useRefreshHabits();
  return useMutation({
    mutationFn: ({ habitId, date, status }: { habitId: string; date: string; status: HabitLogStatus }) =>
      api.habits.setLog(habitId, date, { status }),
    onSuccess: refresh,
  });
};

export const useClearHabitLog = () => {
  const refresh = useRefreshHabits();
  return useMutation({
    mutationFn: ({ habitId, date }: { habitId: string; date: string }) =>
      api.habits.clearLog(habitId, date),
    onSuccess: refresh,
  });
};

/** Toggle: complete today if not done, clear if already completed. */
export function toggleFn(
  setLog: (v: { habitId: string; date: string; status: HabitLogStatus }) => void,
  clearLog: (v: { habitId: string; date: string }) => void,
  habitId: string,
  date: string,
  completed: boolean,
) {
  if (completed) {
    clearLog({ habitId, date });
  } else {
    setLog({ habitId, date, status: "COMPLETED" });
  }
}

export type { Habit };
