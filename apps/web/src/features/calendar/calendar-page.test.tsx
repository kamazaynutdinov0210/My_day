import type { CalendarEvent } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: { users: { me: vi.fn() }, projects: { list: vi.fn() }, calendar: { events: vi.fn() } },
}));
import CalendarPage from "@/app/(app)/calendar/page";
import { api } from "@/lib/api";

const m = api as unknown as { users: { me: ReturnType<typeof vi.fn> }; calendar: { events: ReturnType<typeof vi.fn> } };

const event = (id: string, title: string, startAt: string): CalendarEvent => ({
  id, userId: "u1", title, description: null, startAt, endAt: new Date(Date.parse(startAt) + 3_600_000).toISOString(),
  timezone: "Asia/Tashkent", location: null, category: "OTHER", priority: "MEDIUM", status: "CONFIRMED", recurrenceFreq: "NONE",
  recurrenceRule: null, projectId: null, createdAt: "", updatedAt: "",
} as CalendarEvent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T07:00:00Z") });
  m.users.me.mockResolvedValue({ id: "u1", timezone: "Asia/Tashkent" });
  m.calendar.events.mockResolvedValue([
    event("e1", "Врач", "2026-11-30T05:00:00.000Z"),
    event("e2", "Отчёт", "2026-12-08T07:00:00.000Z"),
    event("e3", "Поездка", "2027-01-04T03:00:00.000Z"),
  ]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <CalendarPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

it("Next from 31 January opens February, not March", async () => {
  vi.setSystemTime(new Date("2027-01-31T07:00:00Z"));
  renderPage();
  expect(await screen.findByText(/январь 2027/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Вперёд" }));
  expect(await screen.findByText(/февраль 2027/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Вперёд" }));
  expect(await screen.findByText(/март 2027/)).toBeTruthy();
});

it("shows events on the grey days but counts only this month", async () => {
  renderPage();
  expect(await screen.findByText("Событий в этом месяце: 1")).toBeTruthy();
  expect(within(screen.getByRole("region", { name: /30 нояб/ })).getByText(/Врач/)).toBeTruthy();
  expect(within(screen.getByRole("region", { name: /4 янв/ })).getByText(/Поездка/)).toBeTruthy();
  expect(m.calendar.events).toHaveBeenLastCalledWith({ from: "2026-11-29T19:00:00.000Z", to: "2027-01-10T19:00:00.000Z" });
});
