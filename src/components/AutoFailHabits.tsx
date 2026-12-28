"use client";

import { useEffect, useState } from "react";
import { addDays, todayKey } from "@/lib/date";
import { AUTO_FAIL_LOOK_BACK } from "@/lib/autoFail";
import { isPeriodTarget } from "@/lib/recurrence";
import { useData } from "./providers/DataProvider";
import { useSettings } from "./providers/SettingsProvider";


/**
 * 설정 → "자정에 미완료 습관 실패 처리": once a day is over, every habit of that day that was
 * neither done nor failed is recorded as 실패 (keeping any check-ins it had). Only days from the
 * date the setting was turned on; "주에 N번" style habits have no single day to fail and are left out.
 * The server's cron does the same at 00:05 (lib/autoFail.ts), so it happens with the app closed.
 */
export function AutoFailHabits() {
  const { ready, user, occurrencesOn, failDay } = useData();
  const { settings } = useSettings();
  const [today, setToday] = useState(todayKey);

  // Notice midnight while the app stays open.
  useEffect(() => {
    const t = setInterval(() => setToday(todayKey()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!ready || !user || !settings.autoFailHabits || !settings.autoFailSince) return;
    const from = [settings.autoFailSince, addDays(today, -AUTO_FAIL_LOOK_BACK)].sort()[1];
    const todo: { id: string; date: string }[] = [];
    for (let d = from; d < today; d = addDays(d, 1)) {
      for (const o of occurrencesOn(d)) {
        if (o.item.kind !== "habit" || o.done || o.failed || isPeriodTarget(o.item)) continue;
        todo.push({ id: o.item.id, date: o.date });
      }
    }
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
  }, [ready, user, settings.autoFailHabits, settings.autoFailSince, today, occurrencesOn, failDay]);

  return null;
}
