"use client";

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

/**
 * Clears an item's reminders from the notification shade once it was dealt with in the app
 * (checked, 실패, a round skipped, moved), as tapping a button on the notification does.
 */
export async function closeItemNotifications(itemId: string) {
  await clearReminders([itemId]);
}

/** Asks the service worker to clear these items' reminders (and any from before `before`). */
export async function clearReminders(itemIds: string[], before?: string) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const worker = reg?.active ?? navigator.serviceWorker?.controller;
    worker?.postMessage({ type: "clear-reminders", itemIds, before: before ?? null });
  } catch {
    /* not supported here */
  }
}
