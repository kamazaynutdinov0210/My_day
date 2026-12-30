"use client";

import { ApiError } from "@my-day/api-client";
import type { Note, UpdateNoteInput } from "@my-day/types";
import { useToast } from "@my-day/ui";
import { useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api } from "@/lib/api";
import { getDesktopBridge } from "@/lib/desktop";
import { useI18n } from "@/lib/i18n";
import { keepNote } from "./queries";

/**
 * Notes save themselves. What is typed lives here and not in the page, so a look at another note or page, a slow
 * connection or a failed request loses nothing: the text waits here until the server has it.
 */

/** Time without typing after which the text is saved. */
const PAUSE_MS = 900;
export const TITLE_MAX = 200;

export interface NoteValues {
  title: string;
  content: string;
  tagIds: string[];
  /** "" is no link. */
  projectId: string;
  taskId: string;
}

export type SaveState = "saved" | "waiting" | "saving" | "failed";

interface Draft {
  /** `null` until the server knows the note. */
  id: string | null;
  /** The id a new note is stored under. It is chosen here, so that sending the note twice does not make two of it. */
  newId: string;
  values: NoteValues;
  /** What the server has, and since when. */
  saved: NoteValues;
  updatedAt: string;
  state: SaveState;
}

interface Hooks {
  saved: (note: Note) => void;
  failed: (error: Error) => void;
}

/** Drafts by note id. A new note goes by its own key until it is saved; `ids` then leads from that key to the note. */
export const useDrafts = create<{ drafts: Record<string, Draft>; ids: Record<string, string> }>(() => ({ drafts: {}, ids: {} }));
const timers = new Map<string, number>();
const running = new Map<string, Promise<void>>();
/** What went out last, by note. */
const sentLast = new Map<string, NoteValues>();
const hooksOf = new Map<string, Hooks>();

let count = 0;
export const newNoteKey = () => `new-${++count}`;
/** An id like the server's own ones: "c" and 24 letters or digits. */
const makeId = () => "c" + Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => (byte % 36).toString(36)).join("");
export const noteIdOf = (key: string, ids: Record<string, string>): string | null => ids[key] ?? (key.startsWith("new-") ? null : key);

export const valuesOf = (note?: Note | null, start?: Partial<NoteValues>): NoteValues => ({
  title: note?.title ?? "",
  content: note?.content ?? "",
  tagIds: note?.tagIds ?? [],
  projectId: note?.projectId ?? "",
  taskId: note?.taskId ?? "",
  ...start,
});

/** A note without a title goes by its first line. */
export const titleOf = ({ title, content }: Pick<NoteValues, "title" | "content">): string =>
  title.trim() || (content.split("\n").find((line) => line.trim())?.trim().slice(0, TITLE_MAX) ?? "");

const plain = (tagIds: string[]) => [...tagIds].sort().join();

/** Only what differs. The text is stored exactly as it was typed. */
export function changesOf(values: NoteValues, saved: NoteValues): UpdateNoteInput {
  const title = titleOf(values);
  return {
    ...(title && title !== titleOf(saved) && { title }),
    ...(values.content !== saved.content && { content: values.content }),
    ...(plain(values.tagIds) !== plain(saved.tagIds) && { tagIds: values.tagIds }),
    ...(values.projectId !== saved.projectId && { projectId: values.projectId || null }),
    ...(values.taskId !== saved.taskId && { taskId: values.taskId || null }),
  };
}

const all = () => useDrafts.getState().drafts;
const placeOf = (key: string) => useDrafts.getState().ids[key] ?? key;
const put = (key: string, draft: Draft) => useDrafts.setState(({ drafts }) => ({ drafts: { ...drafts, [key]: draft } }));
const without = (drafts: Record<string, Draft>, key: string) => Object.fromEntries(Object.entries(drafts).filter(([other]) => other !== key));

function later(key: string) {
  window.clearTimeout(timers.get(key));
  timers.set(key, window.setTimeout(() => void saveNote(key), PAUSE_MS));
}

const isGone = (error: unknown) => error instanceof ApiError && error.status === 404;

/** A note that was deleted somewhere else while it was open here is written down again, with everything in it. */
async function write({ id, newId }: Pick<Draft, "id" | "newId">, changes: UpdateNoteInput, { content, tagIds, projectId, taskId, ...values }: NoteValues): Promise<Note> {
  if (id) {
    try {
      return await api.notes.update(id, changes);
    } catch (error) {
      // The missing thing can also be a tag, a project or a task.
      if (!isGone(error) || !(await api.notes.get(id).then(() => false, isGone))) throw error;
    }
  }
  return api.notes.create({
    ...(!id && { id: newId }),
    title: titleOf({ ...values, content }),
    content,
    ...(tagIds.length > 0 && { tagIds }),
    ...(projectId && { projectId }),
    ...(taskId && { taskId }),
  });
}

async function send(key: string) {
  const draft = all()[key];
  if (!draft || draft.state === "saved") return;
  const { id, values: sent } = draft;
  const changes = changesOf(sent, draft.saved);
  // Everything is as it was, or a new note is still empty.
  if (id ? Object.keys(changes).length === 0 : !titleOf(sent)) return put(key, { ...draft, state: "saved" });
  const again = draft.state === "failed";
  if (!again) put(key, { ...draft, state: "saving" });
  sentLast.set(key, sent);
  try {
    const note = await write(draft, changes, sent);
    const { values } = all()[key] ?? draft;
    const typedOn = values !== sent;
    useDrafts.setState(({ drafts, ids }) => ({
      drafts: { ...without(drafts, key), [note.id]: { id: note.id, newId: draft.newId, values, saved: sent, updatedAt: note.updatedAt, state: typedOn ? "waiting" : "saved" } },
      ids: note.id === key ? ids : { ...ids, [key]: note.id },
    }));
    const hooks = hooksOf.get(key);
    hooks?.saved(note);
    if (hooks) hooksOf.set(note.id, hooks);
    if (typedOn) later(note.id);
  } catch (error) {
    put(key, { ...(all()[key] ?? draft), state: "failed" });
    if (!again) hooksOf.get(key)?.failed(error as Error);
  }
}

/** Saves now. One request at a time per note: what is typed meanwhile follows when the running one is back. */
export function saveNote(key: string): Promise<void> {
  const place = placeOf(key);
  window.clearTimeout(timers.get(place));
  let run = running.get(place);
  if (!run) {
    run = send(place).finally(() => running.delete(place));
    running.set(place, run);
  }
  return run;
}

/** "Retry": like a first try, so the person sees that something happens. */
export function retryNote(key: string) {
  const place = placeOf(key);
  const draft = all()[place];
  if (draft) put(place, { ...draft, state: "waiting" });
  void saveNote(place);
}

function edit(key: string, note: Note | null | undefined, values: NoteValues, hooks: Hooks) {
  const place = placeOf(key);
  const old = all()[place];
  const base = old && !isNewer(note, old) ? old : { id: note?.id ?? null, newId: makeId(), saved: valuesOf(note), updatedAt: note?.updatedAt ?? "", state: "waiting" as const };
  put(place, { ...base, values, state: base.state === "failed" ? "failed" : "waiting" });
  hooksOf.set(place, hooks);
  later(place);
}

/** The note was changed somewhere else after it was saved here. */
const isNewer = (note: Note | null | undefined, draft: Draft) => draft.state === "saved" && note != null && note.updatedAt > draft.updatedAt;

/** What stands in the editor of a note, and how to change it. `start` fills a new one. */
export function useNoteDraft(key: string, note: Note | null | undefined, start?: Partial<NoteValues>) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const draft = useDrafts((s) => s.drafts[s.ids[key] ?? key]);
  const values = draft && !isNewer(note, draft) ? draft.values : valuesOf(note, note ? undefined : start);
  return {
    values,
    state: draft?.state ?? "saved",
    change: (patch: Partial<NoteValues>) =>
      edit(key, note, { ...values, ...patch }, {
        saved: (saved) => keepNote(qc, saved),
        failed: (error) => toast(t("notes.saveFailed"), { tone: "error", description: error.message }),
      }),
  };
}

/** Lets go of the text: the server has it, or the note was deleted. */
export function forgetNote(key: string) {
  const place = placeOf(key);
  window.clearTimeout(timers.get(place));
  useDrafts.setState(({ drafts }) => ({ drafts: without(drafts, place) }));
}

/** The editor closes. */
export async function leaveNote(key: string) {
  await saveNote(key);
  if (all()[placeOf(key)]?.state === "saved") forgetNote(key);
}

/** A new note that could not be saved, so "New note" can bring its text back. */
export const unsavedNew = () => Object.keys(all()).find((key) => all()[key]!.id === null && all()[key]!.state === "failed");

const waiting = () => Object.keys(all()).filter((key) => all()[key]!.state !== "saved");
const saveAll = () => waiting().map((key) => saveNote(key));

/**
 * The page may be gone in a moment, so nothing can wait for a request that is still running: what was typed since goes
 * out next to it. Should the page stay after all, the usual saving goes on and sends it once more, which does no harm.
 */
function saveNow() {
  const keys = waiting();
  for (const key of keys) {
    const draft = all()[key]!;
    if (!running.has(key)) void saveNote(key);
    else if (sentLast.get(key) !== draft.values && titleOf(draft.values)) {
      sentLast.set(key, draft.values);
      write(draft, changesOf(draft.values, draft.saved), draft.values).catch(() => undefined);
    }
  }
  return keys.length > 0;
}

/** Before signing out: everything is saved, and the next person finds nothing here. */
export async function flushNotes() {
  await Promise.all(saveAll());
  await Promise.all(saveAll());
}
export function clearNotes() {
  timers.forEach((timer) => window.clearTimeout(timer));
  sentLast.clear();
  useDrafts.setState({ drafts: {}, ids: {} });
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (e) => {
    const unsaved = saveNow();
    // The browser asks before it drops text. The desktop window would not close at all, so there it only saves.
    if (unsaved && !getDesktopBridge()) e.preventDefault();
  });
  window.addEventListener("online", saveAll);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) saveNow();
  });
}
