import { ApiError } from "@my-day/api-client";
import type { Note } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ api: { notes: { get: vi.fn(), create: vi.fn(), update: vi.fn() } } }));
import { api } from "@/lib/api";
import { clearNotes, flushNotes, forgetNote, leaveNote, retryNote, saveNote, titleOf, unsavedNew, useDrafts, useNoteDraft, valuesOf } from "./drafts";

const m = api.notes as unknown as Record<"get" | "create" | "update", ReturnType<typeof vi.fn>>;
const note = (o: Partial<Note> = {}): Note => ({
  id: "n1", userId: "u", title: "Идеи", content: "первая\n", type: "NOTE", projectId: null, taskId: null, eventId: null, tagIds: [],
  createdAt: "2026-12-26T10:00:00.000Z", updatedAt: "2026-12-26T10:00:00.000Z", ...o,
} as Note);

/** A request that is answered when the test says so. */
function held() {
  let answer!: (note: Note) => void;
  let refuse!: (error: Error) => void;
  const promise = new Promise<Note>((resolve, reject) => ((answer = resolve), (refuse = reject)));
  return { promise, answer, refuse };
}
const pause = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));
const client = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><ToastProvider>{children}</ToastProvider></QueryClientProvider>;
const editor = (key: string, item: Note | null = null) => renderHook(({ item }) => useNoteDraft(key, item), { wrapper, initialProps: { item } });

beforeEach(() => {
  vi.useFakeTimers();
  m.create.mockReset().mockResolvedValue(note({ id: "n9", updatedAt: "2026-12-26T11:00:00.000Z" }));
  m.update.mockReset().mockResolvedValue(note({ updatedAt: "2026-12-26T11:00:00.000Z" }));
});
afterEach(() => {
  cleanup();
  clearNotes();
  vi.useRealTimers();
});

describe("a note saves itself", () => {
  it("once, after a pause, with only what changed and exactly as typed", async () => {
    const { result } = editor("n1", note());
    act(() => result.current.change({ content: "первая\nвторая" }));
    act(() => result.current.change({ content: "первая\nвторая\n " }));
    expect(result.current.state).toBe("waiting");
    expect(m.update).not.toHaveBeenCalled();
    await pause();
    expect(m.update.mock.calls).toEqual([["n1", { content: "первая\nвторая\n " }]]);
    expect(result.current.state).toBe("saved");
    // A space at the end of a title is not taken away while the person goes on typing.
    act(() => result.current.change({ title: "Идеи и " }));
    await pause();
    expect(m.update).toHaveBeenLastCalledWith("n1", { title: "Идеи и" });
    expect(result.current.values.title).toBe("Идеи и ");
  });

  it("sends nothing when the text is as it was", async () => {
    const { result } = editor("n1", note());
    act(() => result.current.change({ content: "x" }));
    act(() => result.current.change({ content: "первая\n" }));
    await pause();
    expect(m.update).not.toHaveBeenCalled();
    expect(result.current.state).toBe("saved");
  });

  it("with one request at a time, and what was typed meanwhile follows", async () => {
    const first = held();
    m.update.mockReturnValueOnce(first.promise);
    const { result } = editor("n1", note());
    act(() => result.current.change({ content: "a" }));
    await pause();
    act(() => result.current.change({ content: "ab" }));
    await pause();
    expect(m.update).toHaveBeenCalledTimes(1);
    await act(async () => first.answer(note({ content: "a", updatedAt: "2026-12-26T10:30:00.000Z" })));
    expect(result.current.values.content).toBe("ab");
    await pause();
    expect(m.update).toHaveBeenLastCalledWith("n1", { content: "ab" });
    expect(result.current.state).toBe("saved");
  });

  it("a new one is created once, however fast the person types", async () => {
    const created = held();
    m.create.mockReturnValueOnce(created.promise);
    const { result } = editor("new-1");
    act(() => result.current.change({ content: "Купить молоко\nи хлеб" }));
    await pause();
    // Without a title the first line is the title.
    expect(m.create.mock.calls).toEqual([[{ id: expect.any(String), title: "Купить молоко", content: "Купить молоко\nи хлеб" }]]);
    act(() => result.current.change({ title: "Покупки" }));
    await pause();
    expect(m.create).toHaveBeenCalledTimes(1);
    await act(async () => created.answer(note({ id: "n9" })));
    act(() => result.current.change({ title: "Покупки!" }));
    await pause();
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(m.update.mock.calls).toEqual([["n9", { title: "Покупки!" }]]);
  });

  it("an empty new note is not stored", async () => {
    const { result } = editor("new-2");
    act(() => result.current.change({ content: " \n" }));
    await pause();
    expect(m.create).not.toHaveBeenCalled();
    expect(result.current.state).toBe("saved");
  });
});

describe("nothing typed gets lost", () => {
  it("a failed save keeps the text, says so once and works on the next try", async () => {
    m.update.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
    const { result } = editor("n1", note());
    act(() => result.current.change({ content: "a" }));
    await pause();
    expect(result.current.state).toBe("failed");
    act(() => result.current.change({ content: "ab" }));
    await pause();
    expect(screen.getAllByText("Не удалось сохранить заметку")).toHaveLength(1);
    expect(result.current.values.content).toBe("ab");
    await act(() => saveNote("n1"));
    expect(m.update).toHaveBeenLastCalledWith("n1", { content: "ab" });
    expect(result.current.state).toBe("saved");
  });

  it("Retry shows that something happens, and says so again when it fails", async () => {
    const again = held();
    m.update.mockRejectedValueOnce(new Error("offline")).mockReturnValueOnce(again.promise);
    const { result } = editor("n1", note());
    act(() => result.current.change({ content: "a" }));
    await pause();
    await act(async () => retryNote("n1"));
    expect(result.current.state).toBe("saving");
    await act(async () => again.refuse(new Error("still offline")));
    expect(result.current.state).toBe("failed");
    expect(screen.getByText("still offline")).toBeTruthy();
  });

  it("text typed into a note that was deleted somewhere else becomes a note again", async () => {
    const gone = new ApiError(404, "NOT_FOUND", "Note not found");
    m.update.mockRejectedValueOnce(gone);
    m.get.mockRejectedValueOnce(gone);
    const { result } = editor("n1", note({ tagIds: ["home"] }));
    act(() => result.current.change({ content: "a" }));
    await pause();
    expect(m.create.mock.calls).toEqual([[{ title: "Идеи", content: "a", tagIds: ["home"] }]]);
    expect(result.current.state).toBe("saved");
    act(() => result.current.change({ content: "ab" }));
    await pause();
    expect(m.update).toHaveBeenLastCalledWith("n9", { content: "ab" });
  });

  it("but a missing project is an error like others", async () => {
    m.update.mockRejectedValueOnce(new ApiError(404, "NOT_FOUND", "Project not found"));
    m.get.mockResolvedValueOnce(note());
    const { result } = editor("n1", note());
    act(() => result.current.change({ projectId: "p1" }));
    await pause();
    expect(m.create).not.toHaveBeenCalled();
    expect(result.current.state).toBe("failed");
    // Deleting the note ends the matter: nothing tries to write it down again.
    act(() => forgetNote("n1"));
    window.dispatchEvent(new Event("online"));
    await pause();
    expect(m.update).toHaveBeenCalledTimes(1);
  });

  it("leaving saves at once; text that could not be saved is there on return", async () => {
    m.create.mockRejectedValue(new Error("offline"));
    const first = editor("new-3");
    act(() => first.result.current.change({ title: "Важно" }));
    first.unmount();
    await act(() => leaveNote("new-3"));
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(unsavedNew()).toBe("new-3");
    expect(editor("new-3").result.current.values.title).toBe("Важно");
    // The connection is back.
    m.create.mockResolvedValue(note({ id: "n9" }));
    window.dispatchEvent(new Event("online"));
    await pause(0);
    expect(unsavedNew()).toBeUndefined();
  });

  it("the browser asks before a window with unsaved text closes", async () => {
    const closing = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const { result } = editor("n1", note());
    expect(closing()).toBe(false);
    act(() => result.current.change({ content: "a" }));
    expect(closing()).toBe(true);
    await pause(0);
    expect(m.update).toHaveBeenCalledTimes(1);
    expect(closing()).toBe(false);
  });

  it("signing out saves first, then nothing stays behind", async () => {
    const { result } = editor("n1", note());
    act(() => result.current.change({ content: "a" }));
    await act(flushNotes);
    expect(m.update).toHaveBeenCalledTimes(1);
    act(clearNotes);
    expect(useDrafts.getState().drafts).toEqual({});
  });
});

describe("the window closes while a save is still on its way", () => {
  const close = () => {
    window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  };

  it("a new note goes out again with its last words, under the same id", async () => {
    const first = held();
    m.create.mockReturnValueOnce(first.promise);
    const { result } = editor("new-4");
    act(() => result.current.change({ title: "Поздняя мысль" }));
    await pause();
    act(() => result.current.change({ content: "последние слова" }));
    act(close);
    expect(m.create).toHaveBeenCalledTimes(2);
    const [one, two] = m.create.mock.calls.map(([sent]) => sent);
    expect(two).toMatchObject({ title: "Поздняя мысль", content: "последние слова" });
    // The server knows by the id that this is one note.
    expect(one.id).toMatch(/^c[a-z0-9]{20,31}$/);
    expect(two.id).toBe(one.id);
    // The browser gives up the first request when the page goes; the note keeps its id.
    await act(async () => first.refuse(new Error("Failed to fetch")));
    await act(() => saveNote("new-4"));
    expect(new Set(m.create.mock.calls.map(([sent]) => sent.id)).size).toBe(1);
  });

  it("a known note sends its last words too", async () => {
    const first = held();
    m.update.mockReturnValueOnce(first.promise);
    const { result } = editor("n1", note());
    act(() => result.current.change({ content: "a" }));
    await pause();
    act(() => result.current.change({ content: "ab" }));
    act(close);
    expect(m.update.mock.calls).toEqual([["n1", { content: "a" }], ["n1", { content: "ab" }]]);
    // The person stays after all: everything goes on as usual.
    await act(async () => first.answer(note({ content: "a", updatedAt: "2026-12-26T10:30:00.000Z" })));
    await pause();
    expect(result.current.state).toBe("saved");
    expect(result.current.values.content).toBe("ab");
  });

  it("nothing goes out twice when nothing was typed since", async () => {
    const first = held();
    m.update.mockReturnValueOnce(first.promise);
    const { result } = editor("n1", note());
    act(() => result.current.change({ content: "a" }));
    await pause();
    act(close);
    act(close);
    expect(m.update).toHaveBeenCalledTimes(1);
    await act(async () => first.answer(note({ content: "a" })));
  });
});

it("shows newer text from another device, but never an older answer", async () => {
  const { result, rerender } = editor("n1", note());
  act(() => result.current.change({ content: "mine" }));
  await pause();
  rerender({ item: note({ content: "old", updatedAt: "2026-12-26T10:59:00.000Z" }) });
  expect(result.current.values.content).toBe("mine");
  rerender({ item: note({ content: "from the phone", updatedAt: "2026-12-26T12:00:00.000Z" }) });
  expect(result.current.values.content).toBe("from the phone");
  // Going on from there does not send the other device's text back as a change.
  act(() => result.current.change({ title: "Новое" }));
  await pause();
  expect(m.update).toHaveBeenLastCalledWith("n1", { title: "Новое" });
});

it("names a note by its first line that is not empty", () => {
  expect(titleOf(valuesOf(null, { content: "\n  Список \nмолоко" }))).toBe("Список");
  expect(titleOf(valuesOf(null, { title: "  A ", content: "B" }))).toBe("A");
  expect(titleOf(valuesOf())).toBe("");
});
