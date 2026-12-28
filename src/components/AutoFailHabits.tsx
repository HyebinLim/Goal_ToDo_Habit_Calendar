"use client";

import { useEffect, useState } from "react";
import { todayKey } from "@/lib/date";
import { habitsToFail } from "@/lib/autoFail";
import { useData } from "./providers/DataProvider";
import { useSettings } from "./providers/SettingsProvider";

/**
 * 설정 → "자정에 미완료 습관 실패 처리": once a day is over, every habit of that day that was
 * neither done nor failed is recorded as 실패 (rules in lib/autoFail.ts). The server's cron does
 * the same at 00:05, so it happens with the app closed too.
 */
export function AutoFailHabits() {
  const { ready, user, data, failDay } = useData();
  const { settings } = useSettings();
  const [today, setToday] = useState(todayKey);

  // Notice midnight while the app stays open.
  useEffect(() => {
    const t = setInterval(() => setToday(todayKey()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!ready || !user || !settings.autoFailHabits || !settings.autoFailSince) return;
    const todo = habitsToFail(data, settings.autoFailSince, today, settings.weekStart).map((r) => ({ id: r.item_id, date: r.date }));
    if (!todo.length) return;
    let cancelled = false;
    void (async () => {
      for (const t of todo) {
        if (cancelled) return;
        await failDay(t.id, t.date);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, user, settings.autoFailHabits, settings.autoFailSince, settings.weekStart, today, data, failDay]);

  return null;
}
