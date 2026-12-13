import type { Habit, HabitMatrixResponse, HabitStatsResponse } from "@my-day/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Recharts' ResponsiveContainer needs real layout measurements that jsdom
// cannot provide; stub the chart primitives (the page logic is under test).
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  LineChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Line: () => null,
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
}));

vi.mock("@/lib/api", () => ({
  api: {
    auth: { me: vi.fn() },
    habits: {
      list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), reorder: vi.fn(),
      setLog: vi.fn(), clearLog: vi.fn(), matrix: vi.fn(), stats: vi.fn(),
    },
  },
}));
import { api } from "@/lib/api";
import { HabitsPage } from "./habits-page";

const m = api as unknown as {
  auth: { me: ReturnType<typeof vi.fn> };
  habits: {
    list: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    reorder: ReturnType<typeof vi.fn>;
    setLog: ReturnType<typeof vi.fn>;
    clearLog: ReturnType<typeof vi.fn>;
    matrix: ReturnType<typeof vi.fn>;
    stats: ReturnType<typeof vi.fn>;
  };
};

const now = new Date();
const monthKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
const dim = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
const todayStr = `${monthKey}-${String(now.getUTCDate()).padStart(2, "0")}`;

const habit = (o: Partial<Habit> = {}): Habit => ({
  id: "h1", userId: "u1", name: "Meditation", icon: "✿", color: "#06b6d4",
  scheduleDays: [0, 1, 2, 3, 4, 5, 6], reminderTime: "07:00", position: 0,
  startDate: `${monthKey}-01T00:00:00.000Z`, archivedAt: null,
  createdAt: `${monthKey}-01T00:00:00.000Z`, updatedAt: `${monthKey}-01T00:00:00.000Z`,
  ...o,
});

function matrixData(): HabitMatrixResponse {
  const days = Array.from({ length: dim }, (_, i) => {
    const date = `${monthKey}-${String(i + 1).padStart(2, "0")}`;
    const isToday = date === todayStr;
    return { date, scheduled: 1, completed: isToday ? 1 : 0, completionRate: isToday ? 1 : date < todayStr ? 0 : null };
  });
  const cells = days.map((d) => ({
    habitId: "h1",
    date: d.date,
    status: (d.date === todayStr ? "COMPLETED" : d.date > todayStr ? "UPCOMING" : "MISSED") as HabitMatrixResponse["cells"][number]["status"],
    completed: d.date === todayStr,
  }));
  return {
    month: monthKey,
    habits: [habit()],
    days,
    cells,
    perHabit: { h1: { scheduled: dim, completed: 1, completionRate: 1 / dim, currentStreak: 1, longestStreak: 1 } },
  };
}

function statsData(): HabitStatsResponse {
  return {
    month: monthKey,
    overallCompletionRate: 0.5,
    weekly: [{ from: `${monthKey}-01`, to: `${monthKey}-07`, scheduled: 7, completed: 3, completionRate: 3 / 7 }],
    daily: matrixData().days,
    topHabits: [{ habit: habit(), stats: { scheduled: dim, completed: 1, completionRate: 1 / dim, currentStreak: 1, longestStreak: 1 } }],
    needsAttention: [],
    streaks: { h1: { current: 1, longest: 1 } },
  };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><HabitsPage /></QueryClientProvider>);
}

beforeEach(() => {
  Object.values(m.habits).forEach((f) => f.mockReset());
  m.auth.me.mockResolvedValue({ id: "u1", name: "T", email: "t@x.y", timezone: "UTC" });
  m.habits.list.mockResolvedValue([habit()]);
  m.habits.matrix.mockResolvedValue(matrixData());
  m.habits.stats.mockResolvedValue(statsData());
  m.habits.setLog.mockResolvedValue({ id: "log1" });
  m.habits.clearLog.mockResolvedValue({ deleted: true });
});
afterEach(cleanup);

describe("Habits page", () => {
  it("renders the matrix with the habit row and month navigation", async () => {
    renderPage();
    expect((await screen.findAllByText("Meditation")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Следующий месяц" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Предыдущий месяц" })).toBeTruthy();
  });

  it("clicking a completed cell clears the log", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findAllByText("Meditation");
    const cell = screen.getByRole("button", { name: /Снять отметку: Meditation/ });
    await user.click(cell);
    expect(m.habits.clearLog).toHaveBeenCalledWith("h1", todayStr);
  });

  it("shows the starter prompt when the user has no habits", async () => {
    m.habits.list.mockResolvedValue([]);
    m.habits.matrix.mockResolvedValue({ month: monthKey, habits: [], days: [], cells: [], perHabit: {} });
    m.habits.stats.mockResolvedValue({ month: monthKey, overallCompletionRate: null, weekly: [], daily: [], topHabits: [], needsAttention: [], streaks: {} });
    renderPage();
    expect(await screen.findByText(/стартовые привычки/i)).toBeTruthy();
  });
});
