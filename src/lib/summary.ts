import type { AppData, Occurrence } from "./types";
import { addDays, formatKoreanDate } from "./date";
import { buildIndex, habitStreak, occurrencesOn } from "./recurrence";
import { PRIORITIES, PRIORITY_ORDER } from "./priority";
import { QUOTES, quoteIndexFor } from "./quotes";

function list(names: string[], max = 3): string {
  const shown = names.slice(0, max);
  return names.length > max ? `${shown.join(", ")} 외 ${names.length - max}개` : shown.join(", ");
}

/**
 * The evening notification. Null when nothing was scheduled today.
 *   12월 24일 (목) · Do it scared.
 *   🔥 운동 7일 · 독서 3일 연속
 *   💪 분발: 스트레칭(5일 연속 끊김), 영어 전화
 *   👍 보고서 제출(높음), 기획안(보통)
 *   🎯 아직: 면접 준비(높음)
 */
export function dailySummary(data: AppData, date: string): { title: string; body: string } | null {
  const idx = buildIndex(data);
  const today = occurrencesOn(data, idx, date);
  if (!today.length) return null;
  const yesterday = addDays(date, -1);
  const lines: string[] = [];

  // Habits: the two longest streaks kept today, and two not done today (the longest streak lost first).
  const habits = today.filter((o) => o.item.kind === "habit");
  const kept = habits
    .filter((o) => o.done)
    .map((o) => ({ title: o.item.title, n: habitStreak(o.item, idx, date) }))
    .filter((s) => s.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 2);
  if (kept.length) lines.push(`🔥 ${kept.map((s) => `${s.title} ${s.n}일`).join(" · ")} 연속`);
  const slipped = habits
    .filter((o) => !o.done)
    .map((o) => ({ title: o.item.title, n: habitStreak(o.item, idx, yesterday) }))
    .sort((a, b) => b.n - a.n || a.title.localeCompare(b.title, "ko"))
    .slice(0, 2);
  if (slipped.length) lines.push(`💪 분발: ${slipped.map((s) => (s.n > 1 ? `${s.title}(${s.n}일 연속 끊김)` : s.title)).join(", ")}`);

  // Todos with a priority: done, and not done, the most important first.
  const ranked = today
    .filter((o): o is Occurrence & { item: { priority: 1 | 2 | 3 } } => o.item.kind === "todo" && Boolean(o.item.priority))
    .sort((a, b) => PRIORITY_ORDER.indexOf(a.item.priority) - PRIORITY_ORDER.indexOf(b.item.priority));
  const name = (o: (typeof ranked)[number]) => `${o.item.title}(${PRIORITIES[o.item.priority].label})`;
  const done = ranked.filter((o) => o.done).map(name);
  const open = ranked.filter((o) => !o.done).map(name);
  if (done.length) lines.push(`👍 ${list(done)}`);
  if (open.length) lines.push(`🎯 아직: ${list(open)}`);

  if (!lines.length) lines.push(`오늘 ${today.filter((o) => o.done).length}/${today.length} 완료`);
  return { title: `${formatKoreanDate(date)} · ${QUOTES[quoteIndexFor(date)]}`, body: lines.join("\n") };
}
