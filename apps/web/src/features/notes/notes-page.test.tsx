import { ApiError } from "@my-day/api-client";
import type { Note } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/api", () => ({
  api: {
    auth: { me: vi.fn() },
    notes: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
    tags: { list: vi.fn(), create: vi.fn() },
    projects: { list: vi.fn(), get: vi.fn() },
    tasks: { list: vi.fn(), get: vi.fn() },
  },
}));
import { api } from "@/lib/api";
import { useUi } from "@/stores/ui";
import { clearNotes } from "./drafts";
import { NotesPage } from "./notes-page";

type Mocks<K extends string> = Record<K, ReturnType<typeof vi.fn>>;
const m = api.notes as unknown as Mocks<"list" | "get" | "create" | "update" | "remove">;
const other = { tags: api.tags, projects: api.projects, tasks: api.tasks } as unknown as { tags: Mocks<"list">; projects: Mocks<"list" | "get">; tasks: Mocks<"list" | "get"> };

const note = (o: Partial<Note> = {}): Note => ({
  id: "n1", userId: "u1", title: "Идеи", content: "первая\n", type: "NOTE", projectId: null, taskId: null, eventId: null, tagIds: [],
  createdAt: "2026-12-20T10:00:00.000Z", updatedAt: "2026-12-25T10:00:00.000Z", ...o,
});
const second = note({ id: "n2", title: "Поездка", content: "билеты", tagIds: ["home"], updatedAt: "2026-12-23T10:00:00.000Z" });
const pageOf = (items: unknown[], page = 1, totalPages = 1) => ({ items, pagination: { page, pageSize: 50, total: items.length, totalPages } });

/** The notes on the "server"; every change gets a later time, as there. */
let stored: Note[];
let minute = 0;
const stamp = () => new Date(Date.parse("2026-12-26T12:00:00.000Z") + ++minute * 60_000).toISOString();

const user = userEvent.setup();
const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <NotesPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
const text = () => screen.getByRole("textbox", { name: "Содержимое" }) as HTMLTextAreaElement;
const title = () => screen.getByRole("textbox", { name: "Название" }) as HTMLTextAreaElement;
const row = (name: string | RegExp) => within(screen.getByRole("list")).getByRole("button", { name });
const rows = () => within(screen.getByRole("list")).getAllByRole("button").map((b) => b.querySelector("span span")!.textContent);

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T12:00:00Z") });
  stored = [note(), second];
  Object.values(m).forEach((f) => f.mockReset());
  m.list.mockImplementation(async () => pageOf(stored));
  m.get.mockImplementation(async (id: string) => stored.find((n) => n.id === id) ?? Promise.reject(new ApiError(404, "NOT_FOUND", "Note not found")));
  m.update.mockImplementation(async (id: string, input: Partial<Note>) => {
    const next = { ...stored.find((n) => n.id === id)!, ...input, updatedAt: stamp() };
    stored = [next, ...stored.filter((n) => n.id !== id)];
    return next;
  });
  m.create.mockImplementation(async (input: Partial<Note>) => {
    const next = note({ id: `n${stored.length + 1}`, ...input, updatedAt: stamp() });
    stored = [next, ...stored];
    return next;
  });
  m.remove.mockResolvedValue({ deleted: true });
  (api.auth.me as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "u1", name: "T", email: "t@x.y", timezone: "UTC" });
  other.tags.list.mockResolvedValue([{ id: "home", name: "Дом", color: null }, { id: "work", name: "Работа", color: null }]);
  other.projects.list.mockResolvedValue(pageOf([{ id: "p1", name: "Сайт" }]));
  other.projects.get.mockResolvedValue({ id: "p9", name: "Старый проект" });
  other.tasks.list.mockResolvedValue(pageOf([{ id: "t1", title: "Купить билеты" }]));
  other.tasks.get.mockResolvedValue({ id: "t9", title: "Сделанная задача" });
});
afterEach(() => {
  cleanup();
  clearNotes();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Notes page", () => {
  it("opens the first note next to the list and saves what is typed by itself, exactly as typed", async () => {
    renderPage();
    await waitFor(() => expect(title().value).toBe("Идеи"));
    expect(row(/Идеи/).getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("Изменено вчера, сохранено")).toBeTruthy();
    await user.type(text(), "вторая\n");
    expect(screen.getByText("Сохраняется…")).toBeTruthy();
    await waitFor(() => expect(m.update).toHaveBeenCalledWith("n1", { content: "первая\nвторая\n" }), { timeout: 3000 });
    expect(await screen.findByText(/^Изменено в .*, сохранено$/)).toBeTruthy();
    expect(m.update).toHaveBeenCalledTimes(1);
  });

  it("loses nothing when another note is picked right after typing", async () => {
    renderPage();
    await user.click(await screen.findByRole("button", { name: /Поездка/ }));
    expect(title().value).toBe("Поездка");
    await user.type(text(), " у окна");
    await user.click(row(/Идеи/));
    expect(title().value).toBe("Идеи");
    await waitFor(() => expect(m.update.mock.calls).toEqual([["n2", { content: "билеты у окна" }]]));
    // The saved one is now the newest, and going back shows the new text.
    await waitFor(() => expect(rows()).toEqual(["Поездка", "Идеи"]));
    await user.click(row(/Поездка/));
    expect(text().value).toBe("билеты у окна");
  });

  it("does not let the open note change under the hands of the person who writes in it", async () => {
    renderPage();
    await waitFor(() => expect(title().value).toBe("Идеи"));
    await user.click(text());
    // Meanwhile another device writes a newer note, and a tag filter makes the list load again.
    stored = [note({ id: "n3", title: "С телефона", updatedAt: "2026-12-26T11:59:00.000Z" }), ...stored];
    await user.click(within(screen.getByRole("group", { name: "Фильтр заметок по тегу" })).getByRole("button", { name: "Дом" }));
    await screen.findByRole("button", { name: /С телефона/ });
    expect(title().value).toBe("Идеи");
  });

  it("writes a new note: the cursor waits in the title, one note is created and then kept up to date", async () => {
    renderPage();
    await waitFor(() => expect(title().value).toBe("Идеи"));
    await user.click(screen.getByRole("button", { name: "Заметка" }));
    expect(document.activeElement).toBe(title());
    expect(title().value).toBe("");
    await user.keyboard("Покупки{Enter}молоко");
    expect(document.activeElement).toBe(text());
    await waitFor(() => expect(m.create.mock.calls).toEqual([[{ id: expect.any(String), title: "Покупки", content: "молоко" }]]), { timeout: 3000 });
    await waitFor(() => expect(rows()[0]).toBe("Покупки"));
    expect(screen.queryByRole("button", { name: "Вернуть как было" })).toBeNull();
    await user.keyboard(", хлеб");
    await waitFor(() => expect(m.update.mock.calls).toEqual([[m.create.mock.calls[0]![0].id, { content: "молоко, хлеб" }]]), { timeout: 3000 });
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(text());
  });

  it("takes changes back to the text as it was opened", async () => {
    renderPage();
    await waitFor(() => expect(title().value).toBe("Идеи"));
    await user.clear(text());
    await waitFor(() => expect(m.update).toHaveBeenCalledWith("n1", { content: "" }), { timeout: 3000 });
    await user.click(screen.getByRole("button", { name: "Вернуть как было" }));
    expect(text().value).toBe("первая\n");
    await waitFor(() => expect(m.update).toHaveBeenLastCalledWith("n1", { content: "первая\n" }), { timeout: 3000 });
    expect(screen.queryByRole("button", { name: "Вернуть как было" })).toBeNull();
  });

  it("filters by any of several tags; a new note gets them too", async () => {
    renderPage();
    const filter = await screen.findByRole("group", { name: "Фильтр заметок по тегу" });
    await user.click(await within(filter).findByRole("button", { name: "Дом" }));
    await user.click(within(filter).getByRole("button", { name: "Работа" }));
    await waitFor(() => expect(m.list).toHaveBeenLastCalledWith({ page: 1, pageSize: 50, tagIds: ["home", "work"], search: undefined }));
    await user.click(screen.getByRole("button", { name: "Заметка" }));
    await user.keyboard("С тегами");
    await waitFor(() => expect(m.create).toHaveBeenCalledWith({ id: expect.any(String), title: "С тегами", content: "", tagIds: ["home", "work"] }), { timeout: 3000 });
    await waitFor(() => expect(rows()[0]).toBe("С тегами"));
    await user.click(within(filter).getByRole("button", { name: "Все" }));
    expect(within(filter).getByRole("button", { name: "Дом" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("searches, and offers a way back when nothing is found", async () => {
    m.list.mockImplementation(async ({ search }: { search?: string }) => pageOf(search ? [] : stored));
    renderPage();
    await user.type(await screen.findByRole("searchbox", { name: "Поиск по заметкам" }), "xyz");
    expect(await screen.findByText("Ничего не найдено")).toBeTruthy();
    expect(m.list).toHaveBeenLastCalledWith({ page: 1, pageSize: 50, tagIds: undefined, search: "xyz" });
    await user.click(screen.getByRole("button", { name: "Сбросить фильтры" }));
    expect(await screen.findByRole("button", { name: /Поездка/ })).toBeTruthy();
  });

  it("loads more, and shows a note once even when the pages overlap", async () => {
    m.list.mockImplementation(async ({ page }: { page: number }) => (page === 1 ? pageOf(stored, 1, 2) : pageOf([second, note({ id: "n5", title: "Старая" })], 2, 2)));
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Показать ещё" }));
    await screen.findByRole("button", { name: /Старая/ });
    expect(rows()).toEqual(["Идеи", "Поездка", "Старая"]);
    expect(screen.queryByRole("button", { name: "Показать ещё" })).toBeNull();
  });

  it("deletes after a question, and brings the note back on request", async () => {
    renderPage();
    await waitFor(() => expect(title().value).toBe("Идеи"));
    await user.click(screen.getByRole("button", { name: "Удалить" }));
    await user.click(screen.getByRole("button", { name: "Да, удалить" }));
    expect(rows()).toEqual(["Поездка"]);
    expect(title().value).toBe("Поездка");
    await user.click(screen.getByRole("button", { name: "Вернуть" }));
    expect(rows()).toEqual(["Идеи", "Поездка"]);
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("links a project and a task, and names ones that are not among the choices", async () => {
    stored = [note({ projectId: "p9", taskId: "t9" })];
    renderPage();
    const project = (await screen.findByRole("combobox", { name: "Связанный проект" })) as HTMLSelectElement;
    await waitFor(() => expect(project.selectedOptions[0]!.textContent).toBe("Старый проект"));
    const task = screen.getByRole("combobox", { name: "Связанная задача" }) as HTMLSelectElement;
    await waitFor(() => expect(task.selectedOptions[0]!.textContent).toBe("Сделанная задача"));
    expect(screen.getByRole("link", { name: "Открыть проект: Старый проект" }).getAttribute("href")).toBe("/projects/view?id=p9");
    await user.selectOptions(project, "Сайт");
    await user.selectOptions(task, "Без задачи");
    await waitFor(() => expect(m.update).toHaveBeenLastCalledWith("n1", { projectId: "p1", taskId: null }), { timeout: 3000 });
  });

  it("answers the search window: opens a note that is not in the list, and starts one with a title", async () => {
    m.get.mockResolvedValue(note({ id: "n7", title: "Далёкая" }));
    renderPage();
    await waitFor(() => expect(title().value).toBe("Идеи"));
    act(() => useUi.getState().ask({ href: "/notes", open: "n7" }));
    await waitFor(() => expect(title().value).toBe("Далёкая"));
    expect(m.get).toHaveBeenCalledWith("n7");
    act(() => useUi.getState().ask({ href: "/notes", open: "new", title: "Из окна поиска" }));
    expect(title().value).toBe("Из окна поиска");
    expect(document.activeElement).toBe(text());
    await waitFor(() => expect(m.create).toHaveBeenCalledWith({ id: expect.any(String), title: "Из окна поиска", content: "" }), { timeout: 3000 });
  });

  it("invites to write the first note", async () => {
    stored = [];
    renderPage();
    expect(await screen.findByText("Заметок ещё нет")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Новая заметка" }));
    expect(document.activeElement).toBe(title());
  });

  it("says when the notes cannot be loaded, and tries again", async () => {
    m.list.mockRejectedValueOnce(new Error("offline"));
    renderPage();
    expect(await screen.findByText("Не удалось загрузить заметки")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Повторить" }));
    await waitFor(() => expect(title().value).toBe("Идеи"));
  });

  it("on a phone shows the list alone; a tap opens the note in a sheet, which saves by itself too", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width: 767px"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    renderPage();
    const tap = await screen.findByRole("button", { name: /Поездка/ });
    expect(screen.queryByRole("textbox", { name: "Содержимое" })).toBeNull();
    await user.click(tap);
    const sheet = within(screen.getByRole("dialog", { name: "Редактировать заметку" }));
    await user.type(sheet.getByRole("textbox", { name: "Содержимое" }), "!");
    await user.click(sheet.getByRole("button", { name: "Готово" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(m.update.mock.calls).toEqual([["n2", { content: "билеты!" }]]);
    await waitFor(() => expect(rows()).toEqual(["Поездка", "Идеи"]));
  });
});
