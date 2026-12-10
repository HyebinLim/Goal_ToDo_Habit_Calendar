import type { AppData, Item, Occurrence, Override, Recurrence } from "./types";
import { addDays, dayOfWeek, diffDays, fromKey, WEEKDAYS_KO } from "./date";

export const RECURRENCE_LABELS: Record<Recurrence, string> = {
  none: "반복 안 함",
  daily: "매일",
  weekdays: "평일 (월~금)",
  custom: "요일 지정",
  weekly: "매주",
  monthly: "매월",
  interval: "N일마다",
  weeks: "N주마다",
  months: "N개월마다",
};

/** Allowed range of N for the "every N …" rules. */
export const INTERVAL_LIMITS: Partial<Record<Recurrence, { min: number; max: number; unit: string }>> = {
  interval: { min: 2, max: 365, unit: "일마다" },
  weeks: { min: 2, max: 52, unit: "주마다" },
  months: { min: 2, max: 36, unit: "개월마다" },
};

export function recurrenceText(item: Item): string {
  switch (item.recurrence) {
    case "none":
      return "";
    case "daily":
      return "매일";
    case "weekdays":
      return "평일";
    case "custom":
      return [...item.recur_days]
        .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
        .map((d) => WEEKDAYS_KO[d])
        .join("·");
    case "weekly":
      return `매주 ${WEEKDAYS_KO[dayOfWeek(item.date)]}요일`;
    case "monthly":
      return `매월 ${fromKey(item.date).getDate()}일`;
    case "interval":
      return `${item.recur_interval ?? 2}일마다`;
    case "weeks":
      return `${item.recur_interval ?? 2}주마다 ${WEEKDAYS_KO[dayOfWeek(item.date)]}요일`;
    case "months":
      return `${item.recur_interval ?? 2}개월마다 ${fromKey(item.date).getDate()}일`;
  }
}

/** Whether the recurrence rule (ignoring overrides) places the item on `date`. */
export function ruleOccurs(item: Item, date: string): boolean {
  if (date < item.date) return false;
  if (item.end_date && date > item.end_date) return false;
  switch (item.recurrence) {
    case "none":
      return date === item.date;
    case "daily":
      return true;
    case "weekdays": {
      const d = dayOfWeek(date);
      return d >= 1 && d <= 5;
    }
    case "custom":
      return item.recur_days.includes(dayOfWeek(date));
    case "weekly":
      return dayOfWeek(date) === dayOfWeek(item.date);
    case "monthly":
      return monthDayMatches(item.date, date);
    case "interval":
      return diffDays(date, item.date) % Math.max(1, item.recur_interval ?? 1) === 0;
    case "weeks":
      return diffDays(date, item.date) % (7 * Math.max(1, item.recur_interval ?? 1)) === 0;
    case "months": {
      const s = fromKey(item.date);
      const d = fromKey(date);
      const months = (d.getFullYear() - s.getFullYear()) * 12 + (d.getMonth() - s.getMonth());
      return months % Math.max(1, item.recur_interval ?? 1) === 0 && monthDayMatches(item.date, date);
    }
  }
}

/** Same day of month as `start`, falling back to the last day in shorter months. */
function monthDayMatches(start: string, date: string): boolean {
  const target = fromKey(start).getDate();
  const d = fromKey(date);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return d.getDate() === Math.min(target, last);
}

/** Check-ins needed on a day for the item to count as complete. */
export function targetOf(item: Pick<Item, "target_count"> | undefined): number {
  return item?.target_count && item.target_count > 1 ? item.target_count : 1;
}

/** Check-ins recorded for an occurrence (0 … target). */
export function countOf(idx: DataIndex, item: Item, date: string): number {
  const key = `${item.id}|${date}`;
  if (idx.failed.has(key)) return 0;
  return idx.counts.get(key) ?? (idx.done.has(key) ? targetOf(item) : 0);
}

/** Index helpers so occurrence lookups stay O(1) per item/date. */
export interface DataIndex {
  done: Set<string>; // `${item_id}|${date}`
  failed: Set<string>; // `${item_id}|${date}` marked as failed
  /** Check-ins per `${item_id}|${date}` (only for items with a target_count, incl. partial days). */
  counts: Map<string, number>;
  movedFrom: Set<string>; // `${item_id}|${from_date}`
  movedTo: Map<string, Override[]>; // to_date -> overrides
  itemsById: Map<string, Item>;
}

export function buildIndex(data: AppData): DataIndex {
  const itemsById = new Map(data.items.map((i) => [i.id, i]));
  const done = new Set<string>();
  const failed = new Set<string>();
  const counts = new Map<string, number>();
  for (const c of data.completions) {
    const key = `${c.item_id}|${c.date}`;
    if (c.status === "failed") {
      failed.add(key);
      continue;
    }
    const target = targetOf(itemsById.get(c.item_id));
    const n = c.count == null ? target : Math.min(c.count, target);
    if (target > 1) counts.set(key, n);
    if (n >= target) done.add(key);
  }
  const movedFrom = new Set(data.overrides.map((o) => `${o.item_id}|${o.from_date}`));
  const movedTo = new Map<string, Override[]>();
  for (const o of data.overrides) {
    const arr = movedTo.get(o.to_date) ?? [];
    arr.push(o);
    movedTo.set(o.to_date, arr);
  }
  return { done, failed, counts, movedFrom, movedTo, itemsById };
}

export function occurrencesOn(data: AppData, idx: DataIndex, date: string): Occurrence[] {
  const out: Occurrence[] = [];
  for (const item of data.items) {
    if (ruleOccurs(item, date) && !idx.movedFrom.has(`${item.id}|${date}`)) {
      out.push({ item, date, origin: date, done: idx.done.has(`${item.id}|${date}`), failed: idx.failed.has(`${item.id}|${date}`), count: 0 });
    }
  }
  for (const o of idx.movedTo.get(date) ?? []) {
    const item = idx.itemsById.get(o.item_id);
    if (!item) continue;
    out.push({ item, date, origin: o.from_date, done: idx.done.has(`${item.id}|${date}`), failed: idx.failed.has(`${item.id}|${date}`), count: 0 });
  }
  for (const o of out) o.count = countOf(idx, o.item, o.date);
  return out;
}

/** Next date (>= from) on which the item occurs, searching up to ~1 year ahead. */
export function nextOccurrence(item: Item, idx: DataIndex, from: string): string | null {
  if (item.recurrence === "none") return item.date;
  let d = from < item.date ? item.date : from;
  for (let i = 0; i < 400; i++) {
    if (ruleOccurs(item, d) && !idx.movedFrom.has(`${item.id}|${d}`)) return d;
    d = addDays(d, 1);
  }
  return null;
}

/** Consecutive scheduled occurrences completed, counting back from today. */
export function habitStreak(item: Item, idx: DataIndex, today: string): number {
  let streak = 0;
  let d = today;
  // If today isn't done yet, start counting from yesterday.
  if (!idx.done.has(`${item.id}|${today}`)) d = addDays(today, -1);
  for (let i = 0; i < 730; i++) {
    if (d < item.date) break;
    if (ruleOccurs(item, d)) {
      if (idx.done.has(`${item.id}|${d}`)) streak++;
      else break;
    }
    d = addDays(d, -1);
  }
  return streak;
}
