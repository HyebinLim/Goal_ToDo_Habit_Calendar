"use client";

import { reminderTag } from "./reminders";

import { useSyncExternalStore } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

let initialised = false;
export function initPwa() {
  if (initialised || typeof window === "undefined") return;
  initialised = true;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installed = true;
    emit();
  });
  if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
}

export function isStandalone() {
  if (typeof window === "undefined") return false;
  return (
    installed ||
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

type State = { canInstall: boolean; standalone: boolean };
let snapshot: State = { canInstall: false, standalone: false };
function getSnapshot(): State {
  const next = { canInstall: Boolean(deferred), standalone: isStandalone() };
  if (next.canInstall !== snapshot.canInstall || next.standalone !== snapshot.standalone) {
    snapshot = next;
  }
  return snapshot;
}
const serverSnapshot: State = { canInstall: false, standalone: false };

export function useInstallState() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getSnapshot,
    () => serverSnapshot,
  );
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  await deferred.prompt();
  const choice = await deferred.userChoice;
  deferred = null;
  emit();
  return choice.outcome === "accepted";
}

/** What a reminder notification refers to, so its buttons can act on it. */
export interface ReminderTarget {
  itemId: string;
  date: string;
  origin: string;
  /** "supabase": the service worker can save directly; "local": the open app must do it. */
  mode: "supabase" | "local";
  /** Notification buttons (habits 완료 / 실패, todos 완료 / 미루기). */
  buttons?: { action: string; title: string }[];
}

/**
 * Show a system notification (via the service worker when available).
 * With a reminder target it gets 완료 / 실패 buttons (and 연기 where the
 * platform allows a third one); tapping the notification itself opens the
 * app with a sheet to pick a postpone date.
 */
export async function showSystemNotification(
  title: string,
  body: string,
  tag: string,
  reminder?: ReminderTarget,
) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  const options: NotificationOptions & { actions?: { action: string; title: string }[] } = {
    body,
    tag,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    data: { url: "/", reminder },
  };
  // A later reminder of the same item and day replaces the earlier one, and still rings.
  if (reminder) (options as { renotify?: boolean }).renotify = true;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      if (reminder) {
        options.actions = reminder.buttons ?? [
          { action: "done", title: "✅ 완료" },
          { action: "fail", title: "❌ 실패" },
        ];
      }
      await reg.showNotification(title, options);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

/** Whether an OS notification is one of an item's reminders (any day), and which day. */
function reminderOf(n: Notification): { itemId: string; date: string | null } | null {
  const r = (n.data as { reminder?: { itemId?: string; date?: string } } | null)?.reminder;
  if (r?.itemId) return { itemId: r.itemId, date: r.date ?? null };
  const m = /^(?:todo|habit)-(.+)-(\d{4}-\d{2}-\d{2})$/.exec(n.tag ?? "");
  if (m) return { itemId: m[1], date: m[2] };
  const old = (n.tag ?? "").split("|"); // before the tags were unified
  return old.length === 3 ? { itemId: old[0], date: old[1] } : null;
}

async function readyRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  // ready never settles without a worker; don't wait forever for one.
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 3000)),
  ]);
}

/**
 * Closes an item's reminders in the OS notification shade the moment it is handled in the
 * app (완료, 실패, a round skipped, 미루기, 삭제). Done here and, as Android can miss a page's
 * close(), again inside the service worker. `kind` and `date` add an exact tag lookup.
 */
export async function closeItemNotifications(itemId: string, kind?: string, date?: string) {
  try {
    const reg = await readyRegistration();
    if (!reg) return;
    if (kind && date) {
      for (const n of await reg.getNotifications({ tag: reminderTag(kind, itemId, date) })) n.close();
    }
    for (const n of await reg.getNotifications()) if (reminderOf(n)?.itemId === itemId) n.close();
    (reg.active ?? navigator.serviceWorker.controller)?.postMessage({ type: "close-item", itemId });
  } catch {
    /* not supported here */
  }
}

/**
 * Opening the app / coming back to it: closes every reminder in the shade that is no longer
 * pending — done, failed, moved, deleted, or from an earlier day. `open` = today's items still
 * to do.
 */
export async function syncReminderNotifications(open: string[], today: string) {
  try {
    const reg = await readyRegistration();
    if (!reg) return;
    const keep = new Set(open);
    for (const n of await reg.getNotifications()) {
      const r = reminderOf(n);
      if (r && (!r.date || r.date < today || (r.date === today && !keep.has(r.itemId)))) n.close();
    }
    (reg.active ?? navigator.serviceWorker.controller)?.postMessage({ type: "sync-reminders", open, today });
  } catch {
    /* not supported here */
  }
}
