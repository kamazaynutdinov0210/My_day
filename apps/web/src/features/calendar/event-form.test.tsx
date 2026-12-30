import type { CalendarEvent } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: { calendar: { getEvent: vi.fn(), createEvent: vi.fn(), updateEvent: vi.fn(), setOccurrenceOverride: vi.fn(), removeOccurrenceOverride: vi.fn(), removeEvent: vi.fn() } },
}));
import { api } from "@/lib/api";
import { EventForm, type EventDraft } from "./event-form";

const calendar = api.calendar as unknown as Record<"getEvent" | "createEvent" | "updateEvent" | "setOccurrenceOverride" | "removeOccurrenceOverride" | "removeEvent", ReturnType<typeof vi.fn>>;
const event = (o: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: "e1", userId: "u", title: "Standup", description: null, startAt: "2026-12-28T04:00:00.000Z", endAt: "2026-12-28T04:30:00.000Z",
  timezone: "Asia/Tashkent", location: null, category: "OTHER", priority: "MEDIUM", status: "SCHEDULED", recurrenceFreq: "NONE",
  recurrenceRule: null, projectId: null, createdAt: "", updatedAt: "", ...o,
} as CalendarEvent);
const weekly = event({ recurrenceFreq: "WEEKLY", occurrenceStartAt: "2026-12-28T04:00:00.000Z" });
const onDone = vi.fn();

function open(e: CalendarEvent | EventDraft) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}><ToastProvider>
      <EventForm event={e} tz="Asia/Tashkent" onDone={onDone} onCancel={vi.fn()} onDirtyChange={vi.fn()} />
    </ToastProvider></QueryClientProvider>,
  );
}
const value = (label: RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value;
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));

beforeEach(() => {
  onDone.mockReset();
  Object.values(calendar).forEach((f) => f.mockReset().mockResolvedValue({}));
});
afterEach(cleanup);

describe("event form", () => {
  it("sends only the changed fields of a single event", async () => {
    open(event());
    type(/Название события/, "Planning");
    save();
    await waitFor(() => expect(calendar.updateEvent).toHaveBeenCalledWith("e1", { title: "Planning" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it("rejects an end before the start", () => {
    open(event());
    type(/Конец/, "2026-12-28T08:00");
    expect(screen.getByRole("alert").textContent).toBe("Конец должен быть позже начала.");
    expect((screen.getByRole("button", { name: "Сохранить" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("moves the end along with the start, also after the field was empty for a moment", () => {
    open(event());
    type(/Начало/, "2026-12-28T11:15");
    expect(value(/Конец/)).toBe("2026-12-28T11:45");
    type(/Начало/, "");
    type(/Начало/, "2026-12-29T10:00");
    expect(value(/Конец/)).toBe("2026-12-29T10:30");
  });

  it("creates an event from a draft, with its type, repetition and project", async () => {
    const created = event({ id: "new" });
    calendar.createEvent.mockResolvedValue(created);
    open({ startAt: "2026-12-28T04:00:00.000Z", endAt: "2026-12-28T05:30:00.000Z", title: "Report", category: "FOCUS", projectId: "p1" });
    type(/Место/, "Home");
    type(/Повтор/, "WEEKLY");
    fireEvent.click(screen.getByRole("button", { name: "Создать событие" }));
    await waitFor(() => expect(calendar.createEvent).toHaveBeenCalledWith({
      title: "Report", startAt: "2026-12-28T04:00:00.000Z", endAt: "2026-12-28T05:30:00.000Z", timezone: "Asia/Tashkent",
      category: "FOCUS", recurrenceFreq: "WEEKLY", location: "Home", projectId: "p1",
    }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(created));
  });

  it("puts a moved occurrence back into its series", async () => {
    open({ ...weekly, isOverride: true, startAt: "2026-12-28T06:00:00.000Z", endAt: "2026-12-28T06:30:00.000Z" });
    expect(screen.queryByLabelText("Тип")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Вернуть как в серии" }));
    await waitFor(() => expect(calendar.removeOccurrenceOverride).toHaveBeenCalledWith("e1", "2026-12-28T04:00:00.000Z"));
  });

  it("asks before a whole series is deleted", async () => {
    calendar.getEvent.mockResolvedValue(weekly);
    open(weekly);
    fireEvent.click(screen.getByRole("button", { name: "Всю серию" }));
    fireEvent.click(await screen.findByRole("button", { name: "Удалить всю серию" }));
    expect(screen.getByText("Удалить все события серии?")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("changes one occurrence through an override, with both times", async () => {
    open(weekly);
    type(/Конец/, "2026-12-28T10:00");
    save();
    await waitFor(() => expect(calendar.setOccurrenceOverride).toHaveBeenCalledWith("e1", "2026-12-28T04:00:00.000Z", {
      startAt: "2026-12-28T04:00:00.000Z", endAt: "2026-12-28T05:00:00.000Z",
    }));
    expect(calendar.updateEvent).not.toHaveBeenCalled();
  });

  it("edits the series from its own first event and keeps typed text when the scope changes", async () => {
    calendar.getEvent.mockResolvedValue(event({ recurrenceFreq: "WEEKLY", startAt: "2026-12-07T04:00:00.000Z", endAt: "2026-12-07T04:30:00.000Z" }));
    open(weekly);
    type(/Название события/, "Daily sync");
    fireEvent.click(screen.getByRole("button", { name: "Всю серию" }));
    await waitFor(() => expect((screen.getByLabelText(/Начало/) as HTMLInputElement).value).toBe("2026-12-07T09:00"));
    expect((screen.getByLabelText(/Название события/) as HTMLInputElement).value).toBe("Daily sync");
    type(/Повтор/, "DAILY");
    save();
    await waitFor(() => expect(calendar.updateEvent).toHaveBeenCalledWith("e1", {
      title: "Daily sync", recurrenceFreq: "DAILY", recurrenceRule: null,
    }));
  });
});
