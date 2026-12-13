/** Date helpers working on local-time "YYYY-MM-DD" strings. */

const pad = (n: number) => String(n).padStart(2, "0");

export function toKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function todayKey(): string {
  return toKey(new Date());
}

export function addDays(key: string, n: number): string {
  const d = fromKey(key);
  d.setDate(d.getDate() + n);
  return toKey(d);
}

export function addMonths(key: string, n: number): string {
  const d = fromKey(key);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toKey(d);
}

export function dayOfWeek(key: string): number {
  return fromKey(key).getDay();
}

export function diffDays(a: string, b: string): number {
  return Math.round((fromKey(a).getTime() - fromKey(b).getTime()) / 86400000);
}

export function startOfWeek(key: string, weekStart: 0 | 1 = 0): string {
  const dow = dayOfWeek(key);
  return addDays(key, -((dow - weekStart + 7) % 7));
}

export function rangeKeys(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

export const WEEKDAYS_KO = ["일", "월", "화", "수", "목", "금", "토"];

export function formatKoreanDate(key: string, withWeekday = true): string {
  const d = fromKey(key);
  const base = `${d.getMonth() + 1}월 ${d.getDate()}일`;
  return withWeekday ? `${base} (${WEEKDAYS_KO[d.getDay()]})` : base;
}

export function formatFullKoreanDate(key: string): string {
  const d = fromKey(key);
  return `${d.getFullYear()}년 ${formatKoreanDate(key)}`;
}

export function relativeLabel(key: string, today = todayKey()): string {
  const diff = diffDays(key, today);
  if (diff === 0) return "오늘";
  if (diff === 1) return "내일";
  if (diff === 2) return "모레";
  if (diff === -1) return "어제";
  return formatKoreanDate(key);
}

export function timeToMinutes(t: string | null | undefined): number | null {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
}

export function minutesToTime(min: number): string {
  const m = Math.max(0, Math.min(24 * 60 - 1, Math.round(min)));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** "14:30" -> "오후 2:30" */
export function formatTime(t: string | null | undefined): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const ampm = h < 12 ? "오전" : "오후";
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${hh}:${pad(m || 0)}`;
}

export function formatTimeRange(start: string | null, end: string | null): string {
  if (!start) return "";
  return end ? `${formatTime(start)} ~ ${formatTime(end)}` : formatTime(start);
}

/** Normalise Postgres "HH:MM:SS" to "HH:MM". */
export function normTime(t: string | null | undefined): string | null {
  if (!t) return null;
  return t.slice(0, 5);
}

export function nowMinutes(): number {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

/** Normalise a list of times: HH:MM, unique, sorted. */
export function normTimes(list: readonly (string | null | undefined)[] | null | undefined): string[] {
  const out = new Set<string>();
  for (const t of list ?? []) {
    const n = normTime(t ?? null);
    if (n) out.add(n);
  }
  return [...out].sort();
}

/**
 * Week-of-month label for the week containing `date`. A week that spans two
 * months belongs to the month holding its middle day (as in ISO week rules),
 * so "1주차" is the first week with most of its days in that month.
 */
export function weekOfMonth(date: string, weekStart: 0 | 1): { month: string; week: number } {
  const start = startOfWeek(date, weekStart);
  const mid = addDays(start, 3);
  const month = mid.slice(0, 7);
  let first = startOfWeek(`${month}-01`, weekStart);
  if (addDays(first, 3).slice(0, 7) !== month) first = addDays(first, 7);
  return { month, week: Math.round(diffDays(start, first) / 7) + 1 };
}
