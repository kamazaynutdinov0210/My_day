import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useHabitMatrix } from "@/features/habits/queries";
import { tallyOf, type Tally } from "@/features/habits/month";
import { api } from "@/lib/api";
import { useDeletedIds } from "@/lib/undoable-delete";
import type { Days } from "./range";

/** The last numbers stay on the screen until the new ones are there. Asks again every minute, so a running focus session grows. */
export const useOverview = (bounds: { from: string; to: string }) =>
  useQuery({
    queryKey: ["analytics", "overview", bounds],
    queryFn: () => api.analytics.overview(bounds),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

/** Habits planned and done on these days, counted from the same table as the Habits page. `null` until it is there. */
export function useHabitTally({ first, last }: Days): Tally | null {
  const deleted = useDeletedIds();
  // A week can lie in two months.
  const from = useHabitMatrix(first.slice(0, 7)).data;
  const to = useHabitMatrix(last.slice(0, 7)).data;
  if (!from || !to) return null;
  const cells = from.month === to.month ? to.cells : [...from.cells, ...to.cells];
  return tallyOf(cells.filter((cell) => cell.date >= first && cell.date <= last && !deleted.has(cell.habitId)));
}
