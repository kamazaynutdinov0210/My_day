import type { CalendarEvent } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: { auth: { me: vi.fn() }, calendar: { events: vi.fn(), createEvent: vi.fn() } },
}));
import { api } from "@/lib/api";
import { useUi } from "@/stores/ui";
import { CalendarPage } from "./calendar-page";

const m = api as unknown as {
  auth: { me: ReturnType<typeof vi.fn> };
  calendar: Record<"events" | "createEvent", ReturnType<typeof vi.fn>>;
};

const event = (id: string, title: string, startAt: string): CalendarEvent => ({
  id, userId: "u1", title, description: null, startAt, endAt: new Date(Date.parse(startAt) + 3_600_000).toISOString(),
  timezone: "Asia/Tashkent", location: null, category: "OTHER", priority: "MEDIUM", status: "CONFIRMED", recurrenceFreq: "NONE",
  recurrenceRule: null, projectId: null, createdAt: "", updatedAt: "",
} as CalendarEvent);

beforeAll(() => {
  // jsdom has neither smooth scrolling nor modal dialogs.
  Element.prototype.scrollTo = () => undefined;
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => {
  // A Friday, noon in Tashkent.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T07:00:00Z") });
  m.auth.me.mockResolvedValue({ id: "u1", timezone: "Asia/Tashkent" });
  m.calendar.createEvent.mockReset();
  m.calendar.events.mockReset().mockResolvedValue([
    event("e1", "Врач", "2026-11-30T05:00:00.000Z"),
    event("e2", "Отчёт", "2026-12-08T07:00:00.000Z"),
    event("e3", "Созвон", "2026-12-22T04:00:00.000Z"),
    event("e4", "Поездка", "2027-01-04T03:00:00.000Z"),
  ]);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

function renderPage(view?: string) {
  if (view) localStorage.setItem("my-day:calendar-view", view);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <CalendarPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

it("Next from 31 January opens February, not March", () => {
  vi.setSystemTime(new Date("2027-01-31T07:00:00Z"));
  renderPage("month");
  expect(title()).toMatch(/Январь 2027/);
  press("Вперёд");
  expect(title()).toMatch(/Февраль 2027/);
  press("Вперёд");
  expect(title()).toMatch(/Март 2027/);
});

it("shows events on the grey days but counts only this month", async () => {
  renderPage("month");
  expect(await screen.findByText(/Событий в этом месяце: 2$/)).toBeTruthy();
  expect(within(screen.getByRole("region", { name: /30 нояб/ })).getByText("Врач")).toBeTruthy();
  expect(within(screen.getByRole("region", { name: /4 янв/ })).getByText("Поездка")).toBeTruthy();
  expect(m.calendar.events).toHaveBeenLastCalledWith({ from: "2026-11-29T19:00:00.000Z", to: "2027-01-10T19:00:00.000Z" });
});

it("opens on this week, and the number of a day leads to that day", async () => {
  renderPage();
  expect(title()).toMatch(/21–27 декабря/);
  const tuesday = screen.getByRole("region", { name: /22 дек/ });
  expect(await within(tuesday).findByRole("button", { name: /Открыть событие: Созвон, 09:00–10:00/ })).toBeTruthy();
  press(/Открыть день: вт 22, декабрь/);
  expect(title()).toMatch(/Вторник, 22 декабря/);
  // The choice is kept for the next visit.
  expect(localStorage.getItem("my-day:calendar-view")).toBe("day");
});

it("a week without events takes the focus itself, so the keyboard can scroll it", async () => {
  renderPage();
  await screen.findByRole("button", { name: /Созвон/ });
  expect(screen.queryByRole("group", { name: "Календарь" })).toBeNull();
  press("Назад");
  await waitFor(() => expect(screen.getByRole("group", { name: "Календарь" }).tabIndex).toBe(0));
});

it("creates the event that another page asked for, on the day that is open", async () => {
  m.calendar.createEvent.mockResolvedValue(event("e9", "Ужин", "2026-12-25T08:00:00.000Z"));
  renderPage();
  await screen.findByRole("button", { name: /Созвон/ });
  act(() => useUi.getState().ask({ href: "/calendar", open: "new", title: "Ужин" }));
  expect((await screen.findByLabelText<HTMLInputElement>("Название события")).value).toBe("Ужин");
  // The next full hour.
  expect(screen.getByLabelText<HTMLInputElement>("Начало").value).toBe("2026-12-25T13:00");
  press("Создать событие");
  await waitFor(() =>
    expect(m.calendar.createEvent).toHaveBeenCalledWith({
      title: "Ужин",
      startAt: "2026-12-25T08:00:00.000Z",
      endAt: "2026-12-25T09:00:00.000Z",
      timezone: "Asia/Tashkent",
      category: "OTHER",
      recurrenceFreq: "NONE",
    }),
  );
  expect(await screen.findByText("Событие создано")).toBeTruthy();
});

it("goes to the day of an event from the search and opens it", async () => {
  renderPage();
  act(() => useUi.getState().ask({ href: "/calendar", open: "e4", at: "2027-01-04T03:00:00.000Z" }));
  expect((await screen.findByLabelText<HTMLInputElement>("Название события")).value).toBe("Поездка");
  expect(title()).toMatch(/4–10 января 2027/);
});
