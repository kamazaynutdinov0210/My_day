import type { Notification, User } from "@my-day/types";
import { ToastProvider } from "@my-day/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: { auth: { me: vi.fn() }, notifications: { list: vi.fn(), unreadCount: vi.fn(), markRead: vi.fn(), markAllRead: vi.fn() } },
}));
import { api } from "@/lib/api";
import { I18nProvider } from "@/lib/i18n";
import { NotificationsPage } from "./notifications-page";

const m = api.notifications as unknown as Record<"list" | "unreadCount" | "markRead" | "markAllRead", ReturnType<typeof vi.fn>>;
const notification = (id: string, title: string, createdAt: string, o: Partial<Notification> = {}): Notification => ({
  id, userId: "u1", type: "REMINDER", title, message: `Reminder: ${title}`, priority: "NORMAL", read: false, entityType: "REMINDER", entityId: null, createdAt, expiresAt: null, readAt: null, ...o,
});

/** What the "server" holds, the newest first. */
let stored: Notification[];
const answer = async ({ read, page = 1, pageSize = 20 }: { read?: boolean; page?: number; pageSize?: number }) => {
  const all = stored.filter((n) => read === undefined || n.read === read);
  return { items: all.slice((page - 1) * pageSize, page * pageSize), pagination: { page, pageSize, totalItems: all.length, totalPages: Math.max(1, Math.ceil(all.length / pageSize)) } };
};

function show(locale: "en" | "ru" = "en") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(["me"], { id: "u1", name: "Alex", timezone: "Asia/Tashkent" });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale={locale}>
        <ToastProvider>
          <NotificationsPage />
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}
const user = userEvent.setup();
const lines = () => within(screen.getByRole("list")).getAllByRole("listitem").map((li) => li.textContent?.replace(/\s/g, " "));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T07:20:00Z") });
  stored = [
    notification("n1", "Habit reminder: Gym", "2026-12-26T07:00:00Z", { message: 'Time for your habit "Gym"', entityType: "HABIT" }),
    notification("n2", "Take the documents", "2026-12-25T15:00:00Z", { priority: "URGENT" }),
    notification("n3", "New sign-in", "2026-12-20T04:00:00Z", { type: "SYSTEM", message: "From a new computer", entityType: null, read: true }),
  ];
  Object.values(m).forEach((f) => f.mockReset());
  vi.mocked(api.auth.me).mockResolvedValue({ id: "u1", name: "Alex", timezone: "Asia/Tashkent" } as User);
  m.list.mockImplementation(answer);
  m.unreadCount.mockImplementation(async () => ({ count: stored.filter((n) => !n.read).length }));
  m.markRead.mockImplementation(async (id: string) => void (stored = stored.map((n) => (n.id === id ? { ...n, read: true } : n))));
  m.markAllRead.mockImplementation(async () => void (stored = stored.map((n) => ({ ...n, read: true }))));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Notifications page", () => {
  it("shows what came, in the person's words, and what is new", async () => {
    show();
    await screen.findByText("Take the documents");
    expect(lines()).toEqual([
      "Time for your habit: GymToday, 12:00 PMReminderNew",
      "Take the documentsYesterday, 8:00 PMReminderUrgentNew",
      "New sign-inFrom a new computerSunday, December 20, 9:00 AMSystemRead",
    ]);
    expect(screen.getByText("2 unread")).toBeTruthy();
  });

  it("speaks Russian too, although the server writes in English", async () => {
    show("ru");
    expect(await screen.findByText("Пора заняться привычкой: Gym")).toBeTruthy();
    expect(screen.queryByText(/Time for your habit|Reminder:/)).toBeNull();
    expect(screen.getByText("2 непрочитанных")).toBeTruthy();
  });

  it("marks one as read", async () => {
    show();
    await user.click(await screen.findByRole("button", { name: "Mark as read: Take the documents" }));
    expect(m.markRead).toHaveBeenCalledWith("n2");
    expect(await screen.findByText("1 unread")).toBeTruthy();
    await waitFor(() => expect(lines()[1]).toMatch(/Read$/));
  });

  it("marks all as read, and then has nothing left to mark", async () => {
    show();
    await screen.findByText("2 unread");
    const all = screen.getByRole<HTMLButtonElement>("button", { name: "Mark all as read" });
    await user.click(all);
    expect(await screen.findByText("You're all caught up.")).toBeTruthy();
    expect(all.disabled).toBe(true);
  });

  it("can show only the unread ones", async () => {
    show();
    await screen.findByText("New sign-in");
    await user.click(screen.getByRole("button", { name: "Unread" }));
    await waitFor(() => expect(screen.queryByText("New sign-in")).toBeNull());
    expect(lines()).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(await screen.findByText("No unread notifications")).toBeTruthy();
  });

  it("reaches older ones", async () => {
    stored = Array.from({ length: 60 }, (_, i) => notification(`n${i}`, `Note ${i}`, "2026-12-20T04:00:00Z"));
    show();
    await screen.findByText("Note 49");
    expect(screen.queryByText("Note 50")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Note 59")).toBeTruthy();
  });

  it("offers to try again after an error, and says when there is nothing yet", async () => {
    m.list.mockRejectedValueOnce(new Error("Offline"));
    stored = [];
    show();
    expect(await screen.findByText("Failed to load notifications")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No notifications yet")).toBeTruthy();
  });
});

describe("The number of unread notifications", () => {
  it("notices a new one while the page stays open", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-26T07:20:00Z") });
    stored = [];
    show();
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByText("No notifications yet")).toBeTruthy();
    stored = [notification("n1", "Take the documents", "2026-12-26T07:20:30Z")];
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(screen.getByText("1 unread")).toBeTruthy();
    expect(screen.getByText("Take the documents")).toBeTruthy();
  });
});
