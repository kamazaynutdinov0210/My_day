import type { CalendarEvent, Task } from "@my-day/types";
import { closestCenter, pointerWithin, type Active, type CollisionDetection, type KeyboardCoordinateGetter, type Over } from "@dnd-kit/core";
import { minutesOfDay, zonedLocalToUtc } from "@/lib/time";
import { pad } from "./range";

/** What is being dragged: an event, or a task that is to get its time in the calendar. */
export type Held = { event: CalendarEvent; task?: undefined } | { task: Task; event?: undefined };

/** Where it would land. A month has no hours: `minute` is null there. */
export interface Slot {
  day: string;
  minute: number | null;
  length: number;
}

/** Dragging snaps to a quarter of an hour. */
const STEP = 15;
const DAY_MINUTES = 1440;
/** A task without an estimate gets an hour. */
const HOUR_MINUTES = 60;

export const taskLength = (task: Task) => task.estimatedDuration || HOUR_MINUTES;
const lengthOf = ({ event, task }: Held) => (task ? taskLength(task) : (Date.parse(event.endAt) - Date.parse(event.startAt)) / 60_000);

/** `hour` is the height of an hour in pixels, null for a month. */
export function landing(active: Active, over: Over | null, tz: string, hour: number | null): Slot | null {
  const held = active.data.current as Held | undefined;
  const day = over?.data.current?.day as string | undefined;
  const top = active.rect.current.translated?.top;
  if (!held || !over || !day || top === undefined) return null;
  const length = lengthOf(held);
  if (hour === null) return { day, minute: null, length };
  const at = ((top - over.rect.top) / hour) * 60;
  // An event keeps its odd minutes: 9:10 moves on to 9:25. A task starts on a quarter.
  const from = held.event ? minutesOfDay(held.event.startAt, tz) : 0;
  const minute = from + Math.round((at - from) / STEP) * STEP;
  // It stays inside the day, except for an event that already runs past midnight.
  const latest = Math.max(DAY_MINUTES - length, from, 0);
  return { day, length, minute: Math.min(Math.max(minute, 0), latest) };
}

/** Start and end of something `length` minutes long, from wall-clock time to instants. */
export function timesOf(day: string, minute: number, length: number, tz: string): { startAt: string; endAt: string } {
  const startAt = zonedLocalToUtc(`${day}T${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`, tz);
  return { startAt, endAt: new Date(Date.parse(startAt) + length * 60_000).toISOString() };
}

/** The day under the pointer, or for the arrow keys the nearest one. Hours that are scrolled out of `visible` do not count. */
export const dayUnder =
  (visible: () => DOMRect | undefined): CollisionDetection =>
  (args) => {
    const at = args.pointerCoordinates;
    if (!at) return closestCenter(args);
    const box = visible();
    if (box && (at.y < box.top || at.y > box.bottom || at.x < box.left || at.x > box.right)) return [];
    return pointerWithin(args);
  };

/** Arrow keys carry an event to the next day, and up or down by a quarter of an hour (in a month: by a week). */
export const arrowStep =
  (hour: number | null): KeyboardCoordinateGetter =>
  (e, { currentCoordinates: at, context }) => {
    const day = context.over?.rect;
    if (!day) return;
    const down = hour === null ? day.height : (hour * STEP) / 60;
    if (e.code === "ArrowLeft") return { ...at, x: at.x - day.width };
    if (e.code === "ArrowRight") return { ...at, x: at.x + day.width };
    if (e.code === "ArrowUp") return { ...at, y: at.y - down };
    if (e.code === "ArrowDown") return { ...at, y: at.y + down };
  };
