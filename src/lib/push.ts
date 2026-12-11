"use client";

/** Server push (reminders with the app closed) is on when a VAPID public key is configured. */
export const PUSH_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/**
 * Keeps this browser's push subscription in step with the notification setting:
 * subscribes and registers it with the server when enabled, removes it when not.
 * Returns whether push is active.
 */
export async function syncPush(enabled: boolean): Promise<boolean> {
  if (!PUSH_PUBLIC_KEY || typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return false;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return false;
    const existing = await reg.pushManager.getSubscription();
    if (!enabled || Notification.permission !== "granted") {
      if (existing) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: existing.endpoint }),
        }).catch(() => {});
        await existing.unsubscribe().catch(() => {});
      }
      return false;
    }
    const sub =
      existing ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUSH_PUBLIC_KEY) }));
    const res = await fetch("/api/push/subscribe", {
      method: "POST",
      redirect: "manual", // signed out: the login redirect must not count as success
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...sub.toJSON(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
