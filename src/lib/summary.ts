import type { AppData, Occurrence } from "./types";
import { addDays } from "./date";
import { buildIndex, habitStreak, occurrencesOn } from "./recurrence";

/** Share of a day's scheduled items that were completed (null when nothing was scheduled). */
function rate(occs: Occurrence[]): number | null {
  return occs.length ? occs.filter((o) => o.done).length / occs.length : null;
}

function list(names: string[]): string {
  const shown = names.slice(0, 3);
  return names.length > 3 ? `${shown.join(", ")} 외 ${names.length - 3}개` : shown.join(", ");
}

const signed = (p: number) => (p > 0 ? `+${p}%` : `${p}%`);

/**
 * The evening "하루 요약" notification. Null when nothing was scheduled today.
 *   🌙 오늘 하루 요약 (어제보다 +12%)
 *   🔥 운동하기 7일 연속, 독서 3일 연속
 *   👍 잘했어요: 보고서 제출, 운동하기, 독서 외 2개
 *   🎯 조금만 더: 스트레칭, 영어 전화
 */
export function dailySummary(data: AppData, date: string): { title: string; body: string } | null {
  const idx = buildIndex(data);
  const today = occurrencesOn(data, idx, date);
  if (!today.length) return null;
  const now = rate(today)!;
  const yesterday = occurrencesOn(data, idx, addDays(date, -1));
  const before = rate(yesterday);

  let trend = `${Math.round(now * 100)}% 달성`;
  if (before !== null) {
    const diff = Math.round((now - before) * 100);
    trend = diff === 0 ? "어제와 같아요" : `어제보다 ${signed(diff)}`;
  }

  const lines: string[] = [];
  const streaks = today
    .filter((o) => o.item.kind === "habit")
    .map((o) => ({ title: o.item.title, n: habitStreak(o.item, idx, date) }))
    .filter((s) => s.n >= 3)
    .sort((a, b) => b.n - a.n)
    .slice(0, 2);
  if (streaks.length) lines.push(`🔥 ${streaks.map((s) => `${s.title} ${s.n}일 연속`).join(", ")}`);

  // Name the items: todos first, then habits.
  const byKind = (a: Occurrence, b: Occurrence) => Number(a.item.kind === "habit") - Number(b.item.kind === "habit");
  const done = today.filter((o) => o.done).sort(byKind).map((o) => o.item.title);
  const missed = today.filter((o) => !o.done).sort(byKind).map((o) => o.item.title);
  if (done.length) lines.push(`👍 잘했어요: ${list(done)}`);
  if (missed.length) lines.push(`🎯 조금만 더: ${list(missed)}`);

  return { title: `🌙 오늘 하루 요약 (${trend})`, body: lines.join("\n") };
}
