import type { Goal, GoalMetric, Milestone } from "./types";
import { addDays, formatKoreanDate } from "./date";

/** 22, 18.5 — no trailing zeros. */
export function fmtNum(n: number): string {
  return String(Math.round(n * 100) / 100);
}

export function withUnit(n: number, unit: string): string {
  return `${fmtNum(n)}${unit}`;
}

/** 0–1 from start to target (works both ways: 25 → 18 counts down). */
export function metricProgress(m: GoalMetric): number | null {
  if (m.current == null || m.target === m.start) return null;
  return Math.max(0, Math.min(1, (m.current - m.start) / (m.target - m.start)));
}

/** Reached by its own tick, or by the metric passing its value. */
export function milestoneDone(goal: Goal, ms: Milestone): boolean {
  if (ms.done) return true;
  const m = goal.metric;
  if (ms.value == null || !m || m.current == null) return false;
  return m.target < m.start ? m.current <= ms.value : m.current >= ms.value;
}

/** Open milestones, soonest first. */
export function openMilestones(goal: Goal): Milestone[] {
  return (goal.milestones ?? []).filter((ms) => !milestoneDone(goal, ms)).sort((a, b) => a.due.localeCompare(b.due));
}

const lastOfMonth = (date: string) => addDays(date, 1).slice(8) === "01";

/**
 * Questions for the goal check-in push on `date`:
 *  - a milestone on its due day ("Apply Jobs · 지원 10곳 달성하셨나요?");
 *  - on the month's last day, the month's still-open milestones, and for goals with none of
 *    those the metric itself ("Bodyfat · 체지방 18% 달성하셨나요? (지금 21%)").
 */
export function checkinQuestions(goals: Goal[], date: string): string[] {
  const out: string[] = [];
  const monthEnd = lastOfMonth(date);
  for (const g of goals) {
    if (g.archived) continue;
    const open = openMilestones(g).filter((ms) => ms.due === date || (monthEnd && ms.due.slice(0, 7) === date.slice(0, 7) && ms.due <= date));
    for (const ms of open) out.push(`${g.title} · ${ms.title} 달성하셨나요?`);
    const m = g.metric;
    if (monthEnd && m && open.length === 0) {
      out.push(
        `${g.title} · ${m.label} ${withUnit(m.target, m.unit)} 달성하셨나요?${m.current != null ? ` (지금 ${withUnit(m.current, m.unit)})` : ""}`,
      );
    }
  }
  return out;
}

export function milestoneLabel(ms: Milestone): string {
  return `${ms.title} · ${formatKoreanDate(ms.due, false)}`;
}
