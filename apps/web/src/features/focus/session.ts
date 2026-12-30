import type { TimeEntry } from "@my-day/types";
import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Minutes offered as the length of a session; null runs until it is finished. The length is only a goal on the screen. */
export const GOALS = [25, 50, 90, null] as const;

interface FocusState {
  /**
   * When the session began, null when there is none. A pause ends the time entry and Continue starts another one,
   * so a session is every entry since this moment.
   */
  since: string | null;
  taskId: string;
  note: string;
  goal: number | null;
}

/** What the person chose for the session. The time itself is on the server, so a reload or a crash loses nothing. */
export const useFocusStore = create<FocusState>()(persist(() => ({ since: null, taskId: "", note: "", goal: 50 }) as FocusState, { name: "my-day:focus" }));

export const clearFocus = () => useFocusStore.setState({ since: null, taskId: "", note: "" });

export interface SessionNow {
  state: "idle" | "running" | "paused";
  running: TimeEntry | null;
  /** Milliseconds of the session without its pauses. */
  ms: number;
}

/**
 * Reads the session out of the time entries. A timer started elsewhere (another device, the old dashboard) counts as a
 * session of its own. A session that was paused before `today` is over: nobody wants yesterday's clock back.
 */
export function readSession(entries: readonly TimeEntry[], since: string | null, today: string, now: number): SessionNow {
  const running = entries.find((e) => !e.endedAt) ?? null;
  const started = running ? Date.parse(running.startedAt) : Infinity;
  const kept = since && (running || Date.parse(since) >= Date.parse(today)) ? Date.parse(since) : Infinity;
  const from = Math.min(started, kept);
  const mine = entries.filter((e) => Date.parse(e.startedAt) >= from);
  return {
    state: running ? "running" : mine.length > 0 ? "paused" : "idle",
    running,
    ms: mine.reduce((sum, e) => sum + Math.max(0, (e.endedAt ? Date.parse(e.endedAt) : now) - Date.parse(e.startedAt)), 0),
  };
}

/** 09:05, 1:04:32 */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  const rest = `${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
  return hours > 0 ? `${hours}:${rest}` : rest;
}
