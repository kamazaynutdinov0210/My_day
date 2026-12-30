import type { CalendarEvent } from "@my-day/types";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useUndoableDelete } from "@/lib/undoable-delete";
import { CALENDAR_REFRESH, eventKey, isSeries, occurrenceOf } from "./labels";

/** Delete with Undo: a whole event or series, or one occurrence of a series. */
export function useDeleteEvent() {
  const { t } = useI18n();
  const undoableDelete = useUndoableDelete();
  const failed = t("calendar.deleteFailed");
  return {
    removeEvent: (event: CalendarEvent) =>
      undoableDelete({
        id: event.id,
        message: t(isSeries(event) ? "calendar.seriesDeleted" : "calendar.deleted"),
        failed,
        remove: () => api.calendar.removeEvent(event.id),
        refresh: CALENDAR_REFRESH,
      }),
    skipOccurrence: (event: CalendarEvent) =>
      undoableDelete({
        id: eventKey(event),
        message: t("calendar.skipped"),
        failed,
        remove: () => api.calendar.setOccurrenceOverride(event.id, occurrenceOf(event), { cancelled: true }),
        refresh: CALENDAR_REFRESH,
      }),
  };
}
