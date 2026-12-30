import type { Reminder, ReminderChannel, ReminderStatus } from "@my-day/types";
import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { getDesktopBridge } from "@/lib/desktop";
import { useI18n } from "@/lib/i18n";
import { useUndoableDelete } from "@/lib/undoable-delete";

const STATUSES = {
  coming: ["SCHEDULED", "PROCESSING"],
  past: ["SENT", "FAILED", "DISMISSED", "CANCELLED"],
} satisfies Record<string, ReminderStatus[]>;

export const REMINDER_REFRESH = [["reminders"]];

/** Telegram is not built yet, and the desktop app has no mail server: such a reminder would never arrive. */
export const arrives = (channel: ReminderChannel) => channel === "BROWSER" || (channel === "EMAIL" && !getDesktopBridge());

/**
 * Coming reminders, the next one first, or past ones, the latest first. The server only knows "oldest first",
 * so the past is read from its end.
 */
export function useReminders(which: keyof typeof STATUSES) {
  const past = which === "past";
  const read = (page: number) => api.reminders.list({ status: STATUSES[which], page, pageSize: 50 });
  return useInfiniteQuery({
    queryKey: ["reminders", which],
    queryFn: async ({ pageParam }) => {
      const first = await read(pageParam || 1);
      const last = first.pagination.totalPages;
      if (!past || pageParam || last < 2) return first;
      // The last page can hold as little as one reminder, so it comes together with the one before it.
      const [before, end] = await Promise.all([last === 2 ? first : read(last - 1), read(last)]);
      return { items: [...before.items, ...end.items], pagination: before.pagination };
    },
    initialPageParam: 0,
    getNextPageParam: ({ pagination: { page, totalPages } }) => (past ? (page > 1 ? page - 1 : undefined) : page < totalPages ? page + 1 : undefined),
    select: ({ pages }) => pages.flatMap(({ items }) => (past ? [...items].reverse() : items)),
    // The server sends reminders; the page only notices that one has gone out.
    refetchInterval: 60_000,
  });
}

/** Removes a reminder; for some seconds it can be brought back. */
export function useDeleteReminder() {
  const { t } = useI18n();
  const undoableDelete = useUndoableDelete();
  return (reminder: Reminder) =>
    undoableDelete({
      id: reminder.id,
      message: t("reminders.deleted"),
      failed: t("reminders.deleteFailed"),
      remove: () => api.reminders.remove(reminder.id),
      refresh: REMINDER_REFRESH,
    });
}
