"use client";

import type { CalendarEvent, RecurrenceFrequency } from "@my-day/types";
import { Button, Input, StateMessage, Textarea, fieldClass, useToast } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { toZonedLocal, zonedLocalToUtc } from "@/lib/time";
import { CALENDAR_REFRESH, RECURRENCE_OPTIONS, isSeries, occurrenceOf } from "./labels";
import { useDeleteEvent } from "./use-delete-event";

interface Fields {
  title: string;
  start: string;
  end: string;
  location: string;
  description: string;
  recurrence: RecurrenceFrequency;
}

const fieldsOf = (e: CalendarEvent, tz: string): Fields => ({
  title: e.title,
  start: toZonedLocal(e.startAt, tz),
  end: toZonedLocal(e.endAt, tz),
  location: e.location ?? "",
  description: e.description ?? "",
  recurrence: e.recurrenceFreq,
});

/** Edits a single event, one occurrence of a series, or the whole series. */
export function EventForm({
  event,
  tz,
  onDone,
  onCancel,
  onDirtyChange,
}: {
  event: CalendarEvent;
  tz: string;
  onDone: () => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const { removeEvent, skipOccurrence } = useDeleteEvent();
  const recurring = isSeries(event);
  const [scope, setScope] = useState<"one" | "series">("one");
  const [edits, setEdits] = useState<Partial<Fields>>({});
  const [confirmSeries, setConfirmSeries] = useState(false);
  const wholeSeries = recurring && scope === "series";

  // An occurrence carries its own time and overrides; the series has its own stored values.
  const series = useQuery({
    queryKey: ["calendar", "event", event.id],
    queryFn: () => api.calendar.getEvent(event.id),
    enabled: wholeSeries,
    staleTime: 0,
  });
  const base = wholeSeries ? series.data : event;
  const initial = base ? fieldsOf(base, tz) : undefined;
  const form: Fields = { ...(initial ?? fieldsOf(event, tz)), ...edits };
  const set = (patch: Partial<Fields>) => setEdits((prev) => ({ ...prev, ...patch }));
  const changed = (key: keyof Fields) => initial !== undefined && form[key] !== initial[key];
  const timeChanged = changed("start") || changed("end");
  const dirty = (Object.keys(edits) as (keyof Fields)[]).some(changed);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const complete = Boolean(form.title.trim() && form.start && form.end);
  const badRange = Boolean(form.start && form.end && form.end <= form.start);

  const save = useMutation({
    mutationFn: async (): Promise<unknown> => {
      const times = timeChanged
        ? { startAt: zonedLocalToUtc(form.start, tz), endAt: zonedLocalToUtc(form.end, tz) }
        : {};
      const title = changed("title") ? { title: form.title.trim() } : {};
      if (recurring && !wholeSeries) {
        // An empty string (not null) is what overrides the series text with "nothing".
        return api.calendar.setOccurrenceOverride(event.id, occurrenceOf(event), {
          ...title,
          ...times,
          ...(changed("location") ? { location: form.location.trim() } : {}),
          ...(changed("description") ? { description: form.description.trim() } : {}),
        });
      }
      return api.calendar.updateEvent(event.id, {
        ...title,
        ...times,
        ...(changed("location") ? { location: form.location.trim() || null } : {}),
        ...(changed("description") ? { description: form.description.trim() || null } : {}),
        // A stored rule wins over the frequency, so it has to go when the frequency changes.
        ...(changed("recurrence") ? { recurrenceFreq: form.recurrence, recurrenceRule: null } : {}),
      });
    },
    onSuccess: () => {
      toast(t("calendar.saved"));
      for (const queryKey of CALENDAR_REFRESH) void qc.invalidateQueries({ queryKey });
      onDone();
    },
    onError: (e) => toast(t("calendar.saveFailed"), { tone: "error", description: e.message }),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!complete || badRange || !base) return;
    if (dirty) save.mutate();
    else onDone();
  };

  const recurrenceOptions = RECURRENCE_OPTIONS.some((o) => o.value === form.recurrence)
    ? RECURRENCE_OPTIONS
    : [...RECURRENCE_OPTIONS, { value: form.recurrence, key: "calendar.recurrenceCustom" as const }];

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      {recurring && (
        <fieldset className="rounded-md border border-line p-3 text-sm">
          <legend className="px-1 font-medium text-muted">{t("calendar.scopeLabel")}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {(["one", "series"] as const).map((value) => (
              <label key={value} className="flex min-h-6 cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="event-scope"
                  checked={scope === value}
                  onChange={() => {
                    setScope(value);
                    // Typed text carries over; dates belong to one scope only.
                    setEdits((prev) => {
                      const next = { ...prev };
                      delete next.start;
                      delete next.end;
                      delete next.recurrence;
                      return next;
                    });
                  }}
                  className="accent-[rgb(var(--accent-strong))]"
                />
                {t(value === "one" ? "calendar.scopeOne" : "calendar.scopeSeries")}
              </label>
            ))}
          </div>
          {wholeSeries && <p className="mt-2 text-xs text-muted">{t("calendar.seriesHint")}</p>}
        </fieldset>
      )}
      {wholeSeries && series.isError && (
        <StateMessage tone="error" title={t("calendar.loadFailed")} hint={series.error.message}
          action={<Button variant="outline" size="sm" onClick={() => series.refetch()}>{t("common.retry")}</Button>} />
      )}

      <fieldset disabled={!base} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-muted">{t("calendar.eventTitle")}</span>
          <Input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={300} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-muted">{t("calendar.startsAt")}</span>
            <Input type="datetime-local" value={form.start} onChange={(e) => set({ start: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-muted">{t("calendar.endsAt")}</span>
            <Input
              type="datetime-local"
              value={form.end}
              onChange={(e) => set({ end: e.target.value })}
              aria-invalid={badRange}
              aria-describedby={badRange ? "event-range-error" : undefined}
            />
          </label>
        </div>
        {badRange && <p id="event-range-error" role="alert" className="text-sm text-bad">{t("calendar.endBeforeStart")}</p>}
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-muted">
            {t("calendar.location")} <span className="font-normal">{t("common.optional")}</span>
          </span>
          <Input value={form.location} onChange={(e) => set({ location: e.target.value })} maxLength={500} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-muted">
            {t("calendar.description")} <span className="font-normal">{t("common.optional")}</span>
          </span>
          <Textarea value={form.description} onChange={(e) => set({ description: e.target.value })} rows={3} />
        </label>
        {(!recurring || wholeSeries) && (
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-muted">{t("calendar.recurrence")}</span>
            <select
              className={fieldClass}
              value={form.recurrence}
              onChange={(e) => set({ recurrence: e.target.value as RecurrenceFrequency })}
            >
              {recurrenceOptions.map((o) => <option key={o.value} value={o.value}>{t(o.key)}</option>)}
            </select>
          </label>
        )}
      </fieldset>

      {confirmSeries ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="mr-auto text-bad">{t("calendar.deleteSeriesAsk")}</span>
          <Button variant="destructive" size="sm" onClick={() => { removeEvent(event); onDone(); }}>{t("calendar.deleteSeries")}</Button>
          <Button variant="ghost" size="sm" onClick={() => setConfirmSeries(false)}>{t("common.cancel")}</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            className="mr-auto text-bad hover:text-bad"
            disabled={save.isPending}
            onClick={() => {
              if (wholeSeries) return setConfirmSeries(true);
              if (recurring) skipOccurrence(event);
              else removeEvent(event);
              onDone();
            }}
          >
            {t(wholeSeries ? "calendar.deleteSeries" : recurring ? "calendar.skipOccurrence" : "calendar.delete")}
          </Button>
          <span className="ml-auto flex gap-2">
            <Button variant="outline" onClick={onCancel}>{t("common.cancel")}</Button>
            <Button type="submit" disabled={!complete || badRange || !base || save.isPending}>{t("common.save")}</Button>
          </span>
        </div>
      )}
    </form>
  );
}
