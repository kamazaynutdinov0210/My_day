"use client";

import type { CalendarEvent, EventCategory, RecurrenceFrequency } from "@my-day/types";
import { Button, Input, Segmented, StateMessage, Textarea, fieldClass, useToast } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { EditDialog } from "@/components/edit-dialog";
import { Field } from "@/components/field";
import { ConfirmDelete, FormActions } from "@/components/form-actions";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { toZonedLocal, zonedLocalToUtc } from "@/lib/time";
import { CALENDAR_REFRESH, EVENT_CATEGORIES, RECURRENCE_OPTIONS, isSeries, occurrenceOf } from "./labels";
import { useDeleteEvent } from "./use-delete-event";

/** What a new event starts with. */
export interface EventDraft {
  startAt: string;
  endAt: string;
  title?: string;
  category?: EventCategory;
  projectId?: string;
  /** A title the person already typed somewhere else: closing asks before it is dropped. */
  typed?: string;
}

interface Fields {
  title: string;
  start: string;
  end: string;
  category: EventCategory;
  location: string;
  description: string;
  recurrence: RecurrenceFrequency;
}

const fieldsOf = (e: CalendarEvent | EventDraft, tz: string): Fields => ({
  title: e.title ?? "",
  start: toZonedLocal(e.startAt, tz),
  end: toZonedLocal(e.endAt, tz),
  category: e.category ?? "OTHER",
  location: ("location" in e && e.location) || "",
  description: ("description" in e && e.description) || "",
  recurrence: "recurrenceFreq" in e ? e.recurrenceFreq : "NONE",
});

const isSaved = (event: CalendarEvent | EventDraft): event is CalendarEvent => "id" in event;

/** Value of a datetime-local field as a number, for differences only. */
const wall = (local: string) => Date.parse(`${local}Z`);

/** Writes a new event, or changes a single one, one occurrence of a series, or the whole series. */
export function EventForm({
  event: source,
  tz,
  onDone,
  onCancel,
  onDirtyChange,
}: {
  /** A draft writes a new one. */
  event: CalendarEvent | EventDraft;
  tz: string;
  onDone: (created?: CalendarEvent) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const { removeEvent, skipOccurrence } = useDeleteEvent();
  const [event, draft] = isSaved(source) ? [source, null] : [null, source];
  const recurring = event !== null && isSeries(event);
  const [scope, setScope] = useState<"one" | "series">("one");
  const [edits, setEdits] = useState<Partial<Fields>>(draft?.typed ? { title: draft.typed } : {});
  const wholeSeries = recurring && scope === "series";
  const oneOfSeries = recurring && !wholeSeries;

  // An occurrence carries its own time and overrides; the series has its own stored values.
  const series = useQuery({
    queryKey: ["calendar", "event", event?.id],
    queryFn: () => api.calendar.getEvent(event!.id),
    enabled: wholeSeries,
    staleTime: 0,
  });
  const base = wholeSeries ? series.data : source;
  const initial = base ? fieldsOf(base, tz) : undefined;
  const form: Fields = { ...(initial ?? fieldsOf(source, tz)), ...edits };
  const set = (patch: Partial<Fields>) => setEdits((prev) => ({ ...prev, ...patch }));
  const changed = (key: keyof Fields) => initial !== undefined && form[key] !== initial[key];
  const timeChanged = changed("start") || changed("end");
  const dirty = (Object.keys(edits) as (keyof Fields)[]).some(changed);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  // The end keeps its distance when the start is changed, also after the field was empty for a moment.
  const length = useRef(3_600_000);
  const setStart = (start: string) => {
    const span = wall(form.end) - wall(form.start);
    if (span > 0) length.current = span;
    set(Number.isNaN(wall(start)) ? { start } : { start, end: new Date(wall(start) + length.current).toISOString().slice(0, 16) });
  };

  const complete = Boolean(form.title.trim() && form.start && form.end);
  const badRange = Boolean(form.start && form.end && form.end <= form.start);

  const refresh = () => {
    for (const queryKey of CALENDAR_REFRESH) void qc.invalidateQueries({ queryKey });
  };
  const failed = (e: Error) => toast(t("calendar.saveFailed"), { tone: "error", description: e.message });

  const save = useMutation({
    mutationFn: async (): Promise<CalendarEvent | undefined> => {
      const title = form.title.trim();
      const location = form.location.trim();
      const description = form.description.trim();
      const times = { startAt: zonedLocalToUtc(form.start, tz), endAt: zonedLocalToUtc(form.end, tz) };
      if (!event) {
        return api.calendar.createEvent({
          title,
          ...times,
          timezone: tz,
          category: form.category,
          recurrenceFreq: form.recurrence,
          ...(location ? { location } : {}),
          ...(description ? { description } : {}),
          ...(draft?.projectId ? { projectId: draft.projectId } : {}),
        });
      }
      const edited = { ...(changed("title") ? { title } : {}), ...(timeChanged ? times : {}) };
      if (oneOfSeries) {
        // An empty string (not null) is what overrides the series text with "nothing".
        await api.calendar.setOccurrenceOverride(event.id, occurrenceOf(event), {
          ...edited,
          ...(changed("location") ? { location } : {}),
          ...(changed("description") ? { description } : {}),
        });
        return;
      }
      await api.calendar.updateEvent(event.id, {
        ...edited,
        ...(changed("category") ? { category: form.category } : {}),
        ...(changed("location") ? { location: location || null } : {}),
        ...(changed("description") ? { description: description || null } : {}),
        // A stored rule wins over the frequency, so it has to go when the frequency changes.
        ...(changed("recurrence") ? { recurrenceFreq: form.recurrence, recurrenceRule: null } : {}),
      });
    },
    onSuccess: (created) => {
      toast(t(created ? "calendar.created" : "calendar.saved"));
      refresh();
      onDone(created);
    },
    onError: failed,
  });

  const restore = useMutation({
    mutationFn: (e: CalendarEvent) => api.calendar.removeOccurrenceOverride(e.id, occurrenceOf(e)),
    onSuccess: () => {
      toast(t("calendar.restored"));
      refresh();
      onDone();
    },
    onError: failed,
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!complete || badRange || !base) return;
    if (dirty || !event) save.mutate();
    else onDone();
  };

  const recurrenceOptions = RECURRENCE_OPTIONS.some((o) => o.value === form.recurrence)
    ? RECURRENCE_OPTIONS
    : [...RECURRENCE_OPTIONS, { value: form.recurrence, key: "calendar.recurrenceCustom" as const }];
  const busy = save.isPending || restore.isPending;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4 md:gap-3.5">
      {recurring && (
        <div>
          <Segmented
            label={t("calendar.scopeLabel")}
            value={scope}
            onChange={(value) => {
              setScope(value);
              // Typed text carries over; dates, type and repetition belong to one scope only.
              setEdits(({ title, location, description }) => ({ ...(title !== undefined && { title }), ...(location !== undefined && { location }), ...(description !== undefined && { description }) }));
            }}
            options={[
              { value: "one", label: t("calendar.scopeOne") },
              { value: "series", label: t("calendar.scopeSeries") },
            ]}
          />
          {wholeSeries && <p className="mt-2 text-[13px] text-muted">{t("calendar.seriesHint")}</p>}
        </div>
      )}
      {wholeSeries && series.isError && (
        <StateMessage
          tone="error"
          title={t("calendar.loadFailed")}
          hint={series.error.message}
          action={
            <Button variant="outline" size="sm" onClick={() => series.refetch()}>
              {t("common.retry")}
            </Button>
          }
        />
      )}

      <fieldset disabled={!base} className="flex min-w-0 flex-col gap-4 md:gap-3.5">
        <Field label={t("calendar.eventTitle")}>
          <Input required maxLength={300} autoComplete="off" value={form.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <div className="grid md:grid-cols-2 md:gap-x-2.5 md:gap-y-3">
          <Field line label={t("calendar.startsAt")}>
            <input type="datetime-local" className={fieldClass} value={form.start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field line label={t("calendar.endsAt")} error={badRange ? t("calendar.endBeforeStart") : undefined}>
            <input type="datetime-local" className={fieldClass} value={form.end} onChange={(e) => set({ end: e.target.value })} />
          </Field>
          {!oneOfSeries && (
            <>
              <Field line label={t("calendar.category")}>
                <select className={fieldClass} value={form.category} onChange={(e) => set({ category: e.target.value as EventCategory })}>
                  {EVENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {t(`calendar.category.${c}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field line label={t("calendar.recurrence")}>
                <select className={fieldClass} value={form.recurrence} onChange={(e) => set({ recurrence: e.target.value as RecurrenceFrequency })}>
                  {recurrenceOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {t(o.key)}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
        </div>
        <Field label={t("calendar.location")}>
          <Input maxLength={500} value={form.location} onChange={(e) => set({ location: e.target.value })} />
        </Field>
        <Field label={t("calendar.description")}>
          <Textarea grow rows={2} className="max-h-60" value={form.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
      </fieldset>

      <FormActions submit={t(event ? "common.save" : save.isPending ? "calendar.creating" : "calendar.create")} busy={busy} disabled={!complete || badRange || !base} onCancel={onCancel} />
      {event && wholeSeries && (
        <ConfirmDelete
          label={t("calendar.deleteSeries")}
          ask={t("calendar.deleteSeriesAsk")}
          busy={busy}
          onDelete={() => {
            removeEvent(event);
            onDone();
          }}
        />
      )}
      {event && !wholeSeries && (
        <div className="flex flex-wrap justify-center gap-1">
          {oneOfSeries && event.isOverride && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => restore.mutate(event)}>
              {t("calendar.restoreOccurrence")}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="text-bad hover:text-bad"
            disabled={busy}
            onClick={() => {
              if (oneOfSeries) skipOccurrence(event);
              else removeEvent(event);
              onDone();
            }}
          >
            {t(oneOfSeries ? "calendar.skipOccurrence" : "calendar.delete")}
          </Button>
        </div>
      )}
    </form>
  );
}

/** Opens for an event, or for a new one when it gets a draft. */
export function EventDialog({
  target,
  tz,
  onClose,
  onCreated,
}: {
  target: CalendarEvent | EventDraft | null;
  tz: string;
  onClose: () => void;
  onCreated: (event: CalendarEvent) => void;
}) {
  const { t } = useI18n();
  return (
    <EditDialog target={target} onClose={onClose} title={(event) => t(isSaved(event) ? "calendar.edit" : "calendar.newEvent")}>
      {(event, form) => (
        <EventForm
          event={event}
          tz={tz}
          onDone={(created) => {
            form.close();
            if (created) onCreated(created);
          }}
          onCancel={form.cancel}
          onDirtyChange={form.onDirtyChange}
        />
      )}
    </EditDialog>
  );
}
