import type { AppData, Occurrence } from "./types";
import { addDays } from "./date";
import { buildIndex, habitStreak, occurrencesOn } from "./recurrence";

/** Share of a day's scheduled items that were completed (null when nothing was scheduled). */
function rate(occs: Occurrence[]): number | null {
  return occs.length ? occs.filter((o) => o.done).length / occs.length : null;
}

function list(names: string[]): string {
  const shown = names.slice(0, 2);
  return names.length > 2 ? `${shown.join(", ")} 외 ${names.length - 2}개` : shown.join(", ");
}

/**
 * Today per goal: a goal whose items were mostly done (half or more) "went well", the rest
 * "were missed". Each shows done/scheduled, e.g. "Value Added 3/3".
 */
function goalLines(data: AppData, today: Occurrence[]): { good: string[]; missed: string[] } | null {
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const tally = new Map<string, { done: number; total: number }>();
  for (const o of today) {
    // A 세부 할 일 without goals of its own counts toward its parent's.
    const ids = o.item.goal_ids.length ? o.item.goal_ids : (byId.get(o.item.parent_id ?? "")?.goal_ids ?? []);
    for (const g of ids) {
      const t = tally.get(g) ?? { done: 0, total: 0 };
      t.total++;
      if (o.done) t.done++;
      tally.set(g, t);
    }
  }
  const named = data.goals
    .filter((g) => tally.has(g.id))
    .map((g) => ({ title: g.title, ...tally.get(g.id)! }))
    .map((g) => ({ ...g, rate: g.done / g.total }));
  if (!named.length) return null;
  const label = (g: { title: string; done: number; total: number }) => `${g.title} ${g.done}/${g.total}`;
  return {
    good: named.filter((g) => g.rate >= 0.5).sort((a, b) => b.rate - a.rate || b.done - a.done).map(label),
    missed: named.filter((g) => g.rate < 0.5).sort((a, b) => a.rate - b.rate || b.total - a.total).map(label),
  };
}

/**
 * The evening "하루 요약" notification. Null when nothing was scheduled today.
 *   🌙 오늘 하루 요약 (어제보다 ↑12% 성장)
 *   🔥 운동하기 7일 연속 · 독서 3일 연속
 *   👍 잘했어요: Value Added 3/3, AI Project 2/3
 *   🎯 놓쳤네요: Bodyfat 1/4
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

  const goals = goalLines(data, today);
  if (goals) {
    if (goals.good.length) lines.push(`👍 잘했어요: ${list(goals.good)}`);
    if (goals.missed.length) lines.push(`🎯 놓쳤네요: ${list(goals.missed)}`);
  } else {
    // No goals linked today: name the items instead, todos first.
    const byKind = (a: Occurrence, b: Occurrence) => Number(a.item.kind === "habit") - Number(b.item.kind === "habit");
    const done = today.filter((o) => o.done).sort(byKind).map((o) => o.item.title);
    const missed = today.filter((o) => !o.done).sort(byKind).map((o) => o.item.title);
    if (done.length) lines.push(`👍 잘했어요: ${list(done)} 완료`);
    if (missed.length) lines.push(`🎯 놓쳤네요: ${list(missed)}`);
  }

  return { title: `🌙 오늘 하루 요약 (${trend})`, body: lines.join("\n") };
}
