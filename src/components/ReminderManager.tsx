"use client";

import { useEffect, useRef } from "react";
import { nowMinutes, todayKey } from "@/lib/date";
import { dueReminders } from "@/lib/reminders";
import { syncPush } from "@/lib/push";
import { reminderButtons } from "@/lib/recurrence";
import { showSystemNotification } from "@/lib/pwa";
import { useData } from "./providers/DataProvider";
import { useSettings } from "./providers/SettingsProvider";

const FIRED_KEY = "gthc:fired-reminders";

function loadFired(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(FIRED_KEY) ?? "{}");
  } catch {
    return {};
  }
}

/**
 * Fires reminders while the app is open (foreground or background tab / installed PWA)
 * as system notifications with 완료 / 실패 (tapping one offers 연기). No in-app banner.
 *
 * An item can have several reminder times a day. Once the day is complete (or failed)
 * reminders stop — except items with several reminders but no count target, which keep
 * nudging at each time. With a count target, ✅ adds one check-in.
 */
export function ReminderManager() {
  const { occurrencesOn, ready, user } = useData();
  const { settings } = useSettings();
  const latest = useRef({ occurrencesOn, settings, user });

  useEffect(() => {
    latest.current = { occurrencesOn, settings, user };
  });

  // Server push (reminders with the app closed) follows the notification setting.
  const pushUser = ready && user && !user.demo ? user.id : null;
  useEffect(() => {
    if (pushUser) void syncPush(settings.notifications);
  }, [pushUser, settings.notifications]);

  useEffect(() => {
    if (!ready) return;
    const tick = () => {
      const { occurrencesOn, settings, user } = latest.current;
      const today = todayKey();
      const now = nowMinutes();
      const fired = loadFired();
      let changed = false;
      for (const { key, occ, title, body } of dueReminders(occurrencesOn(today), today, now)) {
        if (fired[key]) continue;
        fired[key] = Date.now();
        changed = true;
        // The same tag as the server push, so the phone shows it only once.
        if (settings.notifications) {
          void showSystemNotification(title, body, key, {
            itemId: occ.item.id,
            date: occ.date,
            origin: occ.origin,
            mode: user?.demo ? "local" : "supabase",
            buttons: reminderButtons(occ.item, occ.count),
          });
        }
      }
      if (changed) {
        // Keep only the last 3 days of fired keys.
        const cutoff = Date.now() - 3 * 86400000;
        for (const k of Object.keys(fired)) if (fired[k] < cutoff) delete fired[k];
        localStorage.setItem(FIRED_KEY, JSON.stringify(fired));
      }
    };
    // Reminders still in the notification shade for something already done or failed today
    // (handled on another device, or before this version): clear them.
    const tidy = async () => {
      try {
        const reg = await navigator.serviceWorker?.getRegistration();
        if (!reg) return;
        const today = todayKey();
        const settled = new Set(
          latest.current.occurrencesOn(today).filter((o) => o.done || o.failed).map((o) => o.item.id),
        );
        for (const n of await reg.getNotifications()) {
          const r = (n.data as { reminder?: { itemId?: string; date?: string } } | null)?.reminder;
          if (r?.itemId && (settled.has(r.itemId) || (r.date && r.date < today))) n.close();
        }
      } catch {
        /* not supported here */
      }
    };
    tick();
    void tidy();
    const id = setInterval(() => {
      tick();
      void tidy();
    }, 20000);
    return () => clearInterval(id);
  }, [ready]);

  return null;
}
