"use client";

import type { CalendarEvent, Task } from "@my-day/types";
import { Button, Card, Segmented, StateMessage, cn, useToast } from "@my-day/ui";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragMoveEvent,
} from "@dnd-kit/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AddButton } from "@/components/add-button";
import { ChipSelect } from "@/components/chip-select";
import { PageHead, pageTitleClass } from "@/components/page-head";
import { Roll } from "@/components/roll";
import { RowsSkeleton } from "@/components/rows-skeleton";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { FALLBACK_TIMEZONE, formatDay, formatTimeRange, minutesOfDay, zonedLocalToUtc, zonedYmd } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";
import { useMedia } from "@/lib/use-media";
import { useNow } from "@/lib/use-now";
import { useRequest } from "@/lib/use-request";
import { useMe } from "@/lib/use-session";
import { useSwipe } from "@/lib/use-swipe";
import { readChoice, saveChoice } from "@/stores/ui";
import { blockTint } from "./components/event-block";
import { EventList } from "./components/event-list";
import { HourGrid, type Landing } from "./components/hour-grid";
import { MonthGrid } from "./components/month-grid";
import { MonthPicker } from "./components/month-picker";
import { HeldTask, ReservePane } from "./components/reserve-pane";
import { WeekStrip } from "./components/week-strip";
import { arrowStep, dayUnder, landing, taskLength, timesOf, type Held, type Slot } from "./drag";
import { EventDialog, type EventDraft } from "./event-form";
import { CALENDAR_REFRESH, VIEW_KEY, blockKey, eventKey, eventTitle, isSeries, occurrenceOf, viewTitle } from "./labels";
import { CALENDAR_VIEWS, addDaysYmd, eventsByDay, inMonthOf, listDays, monthGridDays, rangeFor, shiftYmd, weekDaysOf, type CalendarView } from "./range";

const VIEW_STORE = "my-day:calendar-view";
const isView = (value: string | null): value is CalendarView => CALENDAR_VIEWS.some((view) => view === value);

type Times = Pick<CalendarEvent, "startAt" | "endAt">;

// A mouse has to move a little and a finger has to rest first, so clicks and scrolling stay what they are.
const MOUSE = { activationConstraint: { distance: 5 } };
const TOUCH = { activationConstraint: { delay: 220, tolerance: 8 } };
/** Enter opens an event, so only Space picks it up. */
const KEYS = { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] };

export function CalendarPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t, dateLocale } = useI18n();
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const now = useNow();
  const today = zonedYmd(now.toISOString(), tz);
  const phone = useMedia("(max-width: 767px)");
  const roomy = useMedia("(min-width: 1180px)");
  const still = useMedia("(prefers-reduced-motion: reduce)");

  const [chosenView, setChosenView] = useState(() => readChoice(VIEW_STORE));
  const view: CalendarView = isView(chosenView) ? chosenView : phone ? "day" : "week";
  // `null` is today, also after midnight.
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? today;
  const [turn, setTurn] = useState(0);
  const [editing, setEditing] = useState<CalendarEvent | EventDraft | null>(null);

  const goTo = (next: string, nextView: CalendarView = view) => {
    setTurn(next === day ? 0 : next > day ? 1 : -1);
    setPicked(next === today ? null : next);
    if (nextView === view) return;
    setChosenView(nextView);
    saveChoice(VIEW_STORE, nextView);
  };
  // On a phone the days are next to each other in the strip, so the arrows turn the week.
  const step = (dir: 1 | -1) => goTo(shiftYmd(phone && view === "day" ? "week" : view, day, dir));
  const swipeDay = useSwipe((dir) => goTo(addDaysYmd(day, dir)));

  /* ── Events ── */
  const range = rangeFor(view, zonedLocalToUtc(`${day}T12:00`, tz), tz);
  const events = useQuery({ queryKey: ["calendar-events", range.from, range.to], queryFn: () => api.calendar.events(range) });
  const deletedIds = useDeletedIds();
  // Where events were just dropped, until the server's list says the same.
  const [moves, setMoves] = useState<Record<string, Times>>({});
  const list = (events.data ?? []).filter((e) => !deletedIds.has(e.id) && !deletedIds.has(eventKey(e))).map((e) => ({ ...e, ...moves[blockKey(e)] }));

  const refresh = () => Promise.all(CALENDAR_REFRESH.map((queryKey) => qc.invalidateQueries({ queryKey })));
  const failed = (e: unknown) => toast(t("calendar.saveFailed"), { tone: "error", description: e instanceof Error ? e.message : undefined });
  const inWords = ({ startAt, endAt }: Times) => `${formatDay(zonedYmd(startAt, tz), dateLocale)}, ${formatTimeRange(startAt, endAt, tz, dateLocale)}`;

  const move = async (event: CalendarEvent, times: Times, back = false) => {
    const key = blockKey(event);
    setMoves((all) => ({ ...all, [key]: times }));
    try {
      if (!isSeries(event)) await api.calendar.updateEvent(event.id, times);
      else if (back && !event.isOverride) await api.calendar.removeOccurrenceOverride(event.id, occurrenceOf(event));
      else await api.calendar.setOccurrenceOverride(event.id, occurrenceOf(event), times);
      if (!back) {
        const { startAt, endAt } = event;
        toast(t("calendar.eventMoved"), { description: inWords(times), action: { label: t("common.undo"), onClick: () => void move(event, { startAt, endAt }, true) } });
      }
    } catch (e) {
      failed(e);
    }
    await refresh();
    // Unless it was dropped somewhere else in the meantime.
    setMoves((all) => Object.fromEntries(Object.entries(all).filter(([k, v]) => k !== key || v !== times)));
  };

  /* ── A task gets its time ── */
  const [reserving, setReserving] = useState<Landing | null>(null);
  const reserve = async (task: Task, slot: Landing, times: Times) => {
    setReserving(slot);
    try {
      const created = await api.calendar.createEvent({
        title: slot.title,
        ...times,
        timezone: tz,
        category: slot.category,
        ...(task.projectId ? { projectId: task.projectId } : {}),
      });
      toast(t("calendar.reserved"), {
        description: inWords(times),
        action: { label: t("common.undo"), onClick: () => void api.calendar.removeEvent(created.id).catch(failed).then(refresh) },
      });
    } catch (e) {
      failed(e);
    }
    await refresh();
    setReserving(null);
  };

  /** A new event starts at the next full hour today, and at nine on another day. */
  const draftOn = (on: string, minute?: number, length = 60) =>
    timesOf(on, minute ?? (on === today ? Math.floor(minutesOfDay(now.toISOString(), tz) / 60 + 1) * 60 : 9 * 60), length, tz);
  const draftFor = (task: Task, on: string): EventDraft => ({
    ...draftOn(on, undefined, taskLength(task)),
    title: eventTitle(task),
    category: "FOCUS",
    projectId: task.projectId ?? undefined,
  });

  /* ── Dragging ── */
  const hour = view === "month" ? null : phone ? 56 : 48;
  const scroller = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const underPointer = useMemo(() => dayUnder(() => scroller.current?.getBoundingClientRect()), []);
  const keyboard = useMemo(() => ({ keyboardCodes: KEYS, coordinateGetter: arrowStep(hour) }), [hour]);
  const sensors = useSensors(useSensor(MouseSensor, MOUSE), useSensor(TouchSensor, TOUCH), useSensor(KeyboardSensor, keyboard));

  useEffect(() => {
    if (!held) return;
    document.documentElement.dataset.dragging = "";
    return () => {
      delete document.documentElement.dataset.dragging;
    };
  }, [held]);

  const follow = ({ active, over }: DragMoveEvent) => {
    const next = landing(active, over, tz, hour);
    setSlot((last) => (last?.day === next?.day && last?.minute === next?.minute ? last : next));
  };
  const letGo = () => {
    setHeld(null);
    setSlot(null);
  };
  const drop = ({ active, over }: DragEndEvent) => {
    letGo();
    const what = active.data.current as Held | undefined;
    const at = landing(active, over, tz, hour);
    if (!what || !at) return;
    if (what.task) {
      if (at.minute === null) return setEditing(draftFor(what.task, at.day));
      void reserve(what.task, { ...at, title: eventTitle(what.task), category: "FOCUS" }, timesOf(at.day, at.minute, at.length, tz));
      return;
    }
    // In a month only the day changes; the time stays.
    const times = timesOf(at.day, at.minute ?? minutesOfDay(what.event.startAt, tz), at.length, tz);
    if (times.startAt !== what.event.startAt) void move(what.event, times);
  };

  const say = ({ active, over }: Pick<DragMoveEvent, "active" | "over">) => {
    const what = active.data.current as Held | undefined;
    const at = landing(active, over, tz, hour);
    if (!what || !at) return undefined;
    return `${(what.event ?? what.task).title}: ${at.minute === null ? formatDay(at.day, dateLocale) : inWords(timesOf(at.day, at.minute, at.length, tz))}`;
  };
  // The note that follows ("Event moved") is spoken by itself.
  const announcements: Announcements = { onDragStart: say, onDragMove: say, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: ({ active }) => active.data.current?.event?.title };

  const landsAt: Landing | null = held && slot ? { ...slot, title: (held.event ?? held.task).title, category: held.event?.category ?? "FOCUS" } : reserving;

  /* ── Opened from another page ── */
  /** Scrolls the hours so that this moment can be seen. */
  const reveal = (iso: string) => {
    const box = scroller.current;
    if (!box || hour === null) return;
    const top = (minutesOfDay(iso, tz) / 60) * hour;
    if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 2 * hour) box.scrollTo({ top: top - box.clientHeight / 3, behavior: still ? "auto" : "smooth" });
  };
  const [wanted, setWanted] = useState<{ id: string; at?: string } | null>(null);
  useRequest("/calendar", ({ open, at, title }) => {
    if (open === "new") return setEditing({ ...draftOn(day), typed: title });
    if (at) goTo(zonedYmd(at, tz));
    setWanted({ id: open, at });
  });
  useEffect(() => {
    if (!wanted || !events.data) return;
    setWanted(null);
    const found = list.filter((e) => e.id === wanted.id);
    const event = found.find((e) => occurrenceOf(e) === wanted.at) ?? found[0];
    if (!event) return;
    reveal(event.startAt);
    setEditing(event);
  }, [wanted, events.data]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Names ── */
  const days = useMemo(() => (view === "day" ? [day] : view === "week" ? weekDaysOf(day) : view === "month" ? monthGridDays(day) : listDays(day)), [view, day]);
  const title = viewTitle({ view, day, days, today, locale: dateLocale, short: phone });

  const byDay = eventsByDay(list, view === "day" ? weekDaysOf(day) : days, tz);
  const count = view === "month" ? list.filter(inMonthOf(day, tz)).length : view === "day" ? byDay.get(day)!.length : list.length;
  const spoken = view === "month" ? `${t("calendar.eventsThisMonth")}: ${count}` : view === "week" ? `${t("calendar.eventsThisWeek")}: ${count}` : t("calendar.count", { count });

  const views = CALENDAR_VIEWS.map((value) => ({ value, label: t(VIEW_KEY[value]) }));
  const pickView = (value: string) => isView(value) && goTo(day, value);
  const hours = view === "day" || (view === "week" && !phone);
  const heading = (
    <>
      <span className="sr-only">{t("calendar.title")}: </span>
      <Roll>{title}</Roll>
    </>
  );
  const arrows = (
    <>
      <Button variant="ghost" size="icon" aria-label={t("calendar.prev")} onClick={() => step(-1)}>
        <ChevronLeft className="h-5 w-5 md:h-[18px] md:w-[18px]" aria-hidden />
      </Button>
      <Button variant="ghost" size="icon" aria-label={t("calendar.next")} onClick={() => step(1)}>
        <ChevronRight className="h-5 w-5 md:h-[18px] md:w-[18px]" aria-hidden />
      </Button>
    </>
  );

  const failure = events.isError && (
    <Card className="mb-3 py-1 md:py-1">
      <StateMessage
        tone="error"
        title={t("calendar.loadFailed")}
        hint={events.error.message}
        action={
          <Button variant="outline" size="sm" onClick={() => events.refetch()}>
            {t("common.retry")}
          </Button>
        }
      />
    </Card>
  );

  const eventList = (shown: string[], empty: boolean, headings = true) => {
    const filled = shown.map((d) => ({ day: d, events: byDay.get(d) ?? [] })).filter((d) => empty || d.events.length > 0);
    if (events.isPending) return <RowsSkeleton />;
    if (filled.length === 0) return <StateMessage title={t("calendar.agendaEmpty")} />;
    return <EventList key={shown[0]} days={filled} tz={tz} now={now} headings={headings} onOpen={setEditing} />;
  };

  const hourGrid = (
    <HourGrid
      days={days}
      events={list}
      tz={tz}
      now={now}
      hour={hour ?? 0}
      phone={phone}
      loaded={events.isSuccess}
      turn={turn}
      landing={landsAt}
      scroller={scroller}
      onOpen={setEditing}
      onOpenDay={(d) => goTo(d, "day")}
      onEmpty={(d, minute) => setEditing(draftOn(d, minute))}
    />
  );

  const body = phone ? (
    view === "day" ? (
      <>
        <WeekStrip days={weekDaysOf(day)} value={day} today={today} countOf={(d) => byDay.get(d)?.length ?? 0} onPick={goTo} onTurn={step} />
        <div className="mt-1.5 flex min-h-0 flex-1 flex-col" {...swipeDay}>
          {hourGrid}
        </div>
      </>
    ) : view === "month" ? (
      <>
        <MonthPicker days={days} value={day} today={today} events={byDay} onPick={goTo} onTurn={step} />
        <Card className="mt-3 pb-1.5">{eventList([day], true)}</Card>
      </>
    ) : (
      <Card className="pb-1.5 pt-1">{eventList(days, view === "week")}</Card>
    )
  ) : hours ? (
    <div className="flex h-[max(420px,calc(100dvh-148px))] min-w-0 flex-col">{hourGrid}</div>
  ) : view === "month" ? (
    <MonthGrid
      days={days}
      month={day.slice(0, 7)}
      today={today}
      events={byDay}
      tz={tz}
      turn={turn}
      title={title}
      onOpen={setEditing}
      onOpenWeek={(d) => goTo(d, "week")}
      onOpenDay={(d) => goTo(d, "day")}
      onEmpty={(d) => setEditing(draftOn(d))}
    />
  ) : (
    <Card className="self-start pb-2 pt-1.5 md:pb-2 md:pt-1.5">{eventList(days, false)}</Card>
  );

  return (
    // On a phone the hours reach down behind the menu and scroll by themselves.
    <div className={cn(phone && view === "day" && "-mb-[calc(var(--dock)+1.75rem)] flex h-[calc(100dvh-env(safe-area-inset-top,0px)-0.75rem)] flex-col")}>
      {phone ? (
        <div data-rise className="mb-2 flex min-h-11 shrink-0 items-center">
          <div className="relative mr-auto flex min-w-0 items-center gap-1 rounded-md has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-strong">
            <h1 className={cn(pageTitleClass, "truncate")}>{heading}</h1>
            <ChevronDown className="mt-1 h-[18px] w-[18px] shrink-0 text-fg-2" strokeWidth={2.2} aria-hidden />
            <select aria-label={t("calendar.viewLabel")} value={view} onChange={(e) => pickView(e.target.value)} className="absolute -inset-y-1.5 inset-x-0 w-full cursor-pointer appearance-none bg-card text-base text-fg opacity-0">
              {views.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          {arrows}
          {day !== today && (
            <Button variant="secondary" className="ml-1 px-4" onClick={() => goTo(today)}>
              {t("calendar.today")}
            </Button>
          )}
        </div>
      ) : (
        <PageHead title={heading}>
          <div className="ml-auto flex items-center gap-1">
            {arrows}
            <Button variant="outline" onClick={() => goTo(today)}>
              {t("calendar.today")}
            </Button>
          </div>
          {roomy ? <Segmented label={t("calendar.viewLabel")} options={views} value={view} onChange={pickView} /> : <ChipSelect label={t("calendar.viewLabel")} options={views} value={view} onChange={pickView} />}
          <AddButton label={t("calendar.newEvent")} onClick={() => setEditing(draftOn(day))} />
        </PageHead>
      )}
      <p aria-live="polite" className="sr-only">
        {events.data && `${title}. ${spoken}`}
      </p>
      {failure}

      <DndContext
        sensors={sensors}
        collisionDetection={underPointer}
        accessibility={{ announcements, screenReaderInstructions: { draggable: t("calendar.dragHelp") } }}
        onDragStart={({ active }) => setHeld((active.data.current as Held | undefined) ?? null)}
        onDragMove={follow}
        onDragEnd={drop}
        onDragCancel={letGo}
      >
        {roomy && view !== "agenda" ? (
          <div className="grid grid-cols-[minmax(0,1fr)_250px] gap-4">
            {body}
            <ReservePane taken={new Set(list.map((e) => e.title))} tz={tz} onPick={(task) => setEditing(draftFor(task, day))} />
          </div>
        ) : (
          body
        )}
        {/* Over the hours the block itself shows where it lands, so the copy at the pointer steps aside. */}
        <DragOverlay dropAnimation={null} className={cn(slot && hour !== null && "invisible")}>
          {held?.task && <HeldTask task={held.task} tz={tz} />}
          {held?.event && (
            <div className="event-block h-full overflow-hidden px-2 py-1 text-xs leading-4 shadow-pop" style={blockTint(held.event)}>
              <span className="line-clamp-2 font-medium">{held.event.title}</span>
            </div>
          )}
        </DragOverlay>
      </DndContext>

      <EventDialog
        target={editing}
        tz={tz}
        onClose={() => setEditing(null)}
        onCreated={(event) => {
          const on = zonedYmd(event.startAt, tz);
          if (!days.includes(on)) goTo(on);
          reveal(event.startAt);
        }}
      />
    </div>
  );
}
