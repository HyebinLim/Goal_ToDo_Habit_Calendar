import type { AppData, Goal, GoalMetric, Milestone } from "./types";
import { addDays, formatKoreanDate, startOfWeek } from "./date";
import { isPeriodTarget, periodRange, ruleOccurs, targetOf, type DataIndex } from "./recurrence";

/** 22, 18.5 — no trailing zeros. */
export function fmtNum(n: number): string {
  return (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function withUnit(n: number, unit: string): string {
  return `${fmtNum(n)}${unit}`;
}

export const METRIC_KIND_LABEL = { manual: "직접 입력", count: "완료 횟수", weeks: "성공한 주" } as const;

/**
 * Times the metric's items were done from `since` through `today`, on top of `start`:
 * a day that met its target counts once ("하루 3번" done = 1), each check-in of a
 * "주에/월에 N번" item counts, and a one-off todo counts once.
 */
function countValue(m: GoalMetric, data: AppData, idx: DataIndex, today: string): number {
  const ids = new Set(m.item_ids);
  const since = m.since ?? "0000-00-00";
  let n = m.start || 0;
  for (const c of data.completions) {
    if (!ids.has(c.item_id) || c.date < since || c.date > today || c.status === "failed") continue;
    const item = idx.itemsById.get(c.item_id);
    const w = m.weight ?? 1;
    if (item && isPeriodTarget(item)) n += (c.count != null && c.count > 0 ? c.count : 1) * w;
    else if (idx.done.has(`${c.item_id}|${c.date}`)) n += w;
  }
  return n;
}

/** Did `item` keep its plan in the week starting `ws`? Days not scheduled don't count against it. */
function weekKept(data: AppData, idx: DataIndex, itemId: string, ws: string, today: string): boolean | null {
  const item = idx.itemsById.get(itemId);
  if (!item) return null;
  if (isPeriodTarget(item) && item.target_period === "week") {
    const [s] = periodRange("week", ws, idx.weekStart);
    return (idx.periodSums.get(`${item.id}|${s}`) ?? 0) >= targetOf(item);
  }
  let scheduled = 0;
  for (let d = ws; d <= addDays(ws, 6); d = addDays(d, 1)) {
    if (d > today || d < item.date || (item.end_date && d > item.end_date) || !ruleOccurs(item, d)) continue;
    scheduled++;
    if (!idx.done.has(`${item.id}|${d}`)) return false;
  }
  return scheduled > 0 ? true : null;
}

/** Days in the week starting `ws` (through today) on which the item was done. */
function daysDone(data: AppData, itemId: string, ws: string, today: string): number {
  const end = addDays(ws, 6) < today ? addDays(ws, 6) : today;
  const days = new Set<string>();
  for (const c of data.completions) {
    if (c.item_id === itemId && c.status !== "failed" && c.date >= ws && c.date <= end) days.add(c.date);
  }
  return days.size;
}

/**
 * Weeks since `since` in which every chosen item kept its plan, or was done on at least
 * `min_per_week` days (finished weeks, plus this one once it can no longer fail).
 */
function weeksValue(m: GoalMetric, data: AppData, idx: DataIndex, today: string): number {
  let n = m.start || 0;
  if (!m.item_ids.length) return n;
  const first = startOfWeek(m.since ?? today, idx.weekStart);
  const min = m.min_per_week;
  for (let ws = first; ws <= today; ws = addDays(ws, 7)) {
    if (min) {
      if (m.item_ids.every((id) => daysDone(data, id, ws, today) >= min)) n++;
      continue;
    }
    const results = m.item_ids.map((id) => weekKept(data, idx, id, ws, today));
    if (results.some((r) => r === false) || results.every((r) => r === null)) continue;
    // This week counts only once it can no longer fail.
    const ended = addDays(ws, 6) < today;
    if (ended || m.item_ids.every((id) => {
      const it = idx.itemsById.get(id);
      return it && isPeriodTarget(it);
    })) n++;
  }
  return n;
}

/** The metric's value now: typed in, or counted from its items. */
export function metricValue(m: GoalMetric, data: AppData, idx: DataIndex, today: string): number | null {
  if (m.kind === "count") return countValue(m, data, idx, today);
  if (m.kind === "weeks") return weeksValue(m, data, idx, today);
  return m.current;
}

/** 0–1 from start to target (works both ways: 25 → 18 counts down). */
export function metricProgress(m: GoalMetric, value: number | null): number | null {
  const start = m.kind === "manual" ? m.start : 0;
  if (value == null || m.target === start) return null;
  return Math.max(0, Math.min(1, (value - start) / (m.target - start)));
}

export type MetricValues = Map<string, number | null>;

export function goalMetricValues(goal: Goal, data: AppData, idx: DataIndex, today: string): MetricValues {
  return new Map((goal.metrics ?? []).map((m) => [m.id, metricValue(m, data, idx, today)]));
}

/** The metric a milestone's value refers to: its own, or the goal's only one. */
function milestoneMetric(goal: Goal, ms: Milestone): GoalMetric | undefined {
  const list = goal.metrics ?? [];
  return list.find((m) => m.id === ms.metric_id) ?? (list.length === 1 ? list[0] : undefined);
}

/** What a 중간 목표 is called: its metric and value ("Blog 4편"), or the words it was written as. */
export function milestoneName(goal: Goal, ms: Milestone): string {
  const m = milestoneMetric(goal, ms);
  if (m && ms.value != null) return `${m.label} ${withUnit(ms.value, m.unit)}`;
  return ms.title || "중간 목표";
}

/** Reached by its own tick, or by its metric passing its value. */
export function milestoneDone(goal: Goal, ms: Milestone, values: MetricValues): boolean {
  if (ms.done) return true;
  const m = milestoneMetric(goal, ms);
  const v = m ? values.get(m.id) : null;
  if (ms.value == null || !m || v == null) return false;
  const start = m.kind === "manual" ? m.start : 0;
  return m.target < start ? v <= ms.value : v >= ms.value;
}

/** Open milestones, soonest first. */
export function openMilestones(goal: Goal, values: MetricValues): Milestone[] {
  return (goal.milestones ?? [])
    .filter((ms) => !milestoneDone(goal, ms, values))
    .sort((a, b) => a.due.localeCompare(b.due));
}

const lastOfMonth = (date: string) => addDays(date, 1).slice(8) === "01";

/**
 * Questions for the goal check-in push on `date`:
 *  - a milestone on its due day ("Apply Jobs · 지원 10곳 달성하셨나요?");
 *  - on the month's last day, the month's still-open milestones, and for goals with none of
 *    those their typed-in metrics ("Bodyfat · 체지방 23% 달성하셨나요? (지금 24%)").
 * Counted metrics need no question: they move with the check-ins.
 */
export function checkinQuestions(data: AppData, idx: DataIndex, date: string): string[] {
  const out: string[] = [];
  const monthEnd = lastOfMonth(date);
  for (const g of data.goals) {
    if (g.archived) continue;
    const values = goalMetricValues(g, data, idx, date);
    const open = openMilestones(g, values).filter(
      (ms) => ms.due === date || (monthEnd && ms.due.slice(0, 7) === date.slice(0, 7) && ms.due <= date),
    );
    for (const ms of open) out.push(`${g.title} · ${milestoneName(g, ms)} 달성하셨나요?`);
    if (!monthEnd || open.length) continue;
    for (const m of g.metrics ?? []) {
      if (m.kind !== "manual") continue;
      out.push(
        `${g.title} · ${m.label} ${withUnit(m.target, m.unit)} 달성하셨나요?${m.current != null ? ` (지금 ${withUnit(m.current, m.unit)})` : ""}`,
      );
    }
  }
  return out;
}

export function milestoneLabel(goal: Goal, ms: Milestone): string {
  return `${milestoneName(goal, ms)} · ${formatKoreanDate(ms.due, false)}`;
}

/** A number as typed, with thousands commas put in (50000 → 50,000; keeps "18." while typing). */
export function groupDigits(raw: string): string {
  const t = raw.replace(/[^\d.-]/g, "");
  const neg = t.startsWith("-");
  const [int, ...frac] = t.replace(/-/g, "").split(".");
  return (neg ? "-" : "") + int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac.length ? "." + frac.join("") : "");
}

/** The number in a box that may hold commas; null when empty or not a number. */
export function parseNum(s: string): number | null {
  const t = s.replace(/,/g, "").trim();
  return t !== "" && Number.isFinite(Number(t)) ? Number(t) : null;
}
