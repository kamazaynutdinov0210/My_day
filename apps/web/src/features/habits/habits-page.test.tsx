import type { Habit, HabitMatrixResponse } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Recharts measures its box, which jsdom cannot; the page is what is tested here.
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AreaChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Area: () => null,
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
}));

vi.mock("@/lib/api", () => ({
  api: {
    auth: { me: vi.fn() },
    habits: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), reorder: vi.fn(), setLog: vi.fn(), clearLog: vi.fn(), matrix: vi.fn() },
  },
}));
import { api } from "@/lib/api";
import { useUi } from "@/stores/ui";
import { HabitsPage } from "./habits-page";

const me = api.auth.me as ReturnType<typeof vi.fn>;
const m = api.habits as unknown as Record<"list" | "create" | "update" | "remove" | "reorder" | "setLog" | "clearLog" | "matrix", ReturnType<typeof vi.fn>>;

/** Saturday, 26 December 2026. */
const TODAY = "2026-12-26";
const habit = (o: Partial<Habit> = {}): Habit => ({
  id: "h1", userId: "u1", name: "Meditation", icon: "✿", color: "#06b6d4", scheduleDays: [], reminderTime: "07:00", position: 0,
  startDate: "2026-12-01T00:00:00.000Z", archivedAt: null, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", ...o,
});

/** A month in which each habit is planned every day and was done on the given days. */
function matrixOf(month: string, habits: [Habit, string[]][], today = TODAY): HabitMatrixResponse {
  const [y, mo] = month.split("-").map(Number);
  const dates = Array.from({ length: new Date(Date.UTC(y!, mo!, 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  const cells = habits.flatMap(([h, done]) =>
    dates.map((date) => ({
      habitId: h.id,
      date,
      completed: done.includes(date),
      status: done.includes(date) ? ("COMPLETED" as const) : date > today ? ("UPCOMING" as const) : date === today ? ("DUE_TODAY" as const) : ("MISSED" as const),
    })),
  );
  return {
    month,
    habits: habits.map(([h]) => h),
    days: dates.map((date) => ({ date, scheduled: habits.length, completed: 0, completionRate: null })),
    cells,
    perHabit: Object.fromEntries(habits.map(([h, done]) => [h.id, { scheduled: dates.length, completed: done.length, completionRate: null, currentStreak: 2, longestStreak: 4 }])),
  };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><ToastProvider><HabitsPage /></ToastProvider></QueryClientProvider>);
}
const user = userEvent.setup();
const button = (name: string | RegExp) => screen.getByRole("button", { name });

beforeAll(() => {
  // jsdom has no <dialog> modal support; emulate the open/close behaviour the browser provides.
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T12:00:00Z`) });
  Object.values(m).forEach((f) => f.mockReset().mockResolvedValue({}));
  me.mockResolvedValue({ id: "u1", name: "T", email: "t@x.y", timezone: "UTC" });
  m.list.mockResolvedValue([habit()]);
  m.matrix.mockImplementation(async (month: string) => matrixOf(month, [[habit(), ["2026-12-25", TODAY]]]));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Habits page", () => {
  it("shows the month as a table and turns the months", async () => {
    renderPage();
    const table = await screen.findByRole("grid", { name: "Календарь привычек на Декабрь 2026" });
    expect(within(table).getByText("Meditation")).toBeTruthy();
    expect(screen.getAllByText("Выполнено 2 из 26").length).toBeGreaterThan(0); // up to today, not of 31
    await user.click(button("Следующий месяц"));
    await waitFor(() => expect(m.matrix).toHaveBeenLastCalledWith("2027-01"));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Январь 2027");
  });

  it("clicking a done day takes the tick back, clicking a missed one sets it", async () => {
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Снять отметку: Meditation, 26 декабря" }));
    await waitFor(() => expect(m.clearLog).toHaveBeenCalledWith("h1", TODAY));
    await user.click(button("Отметить выполненной: Meditation, 3 декабря"));
    await waitFor(() => expect(m.setLog).toHaveBeenCalledWith("h1", "2026-12-03", { status: "COMPLETED" }));
  });

  it("days to come cannot be ticked", async () => {
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Meditation, 27 декабря: Предстоящее" }));
    expect(m.setLog).not.toHaveBeenCalled();
  });

  it("the numbers follow a tick at once, and go back when the server refuses", async () => {
    let refuse!: (error: Error) => void;
    m.setLog.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Отметить выполненной: Meditation, 3 декабря" }));
    expect((await screen.findAllByText("Выполнено 3 из 26")).length).toBeGreaterThan(0);
    refuse(new Error("offline"));
    expect(await screen.findByText("Действие не удалось выполнить")).toBeTruthy();
    expect(screen.getAllByText("Выполнено 2 из 26").length).toBeGreaterThan(0);
  });

  it("is one stop for Tab, and the arrow keys go from day to day", async () => {
    renderPage();
    const today = await screen.findByRole("button", { name: "Снять отметку: Meditation, 26 декабря" });
    const table = screen.getByRole("grid");
    expect([...table.querySelectorAll("[data-day]")].filter((e) => e.getAttribute("tabindex") === "0")).toEqual([today]);
    today.focus();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Отметить выполненной: Meditation, 24 декабря");
  });

  it("Today returns to the current month in the user's timezone", async () => {
    // Kiritimati is UTC+14, so its month can already be the next one.
    me.mockResolvedValue({ id: "u1", name: "T", email: "t@x.y", timezone: "Pacific/Kiritimati" });
    vi.setSystemTime(new Date("2026-10-31T12:00:00Z"));
    renderPage();
    await screen.findByRole("grid", { name: /Ноябрь 2026/ });
    expect(screen.queryByRole("button", { name: "Сегодня" })).toBeNull();
    await user.click(button("Предыдущий месяц"));
    await screen.findByRole("grid", { name: /Октябрь 2026/ });
    await user.click(button("Сегодня"));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Ноябрь 2026");
    await waitFor(() => expect(m.matrix).toHaveBeenLastCalledWith("2026-11"));
  });

  it("shows today's rate, not the rate of the last day of the month", async () => {
    const four = ["a", "b", "c", "d"].map((id) => habit({ id, name: id }));
    m.matrix.mockImplementation(async (month: string) => matrixOf(month, four.map((h, i) => [h, i < 3 ? [TODAY] : []])));
    renderPage();
    expect(await screen.findByText("Сегодня: 75%")).toBeTruthy();
    // Another month does not contain today, so there is nothing to show.
    await user.click(button("Предыдущий месяц"));
    await screen.findByRole("grid", { name: /Ноябрь 2026/ });
    await waitFor(() => expect(screen.queryByText(/Сегодня:/)).toBeNull());
  });

  it("hides a deleted habit everywhere at once and Undo brings it back", async () => {
    renderPage();
    const edit = await screen.findByRole("button", { name: "Редактировать: Meditation" });
    const names = () => screen.queryAllByText(/Meditation/, { ignore: "dialog *" }).length;
    const before = names();
    expect(before).toBeGreaterThan(1); // the table and the ranking
    await user.click(edit);
    await user.click(button("Удалить"));
    await user.click(button("Да, удалить"));
    expect(names()).toBe(0);
    await user.click(button("Вернуть"));
    expect(names()).toBe(before);
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("offers starter habits to someone without any, once", async () => {
    m.list.mockResolvedValue([]);
    m.matrix.mockImplementation(async (month: string) => matrixOf(month, []));
    renderPage();
    const dialog = await screen.findByRole("dialog", { name: "Добавить стартовые привычки?" });
    await user.click(within(dialog).getByRole("button", { name: "Добавить все" }));
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(8));
    expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ name: "Подъём в 06:00", startDate: `${TODAY}T00:00:00.000Z` }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("Привычек пока нет")).toBeTruthy();
  });
});

describe("Habit form", () => {
  it("writes a new habit: a colour nobody has yet, chosen days, and today as the first day", async () => {
    m.list.mockResolvedValue([habit({ color: "#ffcb33" })]);
    renderPage();
    await screen.findByRole("grid");
    await user.click(button("Добавить привычку"));
    const dialog = within(await screen.findByRole("dialog", { name: "Новая привычка" }));
    await user.type(dialog.getByLabelText("Название"), "  Walk  ");
    for (const day of ["вт, вторник", "чт, четверг", "сб, суббота", "вс, воскресенье"]) await user.click(dialog.getByRole("button", { name: day }));
    await user.click(dialog.getByRole("button", { name: "Создать" }));
    await waitFor(() =>
      expect(m.create).toHaveBeenCalledWith({ name: "Walk", icon: "star", color: "#f4a460", scheduleDays: [1, 3, 5], reminderTime: null, startDate: `${TODAY}T00:00:00.000Z` }),
    );
    expect(await screen.findByText("Привычка добавлена")).toBeTruthy();
  });

  it("sends only what changed, because a reminder time that is sent again rings at once", async () => {
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Редактировать: Meditation" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Редактировать привычку" }));
    await user.type(dialog.getByLabelText("Название"), " 10 min");
    await user.click(dialog.getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(m.update).toHaveBeenCalledWith("h1", { name: "Meditation 10 min" }));
  });

  it("needs at least one day", async () => {
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Редактировать: Meditation" }));
    const dialog = within(await screen.findByRole("dialog"));
    for (const day of [/понедельник/, /вторник/, /среда/, /четверг/, /пятница/, /суббота/, /воскресенье/]) await user.click(dialog.getByRole("button", { name: day }));
    expect(dialog.getByText("Выберите хотя бы один день")).toBeTruthy();
    expect((dialog.getByRole("button", { name: "Сохранить" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("opens with the name that was typed on another page", async () => {
    renderPage();
    await screen.findByRole("grid");
    useUi.getState().ask({ href: "/habits", open: "new", title: "Run" });
    const dialog = within(await screen.findByRole("dialog", { name: "Новая привычка" }));
    expect((dialog.getByLabelText("Название") as HTMLInputElement).value).toBe("Run");
  });
});

it("Manage lists archived habits too and sends the whole new order", async () => {
  m.list.mockImplementation(async (all: boolean) => [habit(), habit({ id: "h2", name: "Gym" }), ...(all ? [habit({ id: "h3", name: "Old", archivedAt: "2026-12-10T00:00:00.000Z" })] : [])]);
  renderPage();
  await screen.findByRole("grid");
  await user.click(button("Управление привычками"));
  const dialog = within(await screen.findByRole("dialog", { name: "Управление привычками" }));
  expect(await dialog.findByText("В архиве")).toBeTruthy();
  await user.click(dialog.getByRole("button", { name: "Вниз: Meditation" }));
  await waitFor(() => expect(m.reorder).toHaveBeenCalledWith(["h2", "h1", "h3"]));
  await user.click(dialog.getByRole("button", { name: "Редактировать: Old" }));
  await user.click(button("Вернуть из архива"));
  await waitFor(() => expect(m.update).toHaveBeenCalledWith("h3", { archivedAt: null }));
});

describe("on a phone", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width: 767px"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });

  it("lists the habits of the picked day, and a past day can still be ticked", async () => {
    renderPage();
    expect(await screen.findByRole("checkbox", { name: "Снять отметку: Meditation" })).toBeTruthy();
    await user.click(button(/^чт 24, декабрь: Выполнено 0 из 1/));
    await user.click(screen.getByRole("checkbox", { name: "Отметить выполненной: Meditation" }));
    await waitFor(() => expect(m.setLog).toHaveBeenCalledWith("h1", "2026-12-24", { status: "COMPLETED" }));
    // Tomorrow is shown, but not yet for ticking.
    await user.click(button(/^вс 27, декабрь/));
    expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
  });

  it("the month follows a day in another month", async () => {
    renderPage();
    await screen.findByRole("checkbox");
    await user.click(button("Вперёд"));
    await waitFor(() => expect(m.matrix).toHaveBeenCalledWith("2027-01"));
    expect(await screen.findByText("Январь 2027")).toBeTruthy();
  });
});
