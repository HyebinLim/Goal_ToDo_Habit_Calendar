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

/** Done share per goal on one day, over the items linked to it that were scheduled then. */
function goalRates(data: AppData, occs: Occurrence[]): Map<string, number> {
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const tally = new Map<string, { done: number; total: number }>();
  for (const o of occs) {
    // A 세부 할 일 without goals of its own counts toward its parent's.
    const ids = o.item.goal_ids.length ? o.item.goal_ids : (byId.get(o.item.parent_id ?? "")?.goal_ids ?? []);
    for (const g of ids) {
      const t = tally.get(g) ?? { done: 0, total: 0 };
      t.total++;
      if (o.done) t.done++;
      tally.set(g, t);
    }
  }
  return new Map([...tally].map(([g, t]) => [g, t.done / t.total]));
}

const signed = (p: number) => (p > 0 ? `+${p}%` : `${p}%`);

/**
 * Each goal's done share today against yesterday (in %p). Goals without items on both days,
 * or with no change, are left out. Null when no goal can be compared.
 */
function goalLines(data: AppData, today: Occurrence[], yesterday: Occurrence[]): { up: string[]; down: string[] } | null {
  const now = goalRates(data, today);
  const before = goalRates(data, yesterday);
  const diffs = data.goals
    .filter((g) => now.has(g.id) && before.has(g.id))
    .map((g) => ({ title: g.title, diff: Math.round((now.get(g.id)! - before.get(g.id)!) * 100) }));
  if (!diffs.length) return null;
  const label = (g: { title: string; diff: number }) => `${g.title} ${signed(g.diff)}`;
  return {
    up: diffs.filter((g) => g.diff > 0).sort((a, b) => b.diff - a.diff).map(label),
    down: diffs.filter((g) => g.diff < 0).sort((a, b) => a.diff - b.diff).map(label),
  };
}

/**
 * The evening "하루 요약" notification. Null when nothing was scheduled today.
 *   🌙 오늘 하루 요약 (어제보다 +12%)
 *   🔥 운동하기 7일 연속, 독서 3일 연속
 *   👍 잘했어요: Value Added +7%, AI Project +10%
 *   🎯 조금만 더: Health -13%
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

  const goals = goalLines(data, today, yesterday);
  if (goals) {
    if (goals.up.length) lines.push(`👍 잘했어요: ${list(goals.up)}`);
    if (goals.down.length) lines.push(`🎯 조금만 더: ${list(goals.down)}`);
  } else {
    // No goals linked today: name the items instead, todos first.
    const byKind = (a: Occurrence, b: Occurrence) => Number(a.item.kind === "habit") - Number(b.item.kind === "habit");
    const done = today.filter((o) => o.done).sort(byKind).map((o) => o.item.title);
    const missed = today.filter((o) => !o.done).sort(byKind).map((o) => o.item.title);
    if (done.length) lines.push(`👍 잘했어요: ${list(done)} 완료`);
    if (missed.length) lines.push(`🎯 조금만 더: ${list(missed)}`);
  }

  return { title: `🌙 오늘 하루 요약 (${trend})`, body: lines.join("\n") };
}
