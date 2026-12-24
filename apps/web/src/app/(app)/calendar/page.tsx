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
import { useI18n, type MessageKey } from "@/lib/i18n";
import { formatTime, minutesOfDay, zonedLocalToUtc, zonedYmd } from "@/lib/time";

type View = "month" | "week" | "agenda";

const eventKey = (e: CalendarEvent) => `${e.id}:${e.occurrenceStartAt ?? e.startAt}`;

const STAGING_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

function DraggableEvent({
  event,
  className,
  moveLabel,
  moveOptions,
  onMove,
  children,
}: {
  event: CalendarEvent;
  className?: string;
  moveLabel?: string;
  moveOptions?: { value: string; label: string }[];
  onMove?: (day: string) => void;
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
        className="cursor-grab touch-none select-none active:cursor-grabbing"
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
          className="mt-1 h-6 w-full cursor-pointer rounded-[3px] border border-line bg-input px-1 text-[10.5px] text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong"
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

const pad = (n: number) => String(n).padStart(2, "0");

function parseYmd(ymd: string): [number, number, number] {
  const parts = ymd.split("-").map(Number);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = parseYmd(ymd);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Monday-first week (YYYY-MM-DD list) containing `ymd`. */
function weekDaysOf(ymd: string): string[] {
  const [y, m, d] = parseYmd(ymd);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun
  const monday = addDaysYmd(ymd, -((dow + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDaysYmd(monday, i));
}

function rangeFor(view: View, anchorIso: string, tz: string): { from: string; to: string } {
  const ymd = zonedYmd(anchorIso, tz);
  if (view === "month") {
    const [y, m] = parseYmd(ymd);
    const ny = m === 12 ? y + 1 : y;
    const nm = m === 12 ? 1 : m + 1;
    return {
      from: zonedLocalToUtc(`${y}-${pad(m)}-01T00:00`, tz),
      to: zonedLocalToUtc(`${ny}-${pad(nm)}-01T00:00`, tz),
    };
  }
  if (view === "week") {
    const days = weekDaysOf(ymd);
    return {
      from: zonedLocalToUtc(`${days[0]}T00:00`, tz),
      to: zonedLocalToUtc(`${addDaysYmd(days[0]!, 7)}T00:00`, tz),
    };
  }
  return {
    from: zonedLocalToUtc(`${ymd}T00:00`, tz),
    to: zonedLocalToUtc(`${addDaysYmd(ymd, 30)}T00:00`, tz),
  };
}

const RECURRENCE_OPTIONS: { value: RecurrenceFrequency; key: MessageKey }[] = [
  { value: "NONE", key: "calendar.recurrenceNone" },
  { value: "DAILY", key: "calendar.recurrenceDaily" },
  { value: "WEEKLY", key: "calendar.recurrenceWeekly" },
  { value: "MONTHLY", key: "calendar.recurrenceMonthly" },
  { value: "YEARLY", key: "calendar.recurrenceYearly" },
];

export default function CalendarPage() {
  const qc = useQueryClient();
  const { t, dateLocale } = useI18n();
  const [view, setView] = useState<View>("month");
  const [anchor, setAnchor] = useState(() => new Date());
  const [activeEvent, setActiveEvent] = useState<CalendarEvent | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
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
  const eventList = events.data ?? [];

  const invalidate = () => void qc.invalidateQueries({ queryKey: ["calendar-events"] });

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

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.calendar.removeEvent(id),
    onSuccess: invalidate,
    onError: (err) => setActionError(err instanceof Error ? err.message : t("calendar.delete")),
  });

  const skipMut = useMutation({
    mutationFn: (e: CalendarEvent) =>
      api.calendar.setOccurrenceOverride(e.id, e.occurrenceStartAt ?? e.startAt, { cancelled: true }),
    onSuccess: invalidate,
    onError: (err) => setActionError(err instanceof Error ? err.message : t("calendar.skipOccurrence")),
  });

  const restoreMut = useMutation({
    mutationFn: (e: CalendarEvent) =>
      api.calendar.removeOccurrenceOverride(e.id, e.occurrenceStartAt ?? e.startAt),
    onSuccess: invalidate,
    onError: (err) => setActionError(err instanceof Error ? err.message : t("calendar.delete")),
  });

  const moveMut = useMutation({
    mutationFn: ({ event, startAt: nextStart, endAt: nextEnd }: { event: CalendarEvent; startAt: string; endAt: string }) =>
      event.recurrenceFreq !== "NONE"
        ? api.calendar.setOccurrenceOverride(event.id, event.occurrenceStartAt ?? event.startAt, {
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

  const shiftAnchor = (dir: 1 | -1) => {
    const next = new Date(anchor);
    if (view === "month") next.setMonth(next.getMonth() + dir);
    else if (view === "week") next.setDate(next.getDate() + 7 * dir);
    else next.setDate(next.getDate() + 30 * dir);
    setAnchor(next);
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
    "mt-1 h-9 w-full rounded-md border border-line bg-input px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong";
  const smallButtonClass =
    "shrink-0 rounded px-2 py-1 text-xs text-muted hover:text-accent-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong";

  const dayLabel = (ymd: string) =>
    new Intl.DateTimeFormat(dateLocale, { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(
      new Date(zonedLocalToUtc(`${ymd}T12:00`, tz)),
    );

  const anchorWeekDays = weekDaysOf(zonedYmd(anchor.toISOString(), tz));
  const rangeLabel =
    view === "month"
      ? new Intl.DateTimeFormat(dateLocale, { timeZone: tz, month: "long", year: "numeric" }).format(anchor)
      : view === "week"
        ? `${dayLabel(anchorWeekDays[0]!)} – ${dayLabel(anchorWeekDays[6]!)}`
        : dayLabel(zonedYmd(anchor.toISOString(), tz));

  const weekDays = view === "week" ? anchorWeekDays : [];

  // Real month grid: Monday-first 6×7 cells around the anchor month.
  const anchorYmd = zonedYmd(anchor.toISOString(), tz);
  const monthCells = (() => {
    const [y, m] = parseYmd(anchorYmd);
    const first = `${y}-${pad(m)}-01`;
    const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
    const start = addDaysYmd(first, -lead);
    return Array.from({ length: 42 }, (_, i) => addDaysYmd(start, i));
  })();
  const todayYmd = zonedYmd(new Date().toISOString(), tz);
  // 2024-01-01 was a Monday — gives localized Mon→Sun weekday names.
  const weekdayHeads = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(dateLocale, { timeZone: tz, weekday: "short" }).format(
      new Date(zonedLocalToUtc(`${addDaysYmd("2024-01-01", i)}T12:00`, tz)),
    ),
  );

  const renderActions = (e: CalendarEvent) => {
    const recurring = e.recurrenceFreq !== "NONE";
    return (
      <div className="flex shrink-0 flex-col items-end gap-1">
        {recurring ? (
          <>
            <button
              type="button"
              onClick={() => skipMut.mutate(e)}
              disabled={skipMut.isPending || restoreMut.isPending}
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
              onClick={() => {
                if (window.confirm(`${t("calendar.deleteSeries")}: ${e.title}?`)) deleteMut.mutate(e.id);
              }}
              disabled={deleteMut.isPending}
              aria-label={`${t("calendar.deleteSeries")}: ${e.title}`}
              className={`${smallButtonClass} hover:text-bad`}
            >
              {t("calendar.deleteSeries")}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => deleteMut.mutate(e.id)}
            disabled={deleteMut.isPending}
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
      key={`${e.id}-${e.occurrenceStartAt ?? e.startAt}`}
      className="rounded-lg border border-line bg-card p-4 flex items-start justify-between gap-3"
    >
      <article>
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
          {(["month", "week", "agenda"] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`rounded-md px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong ${
                view === v ? "bg-btn text-btn-fg" : "border border-line text-muted hover:text-fg"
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
            {view === "week" ? t("calendar.eventsThisWeek") : t("calendar.eventsThisMonth")}: {eventList.length}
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
                        <span
                          aria-hidden
                          className={cn(
                            "text-xs font-mono tabular-nums",
                            isToday
                              ? "flex h-6 w-6 items-center justify-center rounded-full bg-btn font-semibold text-btn-fg"
                              : inMonth
                                ? "font-medium text-fg"
                                : "text-muted",
                          )}
                        >
                          {Number(day.slice(8))}
                        </span>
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

    </div>
  );
}
