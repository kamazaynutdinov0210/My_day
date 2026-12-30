import type { Task, TaskFilterParams } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { api } from "@/lib/api";
import { I18nProvider } from "@/lib/i18n";
import { PlanPage } from "./plan-page";

const m = api.tasks as unknown as Record<"list" | "complete" | "remove", ReturnType<typeof vi.fn>>;
const task = (id: string, title: string, o: Partial<Task> = {}): Task => ({
  id, userId: "u", title, description: null, status: "TODO", priority: "MEDIUM", dueDate: null, startDate: null, estimatedDuration: null, actualDuration: null, projectId: null,
  parentTaskId: null, recurrenceFreq: "NONE", recurrenceRule: null, completedAt: null, tagIds: [], createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z", ...o,
});

/** What the "server" holds. It filters and pages like the real one. */
let stored: Task[];
const answer = async ({ status, priority, page = 1, pageSize = 20 }: TaskFilterParams & { page?: number; pageSize?: number }) => {
  const all = stored.filter((x) => (!status || status.includes(x.status)) && (!priority || priority.includes(x.priority)));
  return { items: all.slice((page - 1) * pageSize, page * pageSize), pagination: { page, pageSize, totalItems: all.length, totalPages: Math.max(1, Math.ceil(all.length / pageSize)) } };
};

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(["me"], { id: "u", name: "Alex", timezone: "Asia/Tashkent" });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">
        <ToastProvider>
          <PlanPage />
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}
const user = userEvent.setup();
const list = () => screen.getByRole("list");
const rows = () => within(list()).getAllByRole("listitem").map((li) => li.querySelector(".task-title")?.textContent ?? `# ${li.textContent?.trim()}`);
/** The board is a picture for the pointer; screen readers get the list. */
const tiles = () => [...document.querySelectorAll<HTMLElement>("ul[aria-hidden] button")];
const cells = () => document.querySelectorAll("ul[aria-hidden] > li").length;
const numbers = () => Object.fromEntries([...document.querySelectorAll("dl > div")].map((row) => [row.querySelector("dt")!.textContent, Number(row.querySelector("dd")!.textContent)]));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset().mockResolvedValue({}));
  m.list.mockImplementation(answer);
  vi.mocked(api.projects.list).mockResolvedValue({ items: [], pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 1 } });
  vi.mocked(api.tags.list).mockResolvedValue([]);
  stored = [
    task("a", "Write report"),
    task("b", "Someday", { status: "BACKLOG", priority: "LOW" }),
    task("c", "Pay rent", { priority: "URGENT" }),
    task("d", "Website", { status: "IN_PROGRESS", priority: "HIGH" }),
    task("e", "Answer from the bank", { status: "WAITING" }),
    task("f", "Buy tickets", { status: "COMPLETED", completedAt: "2026-12-20T00:00:00Z" }),
    task("g", "Old idea", { status: "CANCELLED", priority: "HIGH" }),
  ];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Plan page", () => {
  it("shows every open task as a tile and in words, kind by kind", async () => {
    show();
    await waitFor(() => expect(tiles()).toHaveLength(5));
    expect(cells()).toBe(36);
    expect(rows()).toEqual(["# In progress", "Website", "# High or urgent", "Pay rent", "# Waiting", "Answer from the bank", "# To do", "Write report", "Someday"]);
  });

  it("counts the whole plan, whatever is shown; cancelled tasks do not belong to it", async () => {
    show();
    await screen.findByText("17% complete");
    expect(numbers()).toEqual({ Completed: 1, "In progress": 1, "High or urgent": 1, Waiting: 1, "To do": 2 });
    await user.click(screen.getByRole("button", { name: "Completed" }));
    await waitFor(() => expect(tiles()).toHaveLength(1));
    expect(numbers()).toEqual({ Completed: 1, "In progress": 1, "High or urgent": 1, Waiting: 1, "To do": 2 });
    await user.click(screen.getByRole("button", { name: "All" }));
    await waitFor(() => expect(tiles()).toHaveLength(7));
    expect(rows().slice(-2)).toEqual(["# Cancelled", "Old idea"]);
  });

  it("says 100% only when nothing is left", async () => {
    stored = Array.from({ length: 300 }, (_, i) => task(`t${i}`, `Task ${i}`, { status: i ? "COMPLETED" : "TODO" }));
    show();
    expect(await screen.findByText("99% complete")).toBeTruthy();
  });

  it("asks the server for the numbers when there are more open tasks than it gives at once", async () => {
    stored = Array.from({ length: 130 }, (_, i) => task(`t${i}`, `Task ${i}`, i < 120 ? {} : { priority: "HIGH" }));
    show();
    await screen.findByText("0% complete");
    expect(numbers()).toEqual({ Completed: 0, "In progress": 0, "High or urgent": 10, Waiting: 0, "To do": 120 });
    expect(tiles()).toHaveLength(100);
    expect(screen.getByText("100 of 130 tasks shown")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(tiles()).toHaveLength(130));
    expect(screen.queryByText(/tasks shown/)).toBeNull();
  });

  it("opens a task from its tile", async () => {
    show();
    await waitFor(() => expect(tiles()).toHaveLength(5));
    await user.click(tiles()[1]!);
    expect(within(screen.getByRole("dialog")).getByDisplayValue("Pay rent")).toBeTruthy();
  });

  it("can tick a task off in the list", async () => {
    show();
    await waitFor(() => expect(tiles()).toHaveLength(5));
    await user.click(screen.getByRole("checkbox", { name: /Pay rent/ }));
    expect(m.complete).toHaveBeenCalledWith("c");
  });

  it("offers to try again after an error, and invites to write the first task", async () => {
    m.list.mockRejectedValue(new Error("Offline"));
    show();
    expect(await screen.findByText("Failed to load the plan")).toBeTruthy();
    stored = [];
    m.list.mockImplementation(answer);
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No tasks here")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "New task" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
