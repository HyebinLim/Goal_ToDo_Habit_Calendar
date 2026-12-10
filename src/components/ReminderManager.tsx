"use client";

import { useEffect, useRef } from "react";
import { nowMinutes, timeToMinutes, todayKey } from "@/lib/date";
import { showSystemNotification } from "@/lib/pwa";
import { useData } from "./providers/DataProvider";
import { useSettings } from "./providers/SettingsProvider";
import { useToast } from "./providers/ToastProvider";
import { openReminderSheet } from "./ReminderActions";
import { targetOf } from "@/lib/recurrence";

const FIRED_KEY = "gthc:fired-reminders";
/** Reminders missed by up to this many minutes (e.g. app was closed) still fire. */
const GRACE_MINUTES = 15;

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

  useEffect(() => {
    if (!ready) return;
    const tick = () => {
      const { occurrencesOn, settings, toast, user, setStatus, checkIn } = latest.current;
      const today = todayKey();
      const now = nowMinutes();
      const fired = loadFired();
      let changed = false;
      for (const occ of occurrencesOn(today)) {
        const { item } = occ;
        if (occ.failed) continue;
        // Done: stop, unless the item has several reminders and no count target to reach.
        if (occ.done && (item.reminder_times.length <= 1 || targetOf(item) > 1)) continue;
        item.reminder_times.forEach((time, i) => {
          const t = timeToMinutes(time);
          if (t === null) return;
          const key = `${item.id}|${today}|${time}`;
          if (fired[key] || now < t || now - t > GRACE_MINUTES) return;
          fired[key] = Date.now();
          changed = true;
          const label = item.kind === "todo" ? "할 일" : "습관";
          const count =
            targetOf(item) > 1
              ? ` · ${occ.count}/${targetOf(item)}회`
              : item.reminder_times.length > 1
                ? ` (${i + 1}/${item.reminder_times.length})`
                : "";
          const body = item.start_time
            ? `${label} · ${item.start_time}${item.end_time ? `~${item.end_time}` : ""}${count}`
            : `${label} 알림${count}`;
          toast({
            kind: "reminder",
            title: item.title,
            body,
            actions: [
              {
                label: targetOf(item) > 1 ? `✅ +1회 (${occ.count + 1}/${targetOf(item)})` : "✅ 완료",
                onClick: () => void checkIn(item.id, occ.date),
              },
              { label: "❌ 실패", onClick: () => void setStatus(item.id, occ.date, "failed") },
              { label: "📅 연기", onClick: () => openReminderSheet({ itemId: item.id, date: occ.date, origin: occ.origin }) },
            ],
          });
          if (settings.notifications) {
            void showSystemNotification(item.title, body, key, {
              itemId: item.id,
              date: occ.date,
              origin: occ.origin,
              mode: user?.demo ? "local" : "supabase",
            });
          }
        });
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
