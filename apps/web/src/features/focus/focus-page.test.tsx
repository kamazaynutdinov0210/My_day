import type { TimeEntry } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: {
    auth: { me: vi.fn() },
    tasks: { list: vi.fn(), get: vi.fn(), complete: vi.fn(), update: vi.fn() },
    projects: { list: vi.fn() },
    timeEntries: { list: vi.fn(), create: vi.fn(), stop: vi.fn() },
  },
}));
import { api } from "@/lib/api";
import { FocusPage } from "./focus-page";
import { clearFocus, useFocusStore } from "./session";

const m = api as unknown as Record<"auth" | "tasks" | "projects" | "timeEntries", Record<string, ReturnType<typeof vi.fn>>>;
const page = (items: unknown[]) => ({ items, pagination: { page: 1, pageSize: 50, totalItems: items.length, totalPages: 1 } });

/** The server side: at most one running entry, the newest first. */
let entries: TimeEntry[];

beforeEach(() => {
  entries = [];
  clearFocus();
  m.auth.me!.mockResolvedValue({ id: "u1", name: "T", timezone: "Asia/Tashkent" });
  m.tasks.list!.mockResolvedValue(page([{ id: "t1", title: "Отчёт", projectId: null, tagIds: [], status: "TODO" }]));
  m.projects.list!.mockResolvedValue(page([]));
  m.timeEntries.list!.mockImplementation(async () => page([...entries]));
  m.timeEntries.create!.mockReset().mockImplementation(async (input: Partial<TimeEntry>) => {
    const entry = { id: `e${entries.length + 1}`, endedAt: null, durationMinutes: null, taskId: null, note: null, ...input } as TimeEntry;
    entries = [entry, ...entries];
    return entry;
  });
  m.timeEntries.stop!.mockReset().mockImplementation(async (id: string) => {
    entries = entries.map((e) => (e.id === id ? { ...e, endedAt: new Date().toISOString(), durationMinutes: 0 } : e));
    return entries.find((e) => e.id === id);
  });
});
afterEach(cleanup);

it("starts with the chosen task, pauses, goes on with the same task and finishes", async () => {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <FocusPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
  await user.selectOptions(await screen.findByLabelText("Задача"), await screen.findByRole("option", { name: "Отчёт" }));
  await user.type(screen.getByLabelText("Заметка"), "черновик ");
  await waitFor(() => expect((screen.getByRole("button", { name: "Начать" }) as HTMLButtonElement).disabled).toBe(false));
  await user.click(screen.getByRole("button", { name: "Начать" }));
  await user.click(await screen.findByRole("button", { name: "Пауза" }));
  expect(m.timeEntries.create).toHaveBeenCalledWith({ startedAt: expect.any(String), taskId: "t1", note: "черновик" });
  expect(m.timeEntries.stop).toHaveBeenCalledWith("e1");
  const since = useFocusStore.getState().since;
  expect(since).toBe(entries[0]!.startedAt);

  await user.click(await screen.findByRole("button", { name: "Продолжить" }));
  await waitFor(() => expect(m.timeEntries.create).toHaveBeenCalledTimes(2));
  expect(m.timeEntries.create!.mock.calls[1]![0]).toMatchObject({ taskId: "t1", note: "черновик" });
  expect(useFocusStore.getState().since).toBe(since); // still the same session

  // A short press is not enough; the keyboard needs only one.
  const hold = await screen.findByRole("button", { name: "Завершить, удерживая" });
  await user.click(hold);
  expect(m.timeEntries.stop).toHaveBeenCalledTimes(1);
  hold.focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(m.timeEntries.stop).toHaveBeenLastCalledWith("e2"));
  expect(await screen.findByText(/Сессия сохранена/)).toBeTruthy();
  expect(useFocusStore.getState()).toMatchObject({ since: null, taskId: "", note: "" });
  expect(await screen.findByRole("button", { name: "Начать" })).toBeTruthy();
});
