"use client";

import type { CalendarEvent, RecurrenceFrequency } from "@my-day/types";
import { Button, cn } from "@my-day/ui";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { EditDialog } from "@/components/edit-dialog";
import { EventForm } from "@/features/calendar/event-form";
import { CALENDAR_REFRESH, RECURRENCE_OPTIONS, eventKey, occurrenceOf } from "@/features/calendar/labels";
import { inMonthOf, monthGridDays, pad, rangeFor, shiftYmd, weekDaysOf, type CalendarView } from "@/features/calendar/range";
import { useDeleteEvent } from "@/features/calendar/use-delete-event";
import { useI18n } from "@/lib/i18n";
import { formatDate, formatTime, minutesOfDay, weekdayName, zonedLocalToUtc, zonedYmd } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";

const STAGING_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

function DraggableEvent({
  event,
  className,
  moveLabel,
  moveOptions,
  onMove,
  onOpen,
  openLabel,
  children,
}: {
  event: CalendarEvent;
  className?: string;
  moveLabel?: string;
  moveOptions?: { value: string; label: string }[];
  onMove?: (day: string) => void;
  onOpen: () => void;
  openLabel: string;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: eventKey(event),
    data: { event },
  });
  const [pendingMove, setPendingMove] = useState("");
  const keyboardPick = useRef(false);
  return (
    <li ref={setNodeRef} className={cn(className, isDragging && "opacity-40")}>
      <div
        {...listeners}
        {...attributes}
        aria-label={openLabel}
        onClick={onOpen}
        onKeyDown={(ev) => {
          // Enter opens the event; every other key (Space, arrows, Esc) belongs to dragging.
          if (ev.key === "Enter" && !isDragging) {
            ev.preventDefault();
            onOpen();
            return;
          }
          listeners?.onKeyDown?.(ev);
        }}
        className="cursor-pointer touch-none rounded-[3px] select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong active:cursor-grabbing"
      >
        {children}
      </div>
      {onMove && moveOptions && moveOptions.length > 0 && (
        <select
          aria-label={`${moveLabel ?? ""} ${event.title}`}
          value={pendingMove}
          onChange={(ev) => {
            const target = ev.target.value;
            // Arrow keys / type-ahead on a closed <select> fire `change` per key
            // press: only stage the day then, and commit on Enter.
            if (keyboardPick.current) {
              keyboardPick.current = false;
              setPendingMove(target);
              return;
            }
            setPendingMove("");
            if (target) onMove(target);
          }}
          onPointerDown={(ev) => {
            keyboardPick.current = false;
            ev.stopPropagation();
          }}
          onKeyDown={(ev) => {
            ev.stopPropagation();
            if (ev.key === "Enter" && pendingMove) {
              ev.preventDefault();
              const target = pendingMove;
              setPendingMove("");
              onMove(target);
              return;
            }
            // Alt+Arrow opens the option list, where a pick commits directly.
            keyboardPick.current =
              !ev.altKey && (STAGING_KEYS.has(ev.key) || (ev.key.length === 1 && ev.key !== " "));
          }}
          onBlur={() => {
            keyboardPick.current = false;
            setPendingMove("");
          }}
          className="mt-1 h-6 w-full cursor-pointer rounded-[3px] border border-control bg-input px-1 text-[10.5px] text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong"
        >
          <option value="">{moveLabel}</option>
          {moveOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </li>
  );
}

function DroppableDay({
  day,
  ariaLabel,
  className,
  children,
}: {
  day: string;
  ariaLabel: string;
  className: (over: boolean) => string;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${day}`, data: { day } });
  return (
    <section ref={setNodeRef} aria-label={ariaLabel} className={className(isOver)}>
      {children}
    </section>
  );
}

export default function CalendarPage() {
  const qc = useQueryClient();
  const { t, dateLocale } = useI18n();
  const [view, setView] = useState<CalendarView>("month");
  const [anchor, setAnchor] = useState(() => new Date());
  const [activeEvent, setActiveEvent] = useState<CalendarEvent | null>(null);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [confirmingSeries, setConfirmingSeries] = useState<string | null>(null);
  const deletedIds = useDeletedIds();
  const { removeEvent, skipOccurrence } = useDeleteEvent();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      // Enter opens an event, so only Space picks it up.
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );

  const { data: me } = useQuery({ queryKey: ["me"], queryFn: () => api.users.me() });
  const tz = me?.timezone ?? "Asia/Tashkent";

  const [title, setTitle] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [recurrence, setRecurrence] = useState<RecurrenceFrequency>("NONE");
  const [createError, setCreateError] = useState("");
  const [actionError, setActionError] = useState("");

  const range = useMemo(() => rangeFor(view, anchor.toISOString(), tz), [view, anchor, tz]);
  const events = useQuery({
    queryKey: ["calendar-events", range.from, range.to],
    queryFn: () => api.calendar.events(range),
  });
  const eventList = (events.data ?? []).filter((e) => !deletedIds.has(e.id) && !deletedIds.has(eventKey(e)));

  const invalidate = () => {
    for (const queryKey of CALENDAR_REFRESH) void qc.invalidateQueries({ queryKey });
  };

  const createMut = useMutation({
    mutationFn: () => {
      if (!me?.timezone) throw new Error("User timezone not loaded");
      return api.calendar.createEvent({
        title: title.trim(),
        startAt: zonedLocalToUtc(startAt, tz),
        endAt: zonedLocalToUtc(endAt, tz),
        timezone: tz,
        recurrenceFreq: recurrence,
      });
    },
    onSuccess: () => {
      setTitle("");
      setStartAt("");
      setEndAt("");
      setRecurrence("NONE");
      setCreateError("");
      invalidate();
    },
    onError: (err) => setCreateError(err instanceof Error ? err.message : t("calendar.create")),
  });

  const restoreMut = useMutation({
    mutationFn: (e: CalendarEvent) =>
      api.calendar.removeOccurrenceOverride(e.id, occurrenceOf(e)),
    onSuccess: invalidate,
    onError: (err) => setActionError(err instanceof Error ? err.message : t("calendar.delete")),
  });

  const moveMut = useMutation({
    mutationFn: ({ event, startAt: nextStart, endAt: nextEnd }: { event: CalendarEvent; startAt: string; endAt: string }) =>
      event.recurrenceFreq !== "NONE"
        ? api.calendar.setOccurrenceOverride(event.id, occurrenceOf(event), {
            startAt: nextStart,
            endAt: nextEnd,
          })
        : api.calendar.updateEvent(event.id, { startAt: nextStart, endAt: nextEnd }),
    onSuccess: () => {
      setActionError("");
      invalidate();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : t("calendar.create")),
  });

  const openDay = (ymd: string) => setAnchor(new Date(zonedLocalToUtc(`${ymd}T12:00`, tz)));

  const shiftAnchor = (dir: 1 | -1) => {
    openDay(shiftYmd(view, zonedYmd(anchor.toISOString(), tz), dir));
  };

  const moveEventToDay = (event: CalendarEvent, dayYmd: string) => {
    if (zonedYmd(event.startAt, tz) === dayYmd) return;
    // Keep the original wall-clock time-of-day in the user's timezone.
    const minutes = minutesOfDay(event.startAt, tz);
    const local = `${dayYmd}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
    const nextStart = zonedLocalToUtc(local, tz);
    const durationMs = new Date(event.endAt).getTime() - new Date(event.startAt).getTime();
    const nextEnd = new Date(new Date(nextStart).getTime() + durationMs).toISOString();
    moveMut.mutate({ event, startAt: nextStart, endAt: nextEnd });
  };

  const onDragStart = (e: DragStartEvent) => {
    const event = e.active.data.current?.event as CalendarEvent | undefined;
    setActiveEvent(event ?? null);
  };

  const onDragEnd = (e: DragEndEvent) => {
    setActiveEvent(null);
    const event = e.active.data.current?.event as CalendarEvent | undefined;
    const overId = e.over?.id;
    if (!event || typeof overId !== "string" || !overId.startsWith("day:")) return;
    moveEventToDay(event, overId.slice(4));
  };

  const inputClass =
    "mt-1 h-9 w-full rounded-md border border-control bg-input px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong";
  const smallButtonClass =
    "shrink-0 rounded px-2 py-1 text-xs text-muted hover:text-accent-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong";

  const dayLabel = (ymd: string) =>
    formatDate(zonedLocalToUtc(`${ymd}T12:00`, tz), dateLocale, { timeZone: tz, weekday: "short", day: "numeric", month: "short" });

  const anchorWeekDays = weekDaysOf(zonedYmd(anchor.toISOString(), tz));
  const rangeLabel =
    view === "month"
      ? formatDate(anchor, dateLocale, { timeZone: tz, month: "long", year: "numeric" })
      : view === "week"
        ? `${dayLabel(anchorWeekDays[0]!)} – ${dayLabel(anchorWeekDays[6]!)}`
        : dayLabel(zonedYmd(anchor.toISOString(), tz));

  const weekDays = view === "week" ? anchorWeekDays : [];

  // Real month grid: Monday-first 6×7 cells around the anchor month.
  const anchorYmd = zonedYmd(anchor.toISOString(), tz);
  const monthCells = monthGridDays(anchorYmd);
  // The grid also loads neighbouring days; the spoken count is for the month itself.
  const eventCount = view === "month" ? eventList.filter(inMonthOf(anchorYmd, tz)).length : eventList.length;
  const todayYmd = zonedYmd(new Date().toISOString(), tz);
  const weekdayHeads = Array.from({ length: 7 }, (_, i) => weekdayName((i + 1) % 7, dateLocale, "short"));

  const openLabel = (e: CalendarEvent) =>
    `${t("calendar.openEvent", { title: e.title })}, ${formatTime(e.startAt, tz, dateLocale)}`;

  const renderActions = (e: CalendarEvent) => {
    const recurring = e.recurrenceFreq !== "NONE";
    if (confirmingSeries === eventKey(e)) {
      return (
        <div role="alert" className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 text-xs">
          <span className="text-bad">{t("calendar.deleteSeriesAsk")}</span>
          <Button variant="destructive" size="sm" onClick={() => { setConfirmingSeries(null); removeEvent(e); }}>{t("common.delete")}</Button>
          <Button variant="ghost" size="sm" autoFocus onClick={() => setConfirmingSeries(null)}>{t("common.cancel")}</Button>
        </div>
      );
    }
    return (
      <div className="-ml-2 flex flex-wrap gap-1 sm:ml-0 sm:shrink-0 sm:flex-col sm:items-end">
        <button type="button" onClick={() => setEditing(e)} aria-label={`${t("common.edit")}: ${e.title}`} className={smallButtonClass}>
          {t("common.edit")}
        </button>
        {recurring ? (
          <>
            <button
              type="button"
              onClick={() => skipOccurrence(e)}
              disabled={restoreMut.isPending}
              aria-label={`${t("calendar.skipOccurrence")}: ${e.title}`}
              className={smallButtonClass}
            >
              {t("calendar.skipOccurrence")}
            </button>
            {e.isOverride && (
              <button
                type="button"
                onClick={() => restoreMut.mutate(e)}
                disabled={restoreMut.isPending}
                aria-label={`${t("calendar.restoreOccurrence")}: ${e.title}`}
                className={smallButtonClass}
              >
                ↩ {t("calendar.restoreOccurrence")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmingSeries(eventKey(e))}
              aria-label={`${t("calendar.deleteSeries")}: ${e.title}`}
              className={`${smallButtonClass} hover:text-bad`}
            >
              {t("calendar.deleteSeries")}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => removeEvent(e)}
            aria-label={`${t("calendar.delete")} ${e.title}`}
            className={`${smallButtonClass} hover:text-bad`}
          >
            {t("calendar.delete")}
          </button>
        )}
      </div>
    );
  };

  const renderItem = (e: CalendarEvent) => (
    <li
      key={`${e.id}-${occurrenceOf(e)}`}
      className="flex flex-col gap-2 rounded-lg border border-line bg-card p-4 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
    >
      <article className="min-w-0">
        <h2 className="font-medium text-fg">{e.title}</h2>
        <p className="text-xs text-muted">
          <time dateTime={e.startAt} className="font-mono tabular-nums">{formatTime(e.startAt, tz, dateLocale)}</time>
          {" – "}
          <time dateTime={e.endAt} className="font-mono tabular-nums">{formatTime(e.endAt, tz, dateLocale)}</time>
          <span className="ml-2 font-mono tabular-nums text-muted">({zonedYmd(e.startAt, tz)})</span>
          {e.recurrenceFreq !== "NONE" && <span className="ml-2 badge-green rounded px-1.5 py-0.5">↻ {t("calendar.recurring")}</span>}
          {e.isOverride && <span className="ml-2 badge-green rounded px-1.5 py-0.5">{t("calendar.moved")}</span>}
        </p>
      </article>
      {renderActions(e)}
    </li>
  );

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">{t("calendar.title")}</h1>
        <div className="flex items-center gap-1" role="group" aria-label={t("calendar.title")}>
          {(["month", "week", "agenda"] as CalendarView[]).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`rounded-md px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong ${
                view === v ? "bg-btn text-btn-fg" : "border border-control text-muted hover:text-fg"
              }`}
            >
              {t(v === "month" ? "calendar.viewMonth" : v === "week" ? "calendar.viewWeek" : "calendar.viewAgenda")}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" className="h-9" onClick={() => shiftAnchor(-1)} aria-label={t("calendar.prev")}>
          ← {t("calendar.prev")}
        </Button>
        <span className="min-w-44 text-center text-sm font-medium text-fg" aria-live="polite">
          {rangeLabel}
        </span>
        <Button type="button" variant="outline" className="h-9" onClick={() => shiftAnchor(1)} aria-label={t("calendar.next")}>
          {t("calendar.next")} →
        </Button>
        <Button type="button" variant="outline" className="h-9" onClick={() => setAnchor(new Date())}>
          {t("calendar.today")}
        </Button>
        {view === "week" && <p className="w-full text-xs text-muted">{t("calendar.moveHint")}</p>}
      </div>


      {actionError && (
        <p role="alert" className="text-sm text-bad">
          {actionError}
        </p>
      )}

      <div aria-live="polite">
        {events.isPending && <p className="text-muted text-sm">{t("calendar.loading")}</p>}
        {events.isError && (
          <p role="alert" className="text-sm text-bad">
            {t("calendar.loadFailed")}
          </p>
        )}
        {!events.isPending && !events.isError && (
          <p className="sr-only">
            {view === "week" ? t("calendar.eventsThisWeek") : t("calendar.eventsThisMonth")}: {eventCount}
          </p>
        )}
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveEvent(null)}
      >
        <div key={view} className="animate-view-in">
          {view === "week" ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-7">
              {weekDays.map((day) => {
                const dayEvents = eventList.filter((e) => zonedYmd(e.startAt, tz) === day);
                return (
                  <DroppableDay
                    key={day}
                    day={day}
                    ariaLabel={dayLabel(day)}
                    className={(over) =>
                      cn(
                        "min-h-28 rounded-md border bg-card p-2 transition-colors duration-[var(--t-fast)]",
                        over ? "border-accent-strong bg-accent/5" : "border-line",
                      )
                    }
                  >
                    <h2 className="mb-2 text-xs font-medium text-muted">
                      <time dateTime={day}>{dayLabel(day)}</time>
                    </h2>
                    <ul className="space-y-1.5">
                      {dayEvents.map((e) => (
                        <DraggableEvent
                          key={eventKey(e)}
                          event={e}
                          moveLabel={t("calendar.moveTo")}
                          moveOptions={weekDays.filter((d) => d !== day).map((d) => ({ value: d, label: dayLabel(d) }))}
                          onMove={(target) => moveEventToDay(e, target)}
                          onOpen={() => setEditing(e)}
                          openLabel={openLabel(e)}
                          className="rounded-md border border-line bg-elevated/40 px-2 py-1.5 text-xs text-fg"
                        >
                          <span className="block" title={`${e.title} — ${formatTime(e.startAt, tz, dateLocale)}`}>
                            <span className="font-medium">{e.title}</span>
                            <span className="block text-muted">
                              <time dateTime={e.startAt} className="font-mono tabular-nums">{formatTime(e.startAt, tz, dateLocale)}</time>
                              {e.recurrenceFreq !== "NONE" ? " ↻" : ""}
                              {e.isOverride ? ` · ${t("calendar.moved")}` : ""}
                            </span>
                          </span>
                        </DraggableEvent>
                      ))}
                    </ul>
                  </DroppableDay>
                );
              })}
            </div>
          ) : view === "month" ? (
            <section aria-label={rangeLabel} className="overflow-hidden rounded-lg border border-line bg-card">
              <div className="grid grid-cols-7 border-b border-line" aria-hidden="true">
                {weekdayHeads.map((h, i) => (
                  <div key={i} className="px-1 py-2 text-center text-[11px] font-medium tracking-wide text-muted uppercase">
                    {h}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {monthCells.map((day, idx) => {
                  const inMonth = day.slice(0, 7) === anchorYmd.slice(0, 7);
                  const dayEvents = eventList.filter((e) => zonedYmd(e.startAt, tz) === day);
                  const isToday = day === todayYmd;
                  return (
                    <DroppableDay
                      key={day}
                      day={day}
                      ariaLabel={`${dayLabel(day)}${isToday ? ` — ${t("calendar.today")}` : ""}${
                        dayEvents.length > 0 ? `: ${dayEvents.map((e) => e.title).join(", ")}` : ""
                      }`}
                      className={(over) =>
                        cn(
                          "min-h-16 border-line p-1.5 transition-colors duration-[var(--t-fast)] sm:min-h-24 sm:p-2",
                          idx % 7 !== 6 && "border-r",
                          idx >= 7 && "border-t",
                          over && "bg-accent/10 shadow-[inset_0_0_0_1px_rgb(var(--accent))]",
                          !inMonth && "bg-bg/50",
                        )
                      }
                    >
                      <div className="mb-1 flex items-center justify-between gap-1">
                        <button
                          type="button"
                          aria-label={t("calendar.openWeek", { day: dayLabel(day) })}
                          onClick={() => {
                            openDay(day);
                            setView("week");
                          }}
                          className={cn(
                            "min-h-6 min-w-6 cursor-pointer rounded-full text-xs font-mono tabular-nums hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong",
                            isToday
                              ? "bg-btn font-semibold text-btn-fg hover:bg-btn/90"
                              : inMonth
                                ? "font-medium text-fg"
                                : "text-muted",
                          )}
                        >
                          {Number(day.slice(8))}
                        </button>
                        {dayEvents.length > 3 && (
                          <span className="font-mono text-[10px] tabular-nums text-muted" aria-hidden>
                            +{dayEvents.length - 3}
                          </span>
                        )}
                      </div>
                      <ul className="space-y-1">
                        {dayEvents.slice(0, 3).map((e) => (
                          <DraggableEvent
                            key={eventKey(e)}
                            event={e}
                            onOpen={() => setEditing(e)}
                            openLabel={openLabel(e)}
                            className="hidden overflow-hidden rounded-md border border-accent-strong/30 bg-accent/10 px-1.5 py-0.5 text-[11px] text-fg sm:block"
                          >
                            <span className="block truncate" title={`${e.title} — ${formatTime(e.startAt, tz, dateLocale)}`}>
                              <span className="font-mono tabular-nums text-muted">{formatTime(e.startAt, tz, dateLocale)} </span>
                              {e.title}
                              {e.recurrenceFreq !== "NONE" ? " ↻" : ""}
                            </span>
                          </DraggableEvent>
                        ))}
                      </ul>
                      {dayEvents.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1 sm:hidden" aria-hidden>
                          {dayEvents.slice(0, 3).map((e) => (
                            <span key={eventKey(e)} className="h-1.5 w-1.5 rounded-full bg-accent" />
                          ))}
                        </div>
                      )}
                    </DroppableDay>
                  );
                })}
              </div>
            </section>
          ) : (
            <>
              {!events.isPending && !events.isError && eventList.length === 0 && (
                <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
                  {t("calendar.agendaEmpty")}
                </p>
              )}
              <ul className="space-y-2" aria-label={t("calendar.title")}>
                {eventList.map(renderItem)}
              </ul>
            </>
          )}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeEvent ? (
            <div className="rounded-md border border-accent-strong/60 bg-elevated px-2 py-1 text-xs text-fg shadow-pop">
              {activeEvent.title}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <form
        className="rounded-lg border border-line bg-card p-4 space-y-3"
        onSubmit={(ev) => {
          ev.preventDefault();
          createMut.mutate();
        }}
      >
        <div>
          <label htmlFor="cal-title" className="text-sm text-muted">
            {t("calendar.eventTitle")}
          </label>
          <input
            id="cal-title"
            value={title}
            onChange={(ev) => setTitle(ev.target.value)}
            placeholder={`${t("calendar.eventTitle")}…`}
            autoComplete="off"
            aria-describedby={createError ? "cal-create-error" : undefined}
            className={inputClass}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="cal-start" className="text-sm text-muted">
              {t("calendar.startsAt")}
            </label>
            <input id="cal-start" type="datetime-local" value={startAt} onChange={(ev) => setStartAt(ev.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="cal-end" className="text-sm text-muted">
              {t("calendar.endsAt")}
            </label>
            <input id="cal-end" type="datetime-local" value={endAt} onChange={(ev) => setEndAt(ev.target.value)} className={inputClass} />
          </div>
        </div>
        <div>
          <label htmlFor="cal-recurrence" className="text-sm text-muted">
            {t("calendar.recurrence")}
          </label>
          <select id="cal-recurrence" value={recurrence} onChange={(ev) => setRecurrence(ev.target.value as RecurrenceFrequency)} className={inputClass}>
            {RECURRENCE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.key)}
              </option>
            ))}
          </select>
        </div>
        {createError && (
          <p id="cal-create-error" role="alert" className="text-xs text-bad">
            {createError}
          </p>
        )}
        <Button type="submit" disabled={!title.trim() || !startAt || !endAt || createMut.isPending} className="h-9">
          {createMut.isPending ? t("calendar.creating") : t("calendar.create")}
        </Button>
      </form>

      <EditDialog target={editing} onClose={() => setEditing(null)} title={t("calendar.edit")}>
        {(event, form) => (
          <EventForm event={event} tz={tz} onDone={form.close} onCancel={form.cancel} onDirtyChange={form.onDirtyChange} />
        )}
      </EditDialog>
    </div>
  );
}
