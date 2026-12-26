import type { AppData, Occurrence } from "./types";
import { WEEKDAYS_KO, addDays, fromKey } from "./date";
import { buildIndex, habitStreak, occurrencesOn } from "./recurrence";
import { PRIORITY_ORDER } from "./priority";

/**
 * The evening notification. Null when nothing was scheduled today.
 *   12/26(토) · 82% (습관 8/10 · 할일 3/4)
 *   🔥 연속: Moisturizing 15일 · Reading Books 7일
 *   ⚠️ 주의: Phone Off 5일          ← a streak of 3+ days broken today (line left out if none)
 *   ✅ 내일: 면접 준비 · 보고서 제출   ← tomorrow's todos with a priority, most important first
 */
export function dailySummary(data: AppData, date: string): { title: string; body: string } | null {
  const idx = buildIndex(data);
  const today = occurrencesOn(data, idx, date);
  if (!today.length) return null;
  const yesterday = addDays(date, -1);
  const habits = today.filter((o) => o.item.kind === "habit");
  const todos = today.filter((o) => o.item.kind === "todo");
  const doneOf = (l: Occurrence[]) => l.filter((o) => o.done).length;
  const pct = Math.round((doneOf(today) / today.length) * 100);
  const parts = [
    habits.length ? `습관 ${doneOf(habits)}/${habits.length}` : null,
    todos.length ? `할일 ${doneOf(todos)}/${todos.length}` : null,
  ].filter(Boolean);
  const [, m, d] = date.split("-").map(Number);
  const title = `${m}/${d}(${WEEKDAYS_KO[fromKey(date).getDay()]}) · ${pct}% (${parts.join(" · ")})`;

  const lines: string[] = [];
  const kept = habits
    .filter((o) => o.done)
    .map((o) => ({ title: o.item.title, n: habitStreak(o.item, idx, date) }))
    .filter((s) => s.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 2);
  if (kept.length) lines.push(`🔥 연속: ${kept.map((s) => `${s.title} ${s.n}일`).join(" · ")}`);

  // Only habits that were going for 3+ days and stopped today.
  const broken = habits
    .filter((o) => !o.done)
    .map((o) => ({ title: o.item.title, n: habitStreak(o.item, idx, yesterday) }))
    .filter((s) => s.n >= 3)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3);
  if (broken.length) lines.push(`⚠️ 주의: ${broken.map((s) => `${s.title} ${s.n}일`).join(" · ")}`);

  const tomorrow = occurrencesOn(data, idx, addDays(date, 1))
    .filter((o) => o.item.kind === "todo" && o.item.priority && !o.done)
    .sort((a, b) => PRIORITY_ORDER.indexOf(a.item.priority!) - PRIORITY_ORDER.indexOf(b.item.priority!))
    .slice(0, 2);
  if (tomorrow.length) lines.push(`✅ 내일: ${tomorrow.map((o) => o.item.title).join(" · ")}`);

  return { title, body: lines.join("\n") };
}
