"use client";

import { useEffect, useRef } from "react";
import { nowMinutes, todayKey } from "@/lib/date";
import { dueReminders } from "@/lib/reminders";
import { syncPush } from "@/lib/push";
import { showSystemNotification } from "@/lib/pwa";
import { useData } from "./providers/DataProvider";
import { useSettings } from "./providers/SettingsProvider";
import { useToast } from "./providers/ToastProvider";
import { openReminderSheet } from "./ReminderActions";
import { targetOf } from "@/lib/recurrence";

const FIRED_KEY = "gthc:fired-reminders";

function loadFired(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(FIRED_KEY) ?? "{}");
  } catch {
    return {};
  }
}

/**
 * Fires reminders while the app is open (foreground or background tab / installed PWA).
 * Shows an in-app toast and, when permitted, a system notification with 완료 / 실패 / 연기.
 *
 * An item can have several reminder times a day. Once the day is complete (or failed)
 * reminders stop — except items with several reminders but no count target, which keep
 * nudging at each time. With a count target, ✅ adds one check-in.
 */
export function ReminderManager() {
  const { occurrencesOn, ready, user, setStatus, checkIn } = useData();
  const { settings } = useSettings();
  const toast = useToast();
  const latest = useRef({ occurrencesOn, settings, toast, user, setStatus, checkIn });

  useEffect(() => {
    latest.current = { occurrencesOn, settings, toast, user, setStatus, checkIn };
  });

  // Server push (reminders with the app closed) follows the notification setting.
  const pushUser = ready && user && !user.demo ? user.id : null;
  useEffect(() => {
    if (pushUser) void syncPush(settings.notifications);
  }, [pushUser, settings.notifications]);

  useEffect(() => {
    if (!ready) return;
    const tick = () => {
      const { occurrencesOn, settings, toast, user, setStatus, checkIn } = latest.current;
      const today = todayKey();
      const now = nowMinutes();
      const fired = loadFired();
      let changed = false;
      for (const { key, occ, title, body } of dueReminders(occurrencesOn(today), today, now)) {
        if (fired[key]) continue;
        fired[key] = Date.now();
        changed = true;
        const { item } = occ;
        toast({
          kind: "reminder",
          title,
          body,
          actions: [
            {
              label: targetOf(item) > 1 ? `✅ +1회 (${occ.count + 1}/${targetOf(item)})` : "✅ 완료",
              onClick: () => void checkIn(item.id, occ.date),
            },
            targetOf(item) > 1
              ? // Several check-ins a day/week: a miss only skips this time.
                { label: "❌ 이번 회 실패", onClick: () => {} }
              : { label: "❌ 실패", onClick: () => void setStatus(item.id, occ.date, "failed") },
            { label: "📅 연기", onClick: () => openReminderSheet({ itemId: item.id, date: occ.date, origin: occ.origin }) },
          ],
        });
        // The same tag as the server push, so the phone shows it only once.
        if (settings.notifications) {
          void showSystemNotification(title, body, key, {
            itemId: item.id,
            date: occ.date,
            origin: occ.origin,
            mode: user?.demo ? "local" : "supabase",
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
    tick();
    const id = setInterval(tick, 20000);
    return () => clearInterval(id);
  }, [ready]);

  return null;
}
