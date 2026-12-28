import type { AppData, Item, Occurrence, Override, Recurrence, TargetPeriod } from "./types";
import { addDays, addMonths, dayOfWeek, diffDays, fromKey, startOfWeek, WEEKDAYS_KO } from "./date";
import { isHoliday } from "./holidays";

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

const ORDINAL_KO = ["첫째", "둘째", "셋째", "넷째"];

/** Which week of the month a date falls in (1–5), counting 7-day blocks from the 1st. */
export function nthOfMonth(key: string): number {
  return Math.ceil(fromKey(key).getDate() / 7);
}

/** Whether the date is in the month's last 7 days (so it is the "last" weekday of its kind). */
export function isLastWeekOfMonth(key: string): boolean {
  const d = fromKey(key);
  return d.getDate() + 7 > new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

/** Label for the monthly options built from a start date. */
export function monthModeText(start: string, mode: "day" | "nth" | "last"): string {
  const dow = WEEKDAYS_KO[dayOfWeek(start)];
  if (mode === "nth") return `${ORDINAL_KO[nthOfMonth(start) - 1] ?? "다섯째"} ${dow}요일`;
  if (mode === "last") return `마지막 ${dow}요일`;
  return `${fromKey(start).getDate()}일`;
}

const sortedDays = (days: number[]) => [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));

/** Allowed range of N for the "every N …" rules. */
export const INTERVAL_LIMITS: Partial<Record<Recurrence, { min: number; max: number; unit: string }>> = {
  interval: { min: 1, max: 365, unit: "일마다" },
  weeks: { min: 1, max: 52, unit: "주마다" },
  months: { min: 1, max: 36, unit: "개월마다" },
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
      return sortedDays(item.recur_days)
        .map((d) => WEEKDAYS_KO[d])
        .join("·");
    case "weekly":
      return `매주 ${WEEKDAYS_KO[dayOfWeek(item.date)]}요일`;
    case "monthly":
      return `매월 ${fromKey(item.date).getDate()}일`;
    case "interval": {
      const n = item.recur_interval ?? 1;
      return n <= 1 ? "매일" : `${n}일마다`;
    }
    case "weeks": {
      const n = item.recur_interval ?? 1;
      const days = item.recur_days.length ? sortedDays(item.recur_days) : [dayOfWeek(item.date)];
      const label = days.map((d) => WEEKDAYS_KO[d]).join("·");
      return `${n <= 1 ? "매주" : n === 2 ? "격주" : `${n}주마다`} ${label}${days.length === 1 ? "요일" : ""}`;
    }
    case "months": {
      const n = item.recur_interval ?? 1;
      return `${n <= 1 ? "매월" : `${n}개월마다`} ${monthModeText(item.date, item.recur_month_mode ?? "day")}`;
    }
  }
}

/** The last day of a one-off todo that spans several days (null: a single day). */
export function spanEnd(item: Pick<Item, "recurrence" | "no_date" | "date" | "end_date">): string | null {
  return item.recurrence === "none" && !item.no_date && item.end_date && item.end_date > item.date ? item.end_date : null;
}

/** Whether the recurrence rule (ignoring overrides) places the item on `date`. */
export function ruleOccurs(item: Item, date: string): boolean {
  // Undated todos never land on a day (calendar, Today, reminders, Google feed).
  if (item.no_date) return false;
  if (date < item.date) return false;
  if (item.recurrence !== "none" && item.end_date && date > item.end_date) return false;
  if (item.recurrence !== "none" && item.skip_holidays && isHoliday(date)) return false;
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
    case "weeks": {
      const n = Math.max(1, item.recur_interval ?? 1);
      if (!item.recur_days.length) return diffDays(date, item.date) % (7 * n) === 0;
      // Weeks run Monday–Sunday (iCal WKST=MO); every nth week from the start's week.
      const weeks = diffDays(startOfWeek(date, 1), startOfWeek(item.date, 1)) / 7;
      return weeks % n === 0 && item.recur_days.includes(dayOfWeek(date));
    }
    case "months": {
      const s = fromKey(item.date);
      const d = fromKey(date);
      const months = (d.getFullYear() - s.getFullYear()) * 12 + (d.getMonth() - s.getMonth());
      if (months % Math.max(1, item.recur_interval ?? 1) !== 0) return false;
      const mode = item.recur_month_mode ?? "day";
      if (mode === "day") return monthDayMatches(item.date, date);
      if (dayOfWeek(date) !== dayOfWeek(item.date)) return false;
      return mode === "nth" ? nthOfMonth(date) === nthOfMonth(item.date) : isLastWeekOfMonth(date);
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

type TargetFields = Pick<Item, "target_count" | "target_period"> & { target_unit?: Item["target_unit"] };

/** Time targets ("주에 6시간"): progress is logged in minutes. */
export function isTimeTarget(item: TargetFields | undefined): boolean {
  return Boolean(item?.target_count && (item.target_unit === "hour" || item.target_unit === "minute"));
}

/** Minutes → "1.5시간" / "90분" in the item's unit; check-ins → "3회". */
export function formatAmount(item: TargetFields | undefined, n: number): string {
  if (item?.target_unit === "hour" && isTimeTarget(item)) return `${Math.round((n / 60) * 10) / 10}시간`;
  if (item?.target_unit === "minute" && isTimeTarget(item)) return `${n}분`;
  return `${n}회`;
}
/** Minutes one tap logs for a time target (1시간, or up to 30분). */
export function defaultStep(item: TargetFields | undefined): number {
  if (!isTimeTarget(item)) return 1;
  return item!.target_unit === "hour" ? 60 : Math.min(30, targetOf(item));
}

/** Most a single day can hold: the target for check-ins, a full day for time. */
export function dayCap(item: TargetFields | undefined): number {
  if (isTimeTarget(item)) return 24 * 60;
  // "주에 N번": one check-in per day; the week fills up over several days.
  return isPeriodTarget(item) ? 1 : targetOf(item);
}

/** Notification ✅ label: "✅ +1시간 (2/6시간)", "✅ +1회 (2/3)", or "✅ 완료". */
export function checkInLabel(item: TargetFields | undefined, count: number): string {
  const target = targetOf(item);
  if (isTimeTarget(item)) {
    const step = defaultStep(item);
    return `✅ +${formatAmount(item, step)} (${formatProgress(item, Math.min(count + step, target), target)})`;
  }
  return target > 1 ? `✅ +1회 (${Math.min(count + 1, target)}/${target})` : "✅ 완료";
}

/** Toast after a ✅ check-in. */
export function checkInToast(item: TargetFields | undefined): string {
  if (isTimeTarget(item)) return `${formatAmount(item, defaultStep(item))} 기록했어요`;
  return targetOf(item) > 1 ? "1회 기록했어요" : "완료로 기록했어요";
}

/** "3.5/6시간", "2/3회". */
export function formatProgress(item: TargetFields | undefined, n: number, target: number): string {
  const unit = formatAmount(item, target);
  const num = formatAmount(item, n).replace(/[^0-9.]+$/, "");
  return `${num}/${unit}`;
}

/** True when the item's count target spans a week / month / year rather than a single day. */
export function isPeriodTarget(item: TargetFields | undefined): boolean {
  return Boolean(item?.target_count && item.target_period && item.target_period !== "day");
}

/** Check-ins needed (per day, or per target_period) for the item to count as complete. */
export function targetOf(item: TargetFields | undefined): number {
  // Time targets count minutes.
  if (isTimeTarget(item)) return item!.target_unit === "hour" ? item!.target_count! * 60 : item!.target_count!;
  if (isPeriodTarget(item)) return Math.max(1, item!.target_count!);
  return item?.target_count && item.target_count > 1 ? item.target_count : 1;
}

export const PERIOD_LABELS: Record<TargetPeriod, string> = { day: "하루에", week: "주에", month: "월에", year: "연에" };
const PERIOD_NOW: Record<TargetPeriod, string> = { day: "오늘", week: "이번 주", month: "이번 달", year: "올해" };

/** "이번 주" etc. for a period target, else null. */
export function periodNowLabel(item: Item): string | null {
  return isPeriodTarget(item) ? PERIOD_NOW[item.target_period!] : null;
}

/** First and last day of the target period that contains `date`. */
export function periodRange(period: TargetPeriod, date: string, weekStart: 0 | 1): [string, string] {
  if (period === "week") {
    const s = startOfWeek(date, weekStart);
    return [s, addDays(s, 6)];
  }
  if (period === "month") {
    const s = `${date.slice(0, 7)}-01`;
    return [s, addDays(addMonths(s, 1), -1)];
  }
  if (period === "year") return [`${date.slice(0, 4)}-01-01`, `${date.slice(0, 4)}-12-31`];
  return [date, date];
}

/** Check-ins recorded on that very day (0 … target). */
export function dayCountOf(idx: DataIndex, item: Item, date: string): number {
  const key = `${item.id}|${date}`;
  if (isPeriodTarget(item)) return idx.dayCounts.get(key) ?? 0;
  return idx.counts.get(key) ?? (idx.done.has(key) ? targetOf(item) : 0);
}

/** Progress toward the target: that day's check-ins, or the whole period's for period targets. */
export function countOf(idx: DataIndex, item: Item, date: string): number {
  if (!isPeriodTarget(item)) return dayCountOf(idx, item, date);
  const [s] = periodRange(item.target_period!, date, idx.weekStart);
  return Math.min(targetOf(item), idx.periodSums.get(`${item.id}|${s}`) ?? 0);
}

/** Index helpers so occurrence lookups stay O(1) per item/date. */
export interface DataIndex {
  /** `${item_id}|${date}` complete; for period targets: every day of a period whose target is met. */
  done: Set<string>;
  failed: Set<string>; // `${item_id}|${date}` marked as failed
  /** Check-ins per `${item_id}|${date}` (only for items with a daily target_count, incl. partial days). */
  counts: Map<string, number>;
  /** Period targets: check-ins on each day, and totals per `${item_id}|${period start}`. */
  dayCounts: Map<string, number>;
  periodSums: Map<string, number>;
  weekStart: 0 | 1;
  movedFrom: Set<string>; // `${item_id}|${from_date}`
  movedTo: Map<string, Override[]>; // to_date -> overrides
  itemsById: Map<string, Item>;
}

/** A day recorded (완료 / 실패) on its original date stays there, even if it had been moved away. */
export function activeOverrides(data: Pick<AppData, "completions" | "overrides"> & Partial<Pick<AppData, "items">>): Override[] {
  const recorded = new Set(data.completions.map((c) => `${c.item_id}|${c.date}`));
  // Only a repeating item's occurrences move: rows left over from when a todo used to repeat
  // would otherwise pin its old time or day and undo every later change to it.
  const once = new Set((data.items ?? []).filter((i) => i.recurrence === "none").map((i) => i.id));
  return data.overrides.filter(
    (o) => !once.has(o.item_id) && (o.to_date === o.from_date || !recorded.has(`${o.item_id}|${o.from_date}`)),
  );
}

export function buildIndex(data: AppData, weekStart: 0 | 1 = 0): DataIndex {
  const itemsById = new Map(data.items.map((i) => [i.id, i]));
  const done = new Set<string>();
  const failed = new Set<string>();
  const counts = new Map<string, number>();
  const dayCounts = new Map<string, number>();
  const periodSums = new Map<string, number>();
  for (const c of data.completions) {
    const key = `${c.item_id}|${c.date}`;
    const item = itemsById.get(c.item_id);
    // A failed day keeps the check-ins made before giving up ("1/2 실패"), but is never done.
    if (c.status === "failed") {
      failed.add(key);
      const n = item && c.count != null ? Math.min(c.count, dayCap(item)) : 0;
      if (n <= 0 || !item) continue;
      if (isPeriodTarget(item)) {
        dayCounts.set(key, n);
        const pk = `${item.id}|${periodRange(item.target_period!, c.date, weekStart)[0]}`;
        periodSums.set(pk, (periodSums.get(pk) ?? 0) + n);
      } else if (targetOf(item) > 1) counts.set(key, n);
      continue;
    }
    if (item && isPeriodTarget(item)) {
      const n = Math.min(c.count == null ? defaultStep(item) : c.count, dayCap(item));
      if (n <= 0) continue;
      dayCounts.set(key, n);
      const pk = `${item.id}|${periodRange(item.target_period!, c.date, weekStart)[0]}`;
      periodSums.set(pk, (periodSums.get(pk) ?? 0) + n);
      continue;
    }
    const target = targetOf(item);
    const n = c.count == null ? target : Math.min(c.count, dayCap(item));
    if (target > 1) counts.set(key, n);
    if (n >= target) done.add(key);
  }
  const overrides = activeOverrides(data);
  const movedFrom = new Set(overrides.map((o) => `${o.item_id}|${o.from_date}`));
  const movedTo = new Map<string, Override[]>();
  for (const o of overrides) {
    const arr = movedTo.get(o.to_date) ?? [];
    arr.push(o);
    movedTo.set(o.to_date, arr);
  }
  // A met period target marks every day of that period as done.
  for (const [pk, sum] of periodSums) {
    const [id, start] = pk.split("|");
    const item = itemsById.get(id)!;
    if (sum < targetOf(item)) continue;
    const [, end] = periodRange(item.target_period!, start, weekStart);
    for (let d = start; d <= end; d = addDays(d, 1)) done.add(`${id}|${d}`);
  }
  return { done, failed, counts, dayCounts, periodSums, weekStart, movedFrom, movedTo, itemsById };
}

/** The time span a repeating item had on `date` (its history keeps earlier spans). */
export function timesOn(item: Pick<Item, "start_time" | "end_time" | "time_history">, date: string) {
  const h = (item.time_history ?? []).find((x) => date < x.until);
  return h ? { start_time: h.start_time, end_time: h.end_time } : { start_time: item.start_time, end_time: item.end_time };
}

/** The item as it was on `date`: a copy with that day's time span when it differs. */
export function itemOn(item: Item, date: string): Item {
  const t = timesOn(item, date);
  return t.start_time === item.start_time && t.end_time === item.end_time ? item : { ...item, ...t };
}

export function occurrencesOn(data: AppData, idx: DataIndex, date: string): Occurrence[] {
  const out: Occurrence[] = [];
  for (const item of data.items) {
    if (ruleOccurs(item, date) && !idx.movedFrom.has(`${item.id}|${date}`)) {
      out.push({ item: itemOn(item, date), date, origin: date, done: idx.done.has(`${item.id}|${date}`), failed: idx.failed.has(`${item.id}|${date}`), count: 0 });
    }
  }
  // Several occurrences moved onto one day show as one: the day's own (kept here with its own
  // time) first, then any with its own time, then the rest.
  const rank = (o: Override) => (o.from_date === date ? 0 : o.start_time ? 1 : 2);
  const moved = [...(idx.movedTo.get(date) ?? [])].sort((a, b) => rank(a) - rank(b));
  for (const o of moved) {
    const base = idx.itemsById.get(o.item_id);
    // Moved onto a day it already occurs (e.g. "다음 일정"): the two merge into one.
    if (!base || out.some((x) => x.item.id === base.id)) continue;
    // An occurrence with its own time shows (and rings) at that time; otherwise at the time the
    // series has on the day it now falls on. Editing still opens the series.
    const item = o.start_time ? { ...base, start_time: o.start_time, end_time: o.end_time ?? null } : itemOn(base, date);
    out.push({ item, date, origin: o.from_date, done: idx.done.has(`${item.id}|${date}`), failed: idx.failed.has(`${item.id}|${date}`), count: 0 });
  }
  // Multi-day todos: the first day carries the start time; the following days show it all day.
  // Every day's row completes the same todo (its record stays on the first day).
  for (const item of data.items) {
    const end = spanEnd(item);
    if (!end || date < item.date || date > end) continue;
    const span = { day: diffDays(date, item.date) + 1, days: diffDays(end, item.date) + 1, start: item.date, end };
    const first = out.find((o) => o.item.id === item.id && o.origin === item.date);
    if (first) {
      first.span = span;
      continue;
    }
    if (idx.movedFrom.has(`${item.id}|${item.date}`)) continue;
    out.push({
      item: { ...item, start_time: null, end_time: null, reminder_time: null, reminder_times: [] },
      date: item.date,
      origin: item.date,
      done: idx.done.has(`${item.id}|${item.date}`),
      failed: idx.failed.has(`${item.id}|${item.date}`),
      count: 0,
      span,
    });
  }
  for (const o of out) o.count = countOf(idx, o.item, o.date);
  return out;
}

/** Next date (>= from) on which the item occurs, searching up to ~1 year ahead. */
export function nextOccurrence(item: Item, _idx: DataIndex, from: string): string | null {
  if (item.recurrence === "none") return item.date;
  let d = from < item.date ? item.date : from;
  for (let i = 0; i < 400; i++) {
    // The next day the rule falls on, even if that day's own occurrence was moved elsewhere
    // (pulled earlier, given its own time): "다음 일정" means the next scheduled day.
    if (ruleOccurs(item, d)) return d;
    d = addDays(d, 1);
  }
  return null;
}

/**
 * The first occurrence on or after `from` as it shows in the app: one moved onto a later day
 * counts there (with the day it came from), not where the rule put it.
 */
export function nextShown(item: Item, idx: DataIndex, from: string): { date: string; origin: string } | null {
  let d = item.recurrence !== "none" && from < item.date ? item.date : from;
  for (let i = 0; i < 400; i++) {
    const moved = idx.movedTo.get(d)?.find((o) => o.item_id === item.id);
    if (moved) return { date: d, origin: moved.from_date };
    if (ruleOccurs(item, d) && !idx.movedFrom.has(`${item.id}|${d}`)) return { date: d, origin: d };
    d = addDays(d, 1);
  }
  return null;
}

/** Consecutive scheduled occurrences completed, counting back from today. */
export function habitStreak(item: Item, idx: DataIndex, today: string): number {
  if (isPeriodTarget(item)) {
    // Consecutive periods whose target was met (the current one counts once it is met).
    let n = 0;
    let [s] = periodRange(item.target_period!, today, idx.weekStart);
    if (!idx.done.has(`${item.id}|${s}`)) s = periodRange(item.target_period!, addDays(s, -1), idx.weekStart)[0];
    for (let i = 0; i < 520 && s >= periodRange(item.target_period!, item.date, idx.weekStart)[0]; i++) {
      if (!idx.done.has(`${item.id}|${s}`)) break;
      n++;
      s = periodRange(item.target_period!, addDays(s, -1), idx.weekStart)[0];
    }
    return n;
  }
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


/** Where a notification's 📅 미루기 sends an occurrence: the next scheduled day, or the day after. */
export function quickPostponeTarget(item: Item, idx: DataIndex, date: string): string {
  if (item.recurrence === "none") return addDays(date, 1);
  return nextOccurrence(item, idx, addDays(date, 1)) ?? addDays(date, 1);
}

/** Notification buttons: habits 완료 / 실패, todos 완료 / 미루기. */
export function reminderButtons(item: Item, count: number): { action: "done" | "fail" | "postpone"; title: string }[] {
  const done = { action: "done" as const, title: checkInLabel(item, count) };
  if (item.kind === "todo") {
    return [done, { action: "postpone", title: item.recurrence === "none" ? "📅 내일로" : "📅 다음 일정으로" }];
  }
  return [done, { action: "fail", title: targetOf(item) > 1 ? "❌ 이번 회 실패" : "❌ 실패" }];
}
