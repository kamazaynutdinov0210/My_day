import { ApiError } from "@my-day/api-client";
import type { Task } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: {
    auth: { me: vi.fn() },
    tasks: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), complete: vi.fn() },
    projects: { list: vi.fn() },
    tags: { list: vi.fn() },
  },
}));
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
import { api } from "@/lib/api";
import { useUi } from "@/stores/ui";
import { setTaskDraft } from "./draft";
import { TasksPage } from "./tasks-page";

const m = api as unknown as {
  auth: { me: ReturnType<typeof vi.fn> };
  tasks: Record<"list" | "get" | "create" | "update" | "remove" | "complete", ReturnType<typeof vi.fn>>;
  projects: { list: ReturnType<typeof vi.fn> };
  tags: { list: ReturnType<typeof vi.fn> };
};

const task = (o: Partial<Task>): Task => ({
  id: "c1", userId: "u", title: "Write report", description: null, status: "TODO", priority: "MEDIUM", dueDate: null,
  startDate: null, estimatedDuration: null, actualDuration: null, projectId: null, parentTaskId: null,
  recurrenceFreq: "NONE", recurrenceRule: null, completedAt: null, tagIds: [], createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z", ...o,
});
const page = (items: Task[], totalPages = 1, totalItems = items.length) => ({ items, pagination: { page: 1, pageSize: 20, totalItems, totalPages } });

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><ToastProvider><TasksPage /></ToastProvider></QueryClientProvider>);
}

beforeAll(() => {
  // jsdom has no <dialog> modal support; emulate the open/close behaviour the browser provides.
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
beforeEach(() => {
  Object.values(m.tasks).forEach((f) => f.mockReset());
  m.projects.list.mockResolvedValue(page([{ id: "p1", name: "Ремонт" }] as never));
  m.tags.list.mockResolvedValue([{ id: "t1", name: "дом", color: null }]);
  m.auth.me.mockResolvedValue({ id: "u", name: "T", email: "t@x.y", timezone: "Asia/Tashkent" });
  m.tasks.list.mockResolvedValue(page([task({}), task({ id: "c2", title: "Pay rent", priority: "URGENT", dueDate: "2020-01-01T18:59:00Z" })]));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setTaskDraft(null);
});

describe("Tasks page", () => {
  it("lists active tasks, flags overdue ones, and asks the API for open statuses only", async () => {
    renderPage();
    expect(await screen.findByText("Write report")).toBeTruthy();
    expect(screen.getByText("Pay rent")).toBeTruthy();
    expect(screen.getByText(/Просрочено:/)).toBeTruthy();
    expect(within(screen.getByRole("list")).getByText("Срочно")).toBeTruthy();
    expect(m.tasks.list).toHaveBeenCalledWith({ status: ["BACKLOG", "TODO", "IN_PROGRESS", "WAITING"], priority: undefined, search: undefined, page: 1, pageSize: 20 });
    expect(screen.getByText("2 активные")).toBeTruthy();
  });

  it("switching to 'Выполненные' filters to COMPLETED; 'Все' sends no status filter", async () => {
    const user = userEvent.setup(); renderPage(); await screen.findByText("Write report");
    await user.click(screen.getByRole("button", { name: "Выполненные" }));
    await waitFor(() => expect(m.tasks.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: ["COMPLETED"], page: 1 })));
    await user.click(screen.getByRole("button", { name: "Все" }));
    await waitFor(() => expect(m.tasks.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: undefined })));
  });

  it("debounced search and priority filter reach the API, and 'no results' offers a reset", async () => {
    const user = userEvent.setup(); renderPage(); await screen.findByText("Write report");
    m.tasks.list.mockResolvedValue(page([]));
    await user.type(screen.getByLabelText("Поиск по задачам"), "rent");
    await waitFor(() => expect(m.tasks.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: "rent", page: 1 })));
    expect(m.tasks.list.mock.calls.filter((c) => c[0].search === "r").length).toBe(0); // debounced, not per keystroke
    await user.selectOptions(screen.getByLabelText("Приоритет"), "HIGH");
    await waitFor(() => expect(m.tasks.list).toHaveBeenLastCalledWith(expect.objectContaining({ priority: ["HIGH"], search: "rent" })));
    expect(await screen.findByText("Ничего не найдено")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Сбросить фильтры" }));
    await waitFor(() => expect(m.tasks.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: undefined, priority: undefined })));
  });

  it("checkbox completes an open task and reopens a completed one", async () => {
    const user = userEvent.setup();
    m.tasks.complete.mockResolvedValue(task({})); m.tasks.update.mockResolvedValue(task({}));
    m.tasks.list.mockResolvedValue(page([task({}), task({ id: "c9", title: "Done thing", status: "COMPLETED" })]));
    renderPage();
    await user.click(await screen.findByRole("checkbox", { name: "Выполнить: Write report" }));
    await waitFor(() => expect(m.tasks.complete).toHaveBeenCalledWith("c1"));
    await user.click(screen.getByRole("checkbox", { name: "Вернуть в работу: Done thing" }));
    await waitFor(() => expect(m.tasks.update).toHaveBeenCalledWith("c9", { status: "TODO" }));
  });

  it("creates a task: date-only due becomes end of that day in the user's timezone, blank description is omitted", async () => {
    const user = userEvent.setup(); m.tasks.create.mockResolvedValue(task({}));
    renderPage(); await screen.findByText("Write report");
    await user.click(screen.getByRole("button", { name: "Новая задача" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByRole("button", { name: "Создать" }) as HTMLButtonElement).disabled).toBe(true); // title required
    await user.type(within(dialog).getByLabelText("Название"), "  Buy milk  ");
    await user.selectOptions(within(dialog).getByLabelText("Приоритет"), "HIGH");
    await user.type(within(dialog).getByLabelText("Срок"), "2026-10-30");
    await user.click(within(dialog).getByRole("button", { name: "Создать" }));
    await waitFor(() => expect(m.tasks.create).toHaveBeenCalledWith({ title: "Buy milk", description: undefined, priority: "HIGH", dueDate: "2026-10-30T18:59:00.000Z" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull()); // closes after success
  });

  it("shows the API's field error under the title and keeps the dialog open", async () => {
    const user = userEvent.setup();
    m.tasks.create.mockRejectedValue(new ApiError(400, "VALIDATION_ERROR", "Validation failed", [{ field: "title", message: "title must be shorter than or equal to 500 characters" }]));
    renderPage(); await screen.findByText("Write report");
    await user.click(screen.getByRole("button", { name: "Новая задача" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Название"), "x");
    await user.click(within(dialog).getByRole("button", { name: "Создать" }));
    expect(await within(dialog).findByText(/must be shorter/)).toBeTruthy();
    expect(within(dialog).getByLabelText("Название").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("edits: prefilled, unchanged due date is NOT resent, cleared description becomes null", async () => {
    const user = userEvent.setup(); m.tasks.update.mockResolvedValue(task({}));
    m.tasks.list.mockResolvedValue(page([task({ title: "Plan", description: "old", dueDate: "2030-05-10T18:59:00Z", priority: "LOW" })]));
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Открыть задачу: Plan" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Название") as HTMLInputElement).value).toBe("Plan");
    expect((within(dialog).getByLabelText("Срок") as HTMLInputElement).value).toBe("2030-05-10");
    await user.clear(within(dialog).getByLabelText("Описание"));
    await user.selectOptions(within(dialog).getByLabelText("Статус"), "IN_PROGRESS");
    await user.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(m.tasks.update).toHaveBeenCalledWith("c1", { title: "Plan", description: null, priority: "LOW", status: "IN_PROGRESS" }));
  });

  it("clearing the due date sends null; delete needs a second confirmation", async () => {
    const user = userEvent.setup(); m.tasks.update.mockResolvedValue(task({})); m.tasks.remove.mockResolvedValue(null);
    m.tasks.list.mockResolvedValue(page([task({ id: "c9", title: "Plan", dueDate: "2030-05-10T18:59:00Z" })]));
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Открыть задачу: Plan" }));
    let dialog = await screen.findByRole("dialog");
    await user.clear(within(dialog).getByLabelText("Срок"));
    await user.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(m.tasks.update).toHaveBeenCalledWith("c9", expect.objectContaining({ dueDate: null })));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(await screen.findByRole("button", { name: "Открыть задачу: Plan" }));
    dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Удалить" }));
    expect(m.tasks.remove).not.toHaveBeenCalled(); // first click only asks
    await user.click(within(dialog).getByRole("button", { name: "Да, удалить" }));

    // Undo: the task comes back and nothing was sent.
    const row = () => screen.queryByRole("button", { name: "Открыть задачу: Plan" });
    expect(await screen.findByText("Задача удалена")).toBeTruthy();
    expect(row()).toBeNull();
    await user.click(screen.getByRole("button", { name: "Вернуть" }));
    await waitFor(() => expect(row()).toBeTruthy());
    expect(m.tasks.remove).not.toHaveBeenCalled();

    // Closing the toast makes the delete final.
    await user.click(screen.getByRole("button", { name: "Открыть задачу: Plan" }));
    dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Удалить" }));
    await user.click(within(dialog).getByRole("button", { name: "Да, удалить" }));
    await user.click(await screen.findByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(m.tasks.remove).toHaveBeenCalledWith("c9"));
    expect(row()).toBeNull();
  });

  it("assigns a project and a tag, and sends them only when changed", async () => {
    const user = userEvent.setup(); m.tasks.update.mockResolvedValue(task({}));
    m.tasks.list.mockResolvedValue(page([task({ id: "c5", title: "Paint walls" })]));
    renderPage();
    const open = async () => {
      await user.click(await screen.findByRole("button", { name: "Открыть задачу: Paint walls" }));
      return screen.findByRole("dialog");
    };
    let dialog = await open();
    await user.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(m.tasks.update).toHaveBeenCalledOnce());
    expect(m.tasks.update.mock.calls[0]![1]).not.toHaveProperty("projectId");
    expect(m.tasks.update.mock.calls[0]![1]).not.toHaveProperty("tagIds");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    dialog = await open();
    await user.selectOptions(within(dialog).getByLabelText("Проект"), "Ремонт");
    await user.click(within(dialog).getByRole("button", { name: "дом" }));
    await user.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(m.tasks.update).toHaveBeenLastCalledWith("c5", expect.objectContaining({ projectId: "p1", tagIds: ["t1"] })));
  });

  it("'Start focus' saves unsaved changes first, then opens the focus page with this task", async () => {
    const user = userEvent.setup(); m.tasks.update.mockResolvedValue(task({}));
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Открыть задачу: Write report" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Описание"), "two pages");
    await user.click(within(dialog).getByRole("button", { name: "Начать фокус" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/focus"));
    expect(m.tasks.update).toHaveBeenCalledWith("c1", expect.objectContaining({ description: "two pages" }));
    expect(useUi.getState().request).toEqual({ href: "/focus", open: "c1" });
  });

  it("on a wide screen the details stand next to the list, and unsaved edits are never dropped without asking", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("min-width"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const user = userEvent.setup();
    const { unmount } = renderPage();
    // The first task of the list is open at once: the overdue one.
    const pane = () => within(screen.getByRole("region", { name: "О задаче" }));
    const title = () => (pane().getByLabelText("Название") as HTMLTextAreaElement).value;
    await screen.findByRole("region", { name: "О задаче" });
    expect(title()).toBe("Pay rent");
    await user.click(screen.getByRole("button", { name: "Открыть задачу: Write report" }));
    expect(title()).toBe("Write report");
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.type(pane().getByLabelText("Описание"), "draft");
    await user.click(screen.getByRole("button", { name: "Открыть задачу: Pay rent" }));
    expect(title()).toBe("Write report"); // asks first
    await user.click(pane().getByRole("button", { name: "Продолжить" }));
    expect((pane().getByLabelText("Описание") as HTMLTextAreaElement).value).toBe("draft");

    // Another page and back: the edits are still there.
    unmount();
    renderPage();
    await screen.findByRole("region", { name: "О задаче" });
    expect(title()).toBe("Write report");
    expect((pane().getByLabelText("Описание") as HTMLTextAreaElement).value).toBe("draft");

    await user.click(screen.getByRole("button", { name: "Открыть задачу: Pay rent" }));
    await user.click(pane().getByRole("button", { name: "Не сохранять" }));
    expect(title()).toBe("Pay rent");
    expect(m.tasks.update).not.toHaveBeenCalled();
    await user.click(pane().getByRole("button", { name: "Удалить" }));
    await user.click(pane().getByRole("button", { name: "Да, удалить" }));
    expect(await screen.findByText("Задача удалена")).toBeTruthy();
    expect(screen.queryByText("Задача сохранена")).toBeNull();
    expect(title()).toBe("Write report"); // the next one in the list
    await user.click(pane().getByRole("button", { name: "Закрыть" }));
    expect(screen.queryByRole("region", { name: "О задаче" })).toBeNull();
  });

  describe("saving in the panel keeps that task open and says so", () => {
    const pane = () => within(screen.getByRole("region", { name: "О задаче" }));
    const title = () => (pane().getByLabelText("Название") as HTMLTextAreaElement).value;
    // Ids of their own: a task that an earlier test deleted stays hidden.
    const report = (o: Partial<Task> = {}) => task({ id: "c11", ...o });
    const rent = (o: Partial<Task> = {}) => task({ id: "c12", title: "Pay rent", dueDate: "2020-01-01T18:59:00Z", ...o });
    beforeEach(() => {
      m.tasks.list.mockResolvedValue(page([report(), rent()]));
      vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("min-width"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
      // As on a real server: the list of tasks is back before the save is through with everything else it refreshes.
      m.tasks.update.mockImplementation(async () => {
        m.projects.list.mockImplementation(() => new Promise((done) => setTimeout(() => done(page([{ id: "p1", name: "Ремонт" }] as never)), 60)));
        return report();
      });
    });

    it("after a look at another page", async () => {
      const user = userEvent.setup();
      const { unmount } = renderPage();
      await user.click(await screen.findByRole("button", { name: "Открыть задачу: Write report" }));
      await user.type(pane().getByLabelText("Описание"), "draft");
      unmount();
      renderPage();
      await screen.findByRole("region", { name: "О задаче" });
      m.tasks.list.mockResolvedValue(page([report({ description: "draft" }), rent()]));
      await user.click(pane().getByRole("button", { name: "Сохранить" }));
      expect(await screen.findByText("Задача сохранена")).toBeTruthy();
      expect(title()).toBe("Write report");
    });

    it("when the new date moves the first task down the list", async () => {
      const user = userEvent.setup();
      renderPage();
      await screen.findByRole("region", { name: "О задаче" });
      expect(title()).toBe("Pay rent"); // opened by itself, as the first one
      await user.clear(pane().getByLabelText("Срок"));
      m.tasks.list.mockResolvedValue(page([report(), rent({ dueDate: null })]));
      await user.click(pane().getByRole("button", { name: "Сохранить" }));
      expect(await screen.findByText("Задача сохранена")).toBeTruthy();
      expect(title()).toBe("Pay rent");
    });
  });

  it("opens what another page asked for: a task that is not in the list, or a new one with its text", async () => {
    const user = userEvent.setup();
    m.tasks.get.mockResolvedValue(task({ id: "c77", title: "Far away" }));
    renderPage(); await screen.findByText("Write report");
    act(() => useUi.getState().ask({ href: "/tasks", open: "c77" }));
    let dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Название") as HTMLTextAreaElement).value).toBe("Far away");
    await user.click(within(dialog).getByRole("button", { name: "Закрыть" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    act(() => useUi.getState().ask({ href: "/tasks", open: "new", title: "From the palette" }));
    dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Название") as HTMLTextAreaElement).value).toBe("From the palette");
    expect(useUi.getState().request).toBeNull();
  });

  it("paginates and can recover from a load error", async () => {
    const user = userEvent.setup();
    m.tasks.list.mockResolvedValue(page([task({})], 3, 41));
    renderPage();
    expect(await screen.findByText("Страница 1 из 3")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Назад" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Вперёд" }));
    await waitFor(() => expect(m.tasks.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
  });

  it("shows an error with retry when loading fails", async () => {
    const user = userEvent.setup();
    m.tasks.list.mockRejectedValueOnce(new ApiError(500, "INTERNAL_ERROR", "Internal server error"));
    renderPage();
    expect(await screen.findByText("Не удалось загрузить задачи")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Write report")).toBeTruthy();
  });
});
