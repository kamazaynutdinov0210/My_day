import type { AnalyticsOverview, HabitCell, HabitMatrixResponse } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ api: { auth: { me: vi.fn() }, analytics: { overview: vi.fn() }, habits: { matrix: vi.fn() } } }));
import { api } from "@/lib/api";
import { AnalyticsPage } from "./analytics-page";

const overview = api.analytics.overview as ReturnType<typeof vi.fn>;
const matrix = api.habits.matrix as ReturnType<typeof vi.fn>;

const DAY = 86_400_000;
/** Tasks finished on the 21st to the 26th; all other days are empty. */
const DONE: Record<string, number> = { "2026-12-21": 3, "2026-12-22": 5, "2026-12-24": 6, "2026-12-25": 4, "2026-12-26": 4 };

/** Answers like the server does: one row for each day of the asked range. */
const answer = ({ from, to }: { from: string; to: string }, o: Partial<AnalyticsOverview> = {}): AnalyticsOverview => {
  const trend = [];
  for (let at = Date.parse(from); at < Date.parse(to); at += DAY) {
    const date = new Date(at).toISOString().slice(0, 10);
    trend.push({ date, completedTasks: DONE[date] ?? 0, focusMinutes: (DONE[date] ?? 0) * 25 });
  }
  const tasksCompleted = trend.reduce((sum, day) => sum + day.completedTasks, 0);
  return {
    range: { from, to }, tasksCompleted, tasksOverdue: 2, completionRate: 0.314, scheduledMinutes: 390, actualMinutes: 0, meetingMinutes: 60,
    focusMinutes: tasksCompleted * 25, trend, habitsActive: 2, habitsCompletedToday: 1, habitCompletionRate: 0.5,
    projectProgress: [{ projectId: "p1", name: "Сайт", progressPercent: 62 }, { projectId: "p2", name: "Финансы", progressPercent: 91 }], ...o,
  };
};

const cell = (habitId: string, date: string, completed: boolean, status: HabitCell["status"] = "MISSED") => ({ habitId, date, completed, status: completed ? "COMPLETED" : status }) as HabitCell;
const month = (name: string, cells: HabitCell[] = []) => ({ month: name, today: "2026-12-26", habits: [], days: [], cells, perHabit: {} }) as unknown as HabitMatrixResponse;

const user = userEvent.setup();
const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <AnalyticsPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
/** The big number or the line with this name. */
const value = (name: string | RegExp) => screen.getByText(name, { selector: "dt" }).parentElement!.querySelector("dd")!.textContent;
const bars = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").map((li) => li.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T12:00:00Z") });
  overview.mockReset().mockImplementation(async (bounds) => answer(bounds));
  matrix.mockReset().mockImplementation(async (name: string) =>
    month(name, name === "2026-12" ? [cell("h1", "2026-12-20", true), cell("h1", "2026-12-25", true), cell("h1", "2026-12-26", true), cell("h2", "2026-12-25", false), cell("h2", "2026-12-26", false, "PENDING" as never), cell("h1", "2026-12-27", false, "UPCOMING")] : []),
  );
  (api.auth.me as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "u1", name: "T", email: "t@x.y", timezone: "UTC" });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Analytics page", () => {
  it("shows this week: the numbers, a bar for each day and none for tomorrow", async () => {
    renderPage();
    await waitFor(() => expect(value(/^Выполнено задач/)).toBe("22"));
    expect(overview).toHaveBeenCalledWith({ from: "2026-12-21T00:00:00.000Z", to: "2026-12-28T00:00:00.000Z" });
    expect(screen.getByText("31% от всех")).toBeTruthy();
    expect(value("Время фокуса")).toBe("9 ч 10 мин");
    expect(value("Просрочено сейчас")).toBe("2");
    // The 20th was the week before, tomorrow is not planned yet.
    await waitFor(() => expect(value(/^Выполнение привычек/)).toBe("50%"));
    expect(screen.getByText("2 из 4")).toBeTruthy();

    expect(bars("Выполнено задач по дням")).toEqual([
      "3пнпн, 21 дек.: 3 задачи", "5втвт, 22 дек.: 5 задач", "0срср, 23 дек.: 0 задач", "6чтчт, 24 дек.: 6 задач", "4птпт, 25 дек.: 4 задачи", "4сбсб, 26 дек.: 4 задачи", "всвс, 27 дек.",
    ]);
    expect(bars("Минуты фокуса по дням")[3]).toBe("150чтчт, 24 дек.: 2 ч 30 мин");
    expect(screen.getByText("Лучший день: чт, 24 дек., 6 задач")).toBeTruthy();
    expect(screen.getByText("Лучший день: чт, 24 дек., 2 ч 30 мин")).toBeTruthy();
  });

  it("shows where the time went, and the projects with the furthest first", async () => {
    renderPage();
    await waitFor(() => expect(value("Фокус")).toBe("9 ч 10 мин"));
    expect(value("События в календаре")).toBe("6 ч 30 мин");
    expect(value("Из них встречи")).toBe("1 ч");
    await waitFor(() => expect(value("Привычки сегодня")).toBe("1 из 2, 50%"));
    expect(screen.getAllByRole("progressbar").map((bar) => [bar.getAttribute("aria-label"), bar.getAttribute("aria-valuenow")])).toEqual([
      ["Прогресс проекта «Финансы»", "91"],
      ["Прогресс проекта «Сайт»", "62"],
    ]);
  });

  it("asks for the days of the picked range, and a month has a bar for each week", async () => {
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Этот месяц" }));
    await waitFor(() => expect(overview).toHaveBeenLastCalledWith({ from: "2026-12-01T00:00:00.000Z", to: "2027-01-01T00:00:00.000Z" }));
    expect(screen.getByText("Декабрь 2026")).toBeTruthy();
    await waitFor(() => expect(bars("Выполнено задач по неделям")).toEqual([
        "01–61–6 дек.: 0 задач", "07–137–13 дек.: 0 задач", "014–2014–20 дек.: 0 задач", "2221–2721–27 дек.: 22 задачи", "28–3128–31 дек.",
      ]));
    // The table keeps the single days.
    expect(within(screen.getByRole("table", { hidden: true })).getAllByRole("row", { hidden: true })).toHaveLength(27);

    await user.click(screen.getByRole("button", { name: "Прошлый месяц" }));
    await waitFor(() => expect(overview).toHaveBeenLastCalledWith({ from: "2026-11-01T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z" }));
    expect(await screen.findByText("За это время задачи не завершались.")).toBeTruthy();
    expect(screen.getByText("За это время не было сессий фокуса.")).toBeTruthy();
  });

  it("a single day has its own numbers and stands among the six before it", async () => {
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Вчера" }));
    await waitFor(() => expect(value(/^Выполнено задач/)).toBe("4"));
    expect(overview).toHaveBeenCalledWith({ from: "2026-12-25T00:00:00.000Z", to: "2026-12-26T00:00:00.000Z" });
    expect(overview).toHaveBeenCalledWith({ from: "2026-12-19T00:00:00.000Z", to: "2026-12-26T00:00:00.000Z" });
    expect(screen.getByText("пятница, 25 декабря")).toBeTruthy();
    await waitFor(() => expect(bars("Выполнено задач по дням")).toHaveLength(7));
    expect(bars("Выполнено задач по дням")[6]).toContain("25 дек.: 4 задачи");
    expect(screen.queryByText(/Лучший день/)).toBeNull();
  });

  it("uses the days of the person's time zone", async () => {
    vi.setSystemTime(new Date("2026-12-26T21:00:00Z")); // Already the 27th in Tashkent.
    (api.auth.me as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "u1", name: "T", email: "t@x.y", timezone: "Asia/Tashkent" });
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Сегодня" }));
    await waitFor(() => expect(overview).toHaveBeenCalledWith({ from: "2026-12-26T19:00:00.000Z", to: "2026-12-27T19:00:00.000Z" }));
    expect(screen.getByText("воскресенье, 27 декабря")).toBeTruthy();
  });

  it("offers another try when the numbers cannot be loaded", async () => {
    overview.mockRejectedValue(new Error("offline"));
    renderPage();
    expect((await screen.findByRole("alert")).textContent).toContain("Не удалось загрузить аналитику");
    overview.mockImplementation(async (bounds) => answer(bounds));
    await user.click(screen.getByRole("button", { name: "Повторить" }));
    await waitFor(() => expect(value(/^Выполнено задач/)).toBe("22"));
  });

  it("phones choose the range from a menu", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("767"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    renderPage();
    await user.selectOptions(await screen.findByRole("combobox", { name: "Диапазон времени" }), "Прошлая неделя");
    await waitFor(() => expect(overview).toHaveBeenLastCalledWith({ from: "2026-12-14T00:00:00.000Z", to: "2026-12-21T00:00:00.000Z" }));
    expect(screen.queryByRole("group", { name: "Диапазон времени" })).toBeNull();
  });
});
