import { addDays } from "./date";
import { buildIndex, countOf, dayCountOf, isPeriodTarget, occurrencesOn, periodRange, targetOf } from "./recurrence";
import type { AppData } from "./types";

/** How many past days are looked at each time (the app or the server may miss a day). */
export const AUTO_FAIL_LOOK_BACK = 14;

/**
 * 설정 → "자정에 미완료 습관 실패 처리": every habit of a finished day (from `since` up to
 * yesterday) that was neither done nor failed, with the check-ins it had.
 * "주에 N번" style habits: only once their week (month, year) is over without reaching the
 * target, and then only the days of it with no check-in (the period's count stays the same).
 */
export function habitsToFail(data: AppData, since: string, today: string, weekStart: 0 | 1 = 1) {
  const from = [since, addDays(today, -AUTO_FAIL_LOOK_BACK)].sort()[1];
  const index = buildIndex(data, weekStart);
  const out: { item_id: string; date: string; count: number | null }[] = [];
  for (let d = from; d < today; d = addDays(d, 1)) {
    for (const o of occurrencesOn(data, index, d)) {
      if (o.item.kind !== "habit" || o.done || o.failed || isPeriodTarget(o.item)) continue;
      const n = dayCountOf(index, o.item, o.date);
      out.push({ item_id: o.item.id, date: o.date, count: n > 0 ? n : null });
    }
  }
  // Period targets: a month or a year can reach back further than the days above.
  const periodItems = data.items.filter((i) => i.kind === "habit" && isPeriodTarget(i));
  if (periodItems.length) {
    const only = { ...data, items: periodItems };
    const start = [since, addDays(today, -370)].sort()[1];
    for (let d = start; d < today; d = addDays(d, 1)) {
      for (const o of occurrencesOn(only, index, d)) {
        if (o.done || o.failed || dayCountOf(index, o.item, o.date) > 0) continue;
        const [, end] = periodRange(o.item.target_period!, o.date, weekStart);
        if (end >= today || countOf(index, o.item, o.date) >= targetOf(o.item)) continue;
        out.push({ item_id: o.item.id, date: o.date, count: null });
      }
    }
  }
  return out;
}

/** The auto-fail setting from the account's synced screen settings (user_prefs.ui). */
export function autoFailOf(ui: unknown): { since: string; weekStart: 0 | 1 } | null {
  try {
    const raw = (ui as { values?: Record<string, string> } | null)?.values?.["gthc:settings"];
    if (!raw) return null;
    const s = JSON.parse(raw) as { autoFailHabits?: boolean; autoFailSince?: string | null; weekStart?: number };
    if (!s.autoFailHabits || !s.autoFailSince) return null;
    return { since: s.autoFailSince, weekStart: s.weekStart === 1 ? 1 : 0 };
  } catch {
    return null;
  }
}
