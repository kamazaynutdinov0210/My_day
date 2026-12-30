import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

type Handler = (event: Record<string, unknown>) => void;

/** Runs public/sw.js with a made-up browser around it. */
function start() {
  const on: Record<string, Handler> = {};
  const showNotification = vi.fn<(title: string, options: { data: { url: string } }) => Promise<void>>(async () => {});
  const openWindow = vi.fn<(url: string) => Promise<void>>(async () => {});
  const self = {
    addEventListener: (type: string, handler: Handler) => void (on[type] = handler),
    registration: { showNotification },
    clients: { matchAll: async () => [], openWindow },
  };
  new Function("self", readFileSync("public/sw.js", "utf8"))(self);
  const send = async (type: string, event: Record<string, unknown>) => {
    let work: unknown;
    on[type]!({ ...event, waitUntil: (promise: unknown) => void (work = promise) });
    await work;
  };
  return { send, showNotification, openWindow };
}

describe("The service worker", () => {
  it("opens My Day when a reminder is clicked, although the reminders worker sends /today", async () => {
    const { send, showNotification, openWindow } = start();
    await send("push", { data: { json: () => ({ title: "Take the documents", url: "/today" }) } });
    const [title, options] = showNotification.mock.calls[0]!;
    expect(title).toBe("Take the documents");
    await send("notificationclick", { notification: { close: () => {}, data: options.data } });
    expect(openWindow).toHaveBeenCalledWith("/");
  });

  it("goes to any other page as it is sent, and to My Day without one", async () => {
    const { send, showNotification, openWindow } = start();
    await send("push", { data: { json: () => ({ title: "Meeting", url: "/calendar" }) } });
    await send("push", { data: null });
    for (const [, options] of showNotification.mock.calls) await send("notificationclick", { notification: { close: () => {}, data: options.data } });
    expect(openWindow.mock.calls).toEqual([["/calendar"], ["/"]]);
  });
});
