/* My Day service worker (V2-06 Web Push).
 * Handles push events from the reminders worker and opens the target URL
 * when the notification is clicked. No caching/offline behavior: the app is
 * online-first and this worker exists for push delivery only. */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let payload = { title: "My Day", body: "", url: "/" };
  try {
    payload = { ...payload, ...(event.data ? event.data.json() : {}) };
  } catch {
    // Non-JSON push payload: fall back to the defaults above.
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || "My Day", {
      body: payload.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: payload.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  // The reminders worker sends "/today", but My Day is the start page.
  const target = url === "/today" ? "/" : url;
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = clients.find((client) => "focus" in client);
      if (existing) {
        await existing.focus();
        if ("navigate" in existing) await existing.navigate(target);
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});
