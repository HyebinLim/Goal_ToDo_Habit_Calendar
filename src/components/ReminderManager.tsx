"use client";

import { useEffect, useRef } from "react";
import { nowMinutes, timeToMinutes, todayKey } from "@/lib/date";
import { showSystemNotification } from "@/lib/pwa";
import { useData } from "./providers/DataProvider";
import { useSettings } from "./providers/SettingsProvider";
import { useToast } from "./providers/ToastProvider";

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
 * Shows an in-app toast and, when permitted, a system notification.
 */
export function ReminderManager() {
  const { occurrencesOn, ready } = useData();
  const { settings } = useSettings();
  const toast = useToast();
  const latest = useRef({ occurrencesOn, settings, toast });

  useEffect(() => {
    latest.current = { occurrencesOn, settings, toast };
  });

  useEffect(() => {
    if (!ready) return;
    const tick = () => {
      const { occurrencesOn, settings, toast } = latest.current;
      const today = todayKey();
      const now = nowMinutes();
      const fired = loadFired();
      let changed = false;
      for (const occ of occurrencesOn(today)) {
        const t = timeToMinutes(occ.item.reminder_time);
        if (t === null || occ.done) continue;
        const key = `${occ.item.id}|${today}`;
        if (fired[key]) continue;
        if (now >= t && now - t <= GRACE_MINUTES) {
          fired[key] = Date.now();
          changed = true;
          const label = occ.item.kind === "todo" ? "할 일" : "습관";
          const body = occ.item.start_time
            ? `${label} · ${occ.item.start_time}${occ.item.end_time ? `~${occ.item.end_time}` : ""}`
            : `${label} 알림`;
          toast({ kind: "reminder", title: occ.item.title, body });
          if (settings.notifications) void showSystemNotification(occ.item.title, body, key);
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
