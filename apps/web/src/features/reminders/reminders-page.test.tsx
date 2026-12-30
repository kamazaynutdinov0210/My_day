import type { Reminder, ReminderStatus } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: { auth: { me: vi.fn() }, reminders: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() } },
}));
import { api } from "@/lib/api";
import { I18nProvider } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { RemindersPage } from "./reminders-page";

const m = api.reminders as unknown as Record<"list" | "create" | "update" | "remove", ReturnType<typeof vi.fn>>;

const reminder = (id: string, title: string, remindAt: string, o: Partial<Reminder> = {}): Reminder => ({
  id, userId: "u1", title, remindAt, channel: "BROWSER", status: "SCHEDULED", taskId: null, eventId: null, sentAt: null,
  createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", ...o,
});

/** What the "server" holds. It answers like the real one: oldest first, page by page. */
let stored: Reminder[];
const answer = async ({ status, page = 1, pageSize = 20 }: { status?: ReminderStatus[]; page?: number; pageSize?: number }) => {
  const all = stored.filter((r) => !status || status.includes(r.status)).sort((a, b) => a.remindAt.localeCompare(b.remindAt));
  return {
    items: all.slice((page - 1) * pageSize, page * pageSize),
    pagination: { page, pageSize, totalItems: all.length, totalPages: Math.max(1, Math.ceil(all.length / pageSize)) },
  };
};

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(["me"], { id: "u1", name: "Alex", timezone: "Asia/Tashkent" });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">
        <ToastProvider>
          <RemindersPage />
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}
const user = userEvent.setup();
const plain = (text: string | null | undefined) => text?.replace(/\s/g, " ") ?? "";
const lines = () => within(screen.getByRole("list")).getAllByRole("listitem").map((li) => plain(li.textContent));
const dialog = () => screen.getByRole("dialog");
const field = (name: RegExp) => within(dialog()).getByLabelText(name) as HTMLInputElement;

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
beforeEach(() => {
  // 12:20 on Saturday, December 26, in Tashkent.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T07:20:00Z") });
  stored = [
    reminder("r1", "Pay the internet bill", "2026-12-28T07:00:00.000Z", { channel: "EMAIL" }),
    reminder("r2", "Take the documents", "2026-12-27T04:00:00.000Z"),
    reminder("r3", "Water the plants", "2026-12-25T13:00:00.000Z", { status: "SENT" }),
    reminder("r4", "Call the bank", "2026-12-20T13:00:00.000Z", { status: "FAILED", channel: "TELEGRAM" }),
  ];
  Object.values(m).forEach((f) => f.mockReset().mockResolvedValue({}));
  m.list.mockImplementation(answer);
});
afterEach(() => {
  cleanup();
  delete window.myDayDesktop;
  useUi.setState({ request: null });
  vi.useRealTimers();
});

describe("Reminders page", () => {
  it("shows the coming ones, the next first, then those that are over, the latest first", async () => {
    show();
    await screen.findByText("Water the plants");
    expect(lines()).toEqual([
      "Take the documentsTomorrow, 9:00 AMIn the app",
      "Pay the internet billMonday, December 28, 12:00 PMBy email",
      "Earlier",
      "Water the plantsYesterday, 6:00 PMIn the appSent",
      "Call the bankSunday, December 20, 6:00 PMIn TelegramFailed",
    ]);
  });

  it("does not lose the coming ones behind many old ones", async () => {
    const old = Array.from({ length: 120 }, (_, i) => reminder(`old${i}`, `Old ${i}`, new Date(Date.parse("2026-01-01T00:00:00Z") + i * 3_600_000).toISOString(), { status: "SENT" }));
    stored = [...old, reminder("next", "Take the documents", "2026-12-27T04:00:00.000Z")];
    show();
    await screen.findByText("Old 119");
    expect(lines()[0]).toMatch(/^Take the documents/);
    expect(lines()[2]).toMatch(/^Old 119/);
    // The last page holds 20 of them; the one before comes with it.
    expect(screen.getByText("Old 50")).toBeTruthy();
    expect(screen.queryByText("Old 49")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Load more" }));
    await screen.findByText("Old 0");
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
    expect(lines()).toHaveLength(122);
  });

  it("writes a new one, by default for the next full hour", async () => {
    show();
    await screen.findByText("Take the documents");
    await user.click(screen.getByRole("button", { name: "Reminder" }));
    expect(field(/When|Remind at/).value).toBe("2026-12-26T13:00");
    await user.type(field(/What to remind/), "Buy bread");
    await user.click(within(dialog()).getByRole("button", { name: "Create reminder" }));
    await waitFor(() => expect(m.create).toHaveBeenCalledWith({ title: "Buy bread", remindAt: "2026-12-26T08:00:00.000Z", channel: "BROWSER" }));
    expect(await screen.findByText("Reminder created")).toBeTruthy();
  });

  it("takes over what was typed elsewhere and asks before it is dropped", async () => {
    act(() => useUi.getState().ask({ href: "/reminders", open: "new", title: "Buy bread" }));
    show();
    expect(field(/What to remind/).value).toBe("Buy bread");
    await user.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    expect(within(dialog()).getByText(/unsaved changes/)).toBeTruthy();
  });

  it("opens the reminder the assistant has just added", async () => {
    act(() => useUi.getState().ask({ href: "/reminders", open: "r1" }));
    show();
    await waitFor(() => expect(field(/What to remind/).value).toBe("Pay the internet bill"));
    expect(field(/Remind at/).value).toBe("2026-12-28T12:00");
  });

  it("changes a coming one; with a new time it is scheduled again", async () => {
    show();
    await user.click(await screen.findByRole("button", { name: "Edit reminder Take the documents" }));
    await user.selectOptions(field(/How to remind/), "EMAIL");
    await user.click(within(dialog()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(m.update).toHaveBeenLastCalledWith("r2", { title: "Take the documents", channel: "EMAIL" }));

    await user.click(await screen.findByRole("button", { name: "Edit reminder Take the documents" }));
    await user.clear(field(/Remind at/));
    await user.type(field(/Remind at/), "2026-12-26T12:00");
    expect(within(dialog()).getByText(/This time has passed/)).toBeTruthy();
    await user.clear(field(/Remind at/));
    await user.type(field(/Remind at/), "2026-12-29T08:30");
    await user.click(within(dialog()).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(m.update).toHaveBeenLastCalledWith("r2", { title: "Take the documents", channel: "BROWSER", remindAt: "2026-12-29T03:30:00.000Z", status: "SCHEDULED" }),
    );
  });

  it("does not offer ways that never arrive", async () => {
    stored = [reminder("r1", "Call the bank", "2026-12-28T07:00:00.000Z", { channel: "TELEGRAM" })];
    const { unmount } = show();
    const options = () => within(field(/How to remind/)).getAllByRole<HTMLOptionElement>("option", { hidden: true }).map((o) => [o.textContent, o.disabled]);
    await user.click(await screen.findByRole("button", { name: /Call the bank/ }));
    expect(within(dialog()).getByText(/does not work yet/)).toBeTruthy();
    expect(options()).toEqual([["In the app", false], ["By email", false], ["In Telegram (not available yet)", true]]);
    unmount();

    // The desktop app has no mail server.
    window.myDayDesktop = {} as typeof window.myDayDesktop;
    show();
    await user.click(await screen.findByRole("button", { name: /Call the bank/ }));
    expect(options()[1]).toEqual(["By email (not available yet)", true]);
  });

  it("removes one that is over, with a way back", async () => {
    show();
    await user.click(await screen.findByRole("button", { name: "Delete reminder Water the plants" }));
    expect(screen.queryByText("Water the plants")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByText("Water the plants")).toBeTruthy();
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("removes a coming one from its form", async () => {
    show();
    await user.click(await screen.findByRole("button", { name: "Edit reminder Take the documents" }));
    await user.click(within(dialog()).getByRole("button", { name: "Delete" }));
    await user.click(within(dialog()).getByRole("button", { name: "Yes, delete" }));
    expect(screen.queryByText("Take the documents")).toBeNull();
    expect(screen.getByText("Reminder deleted")).toBeTruthy();
  });

  it("says that nothing is ahead when only old ones are left", async () => {
    stored = stored.filter((r) => r.status !== "SCHEDULED");
    show();
    await screen.findByText("Water the plants");
    expect(lines()[0]).toBe("No reminders ahead");
  });

  it("invites to write the first one, and offers to try again after an error", async () => {
    m.list.mockRejectedValue(new Error("Offline"));
    show();
    expect(await screen.findByText("Failed to load reminders")).toBeTruthy();
    stored = [];
    m.list.mockImplementation(answer);
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await user.click(await screen.findByRole("button", { name: "New reminder" }));
    expect(dialog()).toBeTruthy();
  });
});
