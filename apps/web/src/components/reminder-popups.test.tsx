import type { Notification } from "@my-day/types";
import { QueryClient, QueryClientProvider, focusManager, onlineManager } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn() }));
const notifications = vi.hoisted(() => ({ list: vi.fn(), markRead: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api", () => ({ api: { notifications } }));
import type { MyDayDesktop, PopupTarget } from "@/lib/desktop";
import { I18nProvider } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { ReminderPopups } from "./reminder-popups";

const note = (id: string, title: string, o: Partial<Notification> = {}): Notification => ({
  id, userId: "u1", type: "REMINDER", title, message: `Reminder: ${title}`, priority: "NORMAL", read: false, entityType: "REMINDER", entityId: "r1",
  createdAt: "2026-12-28T03:00:00.000Z", expiresAt: null, readAt: null, ...o,
});
const answer = (...items: Notification[]) => ({ items, pagination: { page: 1, pageSize: 50, totalItems: items.length, totalPages: 1 } });

/** The desktop program: what it was given to show, and a click on one of its pop-ups. */
const show = vi.fn(async () => undefined);
let click: ((target: PopupTarget) => void) | null;
let client: QueryClient;

async function open(locale: "en" | "ru" = "en") {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["notifications-unread"], { count: 0 });
  client.setQueryData(["reminders", "coming"], []);
  const page = render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale={locale}>
        <ReminderPopups />
      </I18nProvider>
    </QueryClientProvider>,
  );
  await act(() => vi.advanceTimersByTimeAsync(0));
  return page;
}
const stale = (key: string[]) => client.getQueryState(key)?.isInvalidated;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  notifications.list.mockResolvedValue(answer());
  notifications.markRead.mockResolvedValue({});
  click = null;
  window.myDayDesktop = {
    isDesktop: true,
    reminders: {
      show,
      onOpen: (listener: (target: PopupTarget) => void) => {
        click = listener;
        return () => (click = null);
      },
    },
  } as unknown as MyDayDesktop;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete window.myDayDesktop;
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  useUi.setState({ unsaved: false, addOpen: false, paletteOpen: false });
});

describe("Pop-ups of the desktop program", () => {
  it("are not asked for in a browser", async () => {
    delete window.myDayDesktop;
    await open();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(notifications.list).not.toHaveBeenCalled();
  });

  it("get every unread reminder in the language of the app, with the page that belongs to it", async () => {
    notifications.list.mockResolvedValue(
      answer(note("n2", "Habit reminder: Читать", { message: 'Time for your habit "Читать"', entityType: "HABIT", entityId: "h1" }), note("n1", "Позвонить маме")),
    );
    await open("ru");
    expect(notifications.list).toHaveBeenCalledWith({ read: false, type: ["REMINDER"], pageSize: 50 });
    expect(show).toHaveBeenLastCalledWith({
      heading: "Напоминания",
      close: "Закрыть",
      notes: [
        { id: "n2", title: "Пора заняться привычкой: Читать", body: "Напоминание", path: "/habits", createdAt: "2026-12-28T03:00:00.000Z" },
        { id: "n1", title: "Позвонить маме", body: "Напоминание", path: "/reminders", createdAt: "2026-12-28T03:00:00.000Z" },
      ],
    });
  });

  it("come within 15 seconds, also with the window minimised and without internet", async () => {
    await open();
    focusManager.setFocused(false);
    onlineManager.setOnline(false);
    notifications.list.mockResolvedValue(answer(note("n1", "Call mum")));
    await act(() => vi.advanceTimersByTimeAsync(15_100));
    expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ notes: [expect.objectContaining({ id: "n1", title: "Call mum" })] }));
  });

  it("make the bell count again at once", async () => {
    await open();
    client.setQueryData(["notifications-unread"], { count: 0 });
    notifications.list.mockResolvedValue(answer(note("n1", "Call mum")));
    await act(() => vi.advanceTimersByTimeAsync(15_100));
    expect(stale(["notifications-unread"])).toBe(true);
  });

  it("open their page on a click, and the reminder counts as read", async () => {
    await open();
    client.setQueryData(["notifications-unread"], { count: 1 });
    await act(async () => click!({ id: "n1", path: "/reminders" }));
    expect(router.push).toHaveBeenCalledWith("/reminders");
    expect(notifications.markRead).toHaveBeenCalledWith("n1");
    expect(stale(["notifications-unread"])).toBe(true);
    // The list on that page must not go on saying that the reminder is still to come.
    expect(stale(["reminders", "coming"])).toBe(true);
  });

  it("open the list when one pop-up stood for several, and all of them stay unread", async () => {
    await open();
    await act(async () => click!({ id: null, path: "/notifications" }));
    expect(router.push).toHaveBeenCalledWith("/notifications");
    expect(notifications.markRead).not.toHaveBeenCalled();
  });

  it("never throw away what is being typed: the form stays, and the reminder waits at the bell", async () => {
    await open();
    useUi.setState({ unsaved: true });
    await act(async () => click!({ id: "n1", path: "/reminders" }));
    expect(router.push).not.toHaveBeenCalled();
    expect(notifications.markRead).not.toHaveBeenCalled();
  });

  it("do not open a page behind the search or the quick task form", async () => {
    await open();
    useUi.setState({ addOpen: true, paletteOpen: true });
    await act(async () => click!({ id: "n1", path: "/reminders" }));
    expect(useUi.getState()).toMatchObject({ addOpen: false, paletteOpen: false });
  });

  it("are no longer listened to after signing out", async () => {
    const page = await open();
    expect(click).not.toBeNull();
    page.unmount();
    expect(click).toBeNull();
  });
});
