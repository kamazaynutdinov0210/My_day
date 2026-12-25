import type { CalendarEvent } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: { calendar: { getEvent: vi.fn(), updateEvent: vi.fn(), setOccurrenceOverride: vi.fn(), removeEvent: vi.fn() } },
}));
import { api } from "@/lib/api";
import { EventForm } from "./event-form";

const calendar = api.calendar as unknown as Record<"getEvent" | "updateEvent" | "setOccurrenceOverride" | "removeEvent", ReturnType<typeof vi.fn>>;
const event = (o: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: "e1", userId: "u", title: "Standup", description: null, startAt: "2026-12-28T04:00:00.000Z", endAt: "2026-12-28T04:30:00.000Z",
  timezone: "Asia/Tashkent", location: null, category: "OTHER", priority: "MEDIUM", status: "SCHEDULED", recurrenceFreq: "NONE",
  recurrenceRule: null, projectId: null, createdAt: "", updatedAt: "", ...o,
} as CalendarEvent);
const weekly = event({ recurrenceFreq: "WEEKLY", occurrenceStartAt: "2026-12-28T04:00:00.000Z" });
const onDone = vi.fn();

function open(e: CalendarEvent) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}><ToastProvider>
      <EventForm event={e} tz="Asia/Tashkent" onDone={onDone} onCancel={vi.fn()} onDirtyChange={vi.fn()} />
    </ToastProvider></QueryClientProvider>,
  );
}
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
    fireEvent.click(screen.getByLabelText("Всю серию"));
    await waitFor(() => expect((screen.getByLabelText(/Начало/) as HTMLInputElement).value).toBe("2026-12-07T09:00"));
    expect((screen.getByLabelText(/Название события/) as HTMLInputElement).value).toBe("Daily sync");
    type(/Повтор/, "DAILY");
    save();
    await waitFor(() => expect(calendar.updateEvent).toHaveBeenCalledWith("e1", {
      title: "Daily sync", recurrenceFreq: "DAILY", recurrenceRule: null,
    }));
  });
});
