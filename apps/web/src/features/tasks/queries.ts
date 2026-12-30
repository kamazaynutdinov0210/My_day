import type { CreateTaskInput, TaskPriority, UpdateTaskInput } from "@my-day/types";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { tabStatuses, type TaskTab } from "./labels";

export const PAGE_SIZE = 20;

export interface TaskListFilters {
  tab: TaskTab;
  priority?: TaskPriority;
  search: string;
  page: number;
}

export const useTasks = (f: TaskListFilters) =>
  useQuery({
    queryKey: ["tasks", "list", f],
    queryFn: () =>
      api.tasks.list({
        status: tabStatuses(f.tab),
        priority: f.priority ? [f.priority] : undefined,
        search: f.search.trim() || undefined,
        page: f.page,
        pageSize: PAGE_SIZE,
      }),
    placeholderData: keepPreviousData,
  });

/** Up to 100 open tasks, those due first: for the focus timer and the project cards. */
export const useOpenTasks = () =>
  useQuery({ queryKey: ["tasks", "open"], queryFn: () => api.tasks.list({ status: tabStatuses("active"), pageSize: 100 }) });

/** All tasks of one project, loaded page by page. */
export const useProjectTasks = (projectId: string) =>
  useInfiniteQuery({
    queryKey: ["tasks", "project", projectId],
    queryFn: ({ pageParam }) => api.tasks.list({ projectId, page: pageParam, pageSize: 50 }),
    initialPageParam: 1,
    getNextPageParam: ({ pagination }) => (pagination.page < pagination.totalPages ? pagination.page + 1 : undefined),
    enabled: Boolean(projectId),
  });

/** Projects for pickers and labels. */
export const useProjectOptions = () =>
  useQuery({ queryKey: ["projects", "options"], queryFn: () => api.projects.list({ page: 1, pageSize: 100 }) });

/** What every task change can affect: task lists (including the dashboard's), project progress and analytics. */
export const TASK_REFRESH = [["tasks"], ["projects"], ["analytics"]];

function useRefreshTasks() {
  const qc = useQueryClient();
  return () => Promise.all(TASK_REFRESH.map((queryKey) => qc.invalidateQueries({ queryKey })));
}

export const useCreateTask = () => {
  const refresh = useRefreshTasks();
  return useMutation({ mutationFn: (input: CreateTaskInput) => api.tasks.create(input), onSuccess: refresh });
};

export const useUpdateTask = () => {
  const refresh = useRefreshTasks();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTaskInput }) => api.tasks.update(id, input),
    onSuccess: refresh,
  });
};

/** Checkbox toggle: completes an open task, reopens a completed one. */
export const useToggleTask = () => {
  const refresh = useRefreshTasks();
  return useMutation({
    mutationFn: ({ id, done }: { id: string; done: boolean }) =>
      done ? api.tasks.update(id, { status: "TODO" }) : api.tasks.complete(id),
    onSuccess: refresh,
  });
};
