import type { AppData, Occurrence } from "./types";
import { addDays } from "./date";
import { buildIndex, habitStreak, occurrencesOn } from "./recurrence";

/** Share of a day's scheduled items that were completed (null when nothing was scheduled). */
function rate(occs: Occurrence[]): number | null {
  return occs.length ? occs.filter((o) => o.done).length / occs.length : null;
}

function names(occs: Occurrence[]): string {
  const shown = occs.slice(0, 2).map((o) => o.item.title);
  return occs.length > 2 ? `${shown.join(", ")} 외 ${occs.length - 2}개` : shown.join(", ");
}

/**
 * The evening "하루 요약" notification. Null when nothing was scheduled today.
 *   🌙 오늘 하루 요약 (어제보다 ↑12% 성장)
 *   🔥 운동하기 7일 연속 · 독서 3일 연속
 *   👍 잘했어요: 김치퐁듀 촬영, Apply Jobs 완료
 *   🎯 놓쳤네요: 스트레칭, 보고서 작성
 */
export function dailySummary(data: AppData, date: string): { title: string; body: string } | null {
  const idx = buildIndex(data);
  const today = occurrencesOn(data, idx, date);
  if (!today.length) return null;
  const now = rate(today)!;
  const before = rate(occurrencesOn(data, idx, addDays(date, -1)));

  let trend = `${Math.round(now * 100)}% 달성`;
  if (before !== null) {
    const diff = Math.round((now - before) * 100);
    trend = diff > 0 ? `어제보다 ↑${diff}% 성장` : diff < 0 ? `어제보다 ↓${-diff}%` : "어제와 같아요";
  }

  const lines: string[] = [];
  const streaks = today
    .filter((o) => o.item.kind === "habit")
    .map((o) => ({ title: o.item.title, n: habitStreak(o.item, idx, date) }))
    .filter((s) => s.n >= 3)
    .sort((a, b) => b.n - a.n)
    .slice(0, 2);
  if (streaks.length) lines.push(`🔥 ${streaks.map((s) => `${s.title} ${s.n}일 연속`).join(" · ")}`);

  // Todos first: a finished task says more about the day than a routine.
  const byKind = (a: Occurrence, b: Occurrence) => Number(a.item.kind === "habit") - Number(b.item.kind === "habit");
  const done = today.filter((o) => o.done).sort(byKind);
  const missed = today.filter((o) => !o.done).sort(byKind);
  if (done.length) lines.push(`👍 잘했어요: ${names(done)} 완료`);
  if (missed.length) lines.push(`🎯 놓쳤네요: ${names(missed)}`);

  return { title: `🌙 오늘 하루 요약 (${trend})`, body: lines.join("\n") };
}
