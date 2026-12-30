import type { TaskFilterParams } from "@my-day/types";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { tabStatuses, type TaskTab } from "@/features/tasks/labels";
import { api } from "@/lib/api";
import { kindOf, type PlanKind } from "./kinds";

/** As many as the server gives at once. */
const PAGE = 100;

export const usePlanTasks = (tab: TaskTab) =>
  useInfiniteQuery({
    queryKey: ["tasks", "plans", tab],
    queryFn: ({ pageParam }) => api.tasks.list({ status: tabStatuses(tab), page: pageParam, pageSize: PAGE }),
    initialPageParam: 1,
    getNextPageParam: ({ pagination }) => (pagination.page < pagination.totalPages ? pagination.page + 1 : undefined),
    placeholderData: keepPreviousData,
  });

/** Cancelled tasks are not part of the plan. */
export type PlanCounts = Record<Exclude<PlanKind, "cancelled">, number>;

const OPEN: Record<Exclude<PlanKind, "cancelled" | "done">, TaskFilterParams> = {
  doing: { status: ["IN_PROGRESS"] },
  urgent: { status: ["BACKLOG", "TODO"], priority: ["HIGH", "URGENT"] },
  waiting: { status: ["WAITING"] },
  todo: { status: ["BACKLOG", "TODO"], priority: ["LOW", "MEDIUM"] },
};

/** How many tasks there are of each kind in the whole plan, not only among the tiles on the screen. */
export const usePlanCounts = () =>
  useQuery({
    queryKey: ["tasks", "plans", "counts"],
    queryFn: async (): Promise<PlanCounts> => {
      const count = async (filter: TaskFilterParams) => (await api.tasks.list({ ...filter, pageSize: 1 })).pagination.totalItems;
      const [done, open] = await Promise.all([count({ status: ["COMPLETED"] }), api.tasks.list({ status: tabStatuses("active"), pageSize: PAGE })]);
      const kinds = Object.keys(OPEN) as (keyof typeof OPEN)[];
      // Usually the open tasks fit into one answer. Only when they do not is every kind counted by the server.
      const counts = await Promise.all(
        kinds.map(async (kind) => [kind, open.pagination.totalPages > 1 ? await count(OPEN[kind]) : open.items.filter((task) => kindOf(task) === kind).length] as const),
      );
      return { done, ...(Object.fromEntries(counts) as Omit<PlanCounts, "done">) };
    },
  });
