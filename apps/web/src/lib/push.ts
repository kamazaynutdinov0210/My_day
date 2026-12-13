import { api } from "@/lib/api";

/** Web Push helpers (V2-06). All network writes go through the typed API
 * client; this module only deals with browser APIs (Permission, SW, PushManager). */

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/** Ask for notification permission, subscribe this browser, and store the
 * subscription server-side. Throws with a user-readable message on failure
 * (including when Web Push is not configured on the deployment: the API
 * returns 503 for the VAPID public key). */
export async function enablePush(): Promise<void> {
  if (!isPushSupported()) throw new Error("This browser does not support push notifications.");
  const { publicKey } = await api.push.vapidPublicKey();

  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notification permission was not granted.");

  const registration = await navigator.serviceWorker.register("/sw.js");
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  });

  const json = subscription.toJSON();
  if (!subscription.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error("The browser returned an incomplete push subscription.");
  }
  await api.push.subscribe({
    endpoint: subscription.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
  });
}

/** Unsubscribe this browser locally and delete its server-side record. */
export async function disablePush(): Promise<void> {
  if (!isPushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration("/sw.js");
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  if (!subscription) return;

  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  const stored = await api.push.subscriptions().catch(() => []);
  const record = stored.find((s) => s.endpoint === endpoint);
  if (record) await api.push.unsubscribe(record.id);
}
