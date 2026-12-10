"use client";

import { useEffect, useRef } from "react";
import { nowMinutes, timeToMinutes, todayKey } from "@/lib/date";
import { showSystemNotification } from "@/lib/pwa";
import { useData } from "./providers/DataProvider";
import { useSettings } from "./providers/SettingsProvider";
import { useToast } from "./providers/ToastProvider";
import { openReminderSheet } from "./ReminderActions";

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
 * An item can have several reminder times a day. Items with a single reminder stay
 * quiet once completed; items with several keep nudging at each time (e.g. "물 8잔"),
 * unless the day was marked as failed.
 */
export function ReminderManager() {
  const { occurrencesOn, ready, user, setStatus } = useData();
  const { settings } = useSettings();
  const toast = useToast();
  const latest = useRef({ occurrencesOn, settings, toast, user, setStatus });

  useEffect(() => {
    latest.current = { occurrencesOn, settings, toast, user, setStatus };
  });

  useEffect(() => {
    if (!ready) return;
    const tick = () => {
      const { occurrencesOn, settings, toast, user, setStatus } = latest.current;
      const today = todayKey();
      const now = nowMinutes();
      const fired = loadFired();
      let changed = false;
      for (const occ of occurrencesOn(today)) {
        const { item } = occ;
        if (occ.failed) continue;
        if (occ.done && item.reminder_times.length <= 1) continue;
        item.reminder_times.forEach((time, i) => {
          const t = timeToMinutes(time);
          if (t === null) return;
          const key = `${item.id}|${today}|${time}`;
          if (fired[key] || now < t || now - t > GRACE_MINUTES) return;
          fired[key] = Date.now();
          changed = true;
          const label = item.kind === "todo" ? "할 일" : "습관";
          const count = item.reminder_times.length > 1 ? ` (${i + 1}/${item.reminder_times.length})` : "";
          const body = item.start_time
            ? `${label} · ${item.start_time}${item.end_time ? `~${item.end_time}` : ""}${count}`
            : `${label} 알림${count}`;
          toast({
            kind: "reminder",
            title: item.title,
            body,
            actions: [
              { label: "✅ 완료", onClick: () => void setStatus(item.id, occ.date, "done") },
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
