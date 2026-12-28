import type { AppData, Goal, Item } from "./types";
import { addDays, diffDays, fromKey, weekOfMonth } from "./date";
import { goalMetricValues, metricProgress } from "./goalPlan";
import { isPeriodTarget, ruleOccurs, type DataIndex } from "./recurrence";
import { periodBounds, periodStats, type AmountTotals, type TrackRange } from "./periods";

export interface ItemPeriod {
  item: Item;
  done: number;
  scheduled: number;
  /** done/scheduled for this item (0 when nothing was due). */
  rate: number;
}

export interface GoalPeriod {
  start: string;
  end: string;
  /** Combined, each time-target period weighing as one 회. */
  done: number;
  scheduled: number;
  rate: number | null;
  items: ItemPeriod[];
  amounts: AmountTotals;
}

/**
 * How a goal's linked items went in [start, end], counted up to yesterday plus whatever was
 * already checked (or failed) today: the rest of the current period isn't due yet, so this week
 * compares fairly with last week.
 */
export function goalPeriod(
  goalId: string,
  items: Item[],
  index: DataIndex,
  start: string,
  end: string,
  today: string,
  opts: { undated?: boolean } = {},
): GoalPeriod {
  return itemsPeriod(items.filter((i) => i.goal_ids.includes(goalId)), index, start, end, today, opts);
}

/** Same as goalPeriod, for any set of items (e.g. everything linked to an active goal). */
/**
 * Todos count when their date is in the period, done or not yet (future days included); todos
 * without a date only with `undated` (올해). Habits count their days up to today.
 */
export function itemsPeriod(
  items: Item[],
  index: DataIndex,
  start: string,
  end: string,
  today: string,
  opts: { undated?: boolean } = {},
): GoalPeriod {
  const yesterday = addDays(today, -1);
  const until = end < yesterday ? end : yesterday;
  const countToday = start <= today && today <= end;
  let done = 0;
  let scheduled = 0;
  const out: ItemPeriod[] = [];
  const amounts: AmountTotals = { cDone: 0, cSched: 0, tDone: 0, tSched: 0 };
  for (const i of items) {
    let d = 0;
    let s = 0;
    let scale = 1;
    if (i.recurrence === "none") {
      const isDone = index.done.has(`${i.id}|${i.date}`);
      if (i.no_date ? !opts.undated : i.date < start || i.date > end) continue;
      s = 1;
      d = isDone ? 1 : 0;
    } else {
      if (start <= until) {
        const st = periodStats(i, index, start, until, today);
        d = st.done;
        s = st.scheduled;
        scale = st.scale;
      }
      // Today counts once it's been checked or marked failed (day targets only).
      const key = `${i.id}|${today}`;
      if (countToday && !isPeriodTarget(i) && i.date <= today && (index.done.has(key) || index.failed.has(key)) && ruleOccurs(i, today)) {
        s += 1;
        if (index.done.has(key)) d += 1;
      }
    }
    if (s === 0) continue;
    out.push({ item: i, done: d, scheduled: s, rate: d / s });
    done += d / scale;
    scheduled += s / scale;
    if (scale > 1) {
      amounts.tDone += d;
      amounts.tSched += s;
    } else {
      amounts.cDone += d;
      amounts.cSched += s;
    }
  }
  return { start, end, done, scheduled, rate: scheduled ? done / scheduled : null, items: out, amounts };
}

/**
 * The goal's plan for a whole period (e.g. this week), future days included:
 * what is scheduled in [start, end] and how much of it is done so far.
 */
export function goalPlan(goalId: string, items: Item[], index: DataIndex, start: string, end: string, today: string): ItemPeriod[] {
  const out: ItemPeriod[] = [];
  for (const i of items) {
    if (!i.goal_ids.includes(goalId)) continue;
    let d = 0;
    let s = 0;
    if (i.recurrence === "none") {
      if (i.date < start || i.date > end) continue;
      const isDone = index.done.has(`${i.id}|${i.date}`);
      if (i.no_date && !isDone) continue;
      s = 1;
      d = isDone ? 1 : 0;
    } else {
      const st = periodStats(i, index, start, end, today);
      d = st.done;
      s = st.scheduled;
    }
    if (s === 0) continue;
    out.push({ item: i, done: d, scheduled: s, rate: d / s });
  }
  return out;
}

/** The period before / after the one containing `anchor`. */
export function shiftPeriod(range: TrackRange, anchor: string, weekStart: 0 | 1, step: -1 | 1): string {
  const { start, end } = periodBounds(range, anchor, weekStart);
  return step < 0 ? addDays(start, -1) : addDays(end, 1);
}

export function periodLabel(range: TrackRange, start: string, today: string, weekStart: 0 | 1, short = false): string {
  const d = fromKey(start);
  const thisYear = today.slice(0, 4) === start.slice(0, 4);
  if (range === "year") return `${d.getFullYear()}년`;
  if (range === "quarter") return `${thisYear ? "" : `${d.getFullYear()}년 `}${Math.floor(d.getMonth() / 3) + 1}분기`;
  if (range === "month") return short ? `${d.getMonth() + 1}월` : `${thisYear ? "" : `${d.getFullYear()}년 `}${d.getMonth() + 1}월`;
  const { month, week } = weekOfMonth(start, weekStart);
  const m = Number(month.slice(5));
  return short ? `${m}/${week}주` : `${thisYear || month.slice(0, 4) === today.slice(0, 4) ? "" : `${month.slice(0, 4)}년 `}${m}월 ${week}주차`;
}

export const PREV_NAME: Record<TrackRange, string> = { week: "지난주", month: "지난달", quarter: "지난 분기", year: "작년" };
export const NOW_NAME: Record<TrackRange, string> = { week: "이번 주", month: "이번 달", quarter: "이번 분기", year: "올해" };

export interface GoalOverall {
  /** 0–1: the metrics' average way from start to target, or the linked items done out of all due by the target date. */
  progress: number | null;
  /** 0–1: how far through its span the goal should be by today (null without a target date or before it starts). */
  expected: number | null;
  /** progress − expected; above 0 is ahead of plan. */
  pace: number | null;
}

/** A goal more than this far behind its plan counts as 뒤처짐. */
export const BEHIND = -0.05;

/** When the goal's clock starts: its metrics' 세기 시작, else when it was made, else its first linked item. */
function goalStart(goal: Goal, items: Item[]): string | null {
  const since = (goal.metrics ?? []).map((m) => m.since).filter((s): s is string => !!s).sort()[0];
  if (since) return since;
  // The plan starts when its first linked todo or habit does, but never before the goal was made:
  // a goal whose work starts next month isn't behind yet.
  const first = items.filter((i) => !i.no_date).map((i) => i.date).sort()[0] ?? null;
  const created = goal.created_at ? goal.created_at.slice(0, 10) : null;
  if (first && created) return first > created ? first : created;
  return first ?? created;
}

/** Where the goal stands as a whole, and whether that is ahead of or behind its plan. */
export function goalOverall(goal: Goal, data: AppData, index: DataIndex, today: string): GoalOverall {
  const linked = data.items.filter((i) => i.goal_ids.includes(goal.id));
  let progress: number | null = null;
  const values = goalMetricValues(goal, data, index, today);
  const parts = (goal.metrics ?? [])
    .map((m) => metricProgress(m, values.get(m.id) ?? null))
    .filter((p): p is number => p !== null);
  if (parts.length) progress = parts.reduce((a, p) => a + p, 0) / parts.length;
  else {
    // No metrics: the linked items' occurrences done out of all due up to the target date.
    const end = goal.target_date ?? today;
    let done = 0;
    let scheduled = 0;
    for (const i of linked) {
      if (i.recurrence === "none") {
        scheduled++;
        if (index.done.has(`${i.id}|${i.date}`)) done++;
      } else {
        const st = periodStats(i, index, i.date, i.end_date && i.end_date < end ? i.end_date : end, today);
        done += st.done / st.scale;
        scheduled += st.scheduled / st.scale;
      }
    }
    if (scheduled) progress = Math.min(1, done / scheduled);
  }
  let expected: number | null = null;
  const start = goalStart(goal, linked);
  if (goal.target_date && start && start <= today && start < goal.target_date) {
    expected = Math.min(1, (diffDays(today, start) + 1) / (diffDays(goal.target_date, start) + 1));
  }
  return { progress, expected, pace: progress !== null && expected !== null ? progress - expected : null };
}

/** Calm, distinct colors for 세부 목표 pieces of the bar, by the metric's place in the goal. */
export const SEGMENT_COLORS = ["#6366f1", "#14b8a6", "#f59e0b", "#ec4899", "#0ea5e9", "#84cc16"];

export interface GoalSegment {
  id: string;
  label: string;
  color: string;
  /** Share of the whole goal (0–1). The pieces add up to goalOverall().progress. */
  value: number;
}

/**
 * The goal's progress split by 세부 목표. goalOverall's progress is the average of the metrics'
 * own progress, so each metric adds its progress / (number of metrics counted): the pieces add
 * up to that progress exactly. A goal without metrics is one piece in its own color.
 */
export function goalSegments(goal: Goal, data: AppData, index: DataIndex, today: string): GoalSegment[] {
  const values = goalMetricValues(goal, data, index, today);
  const parts = (goal.metrics ?? [])
    .map((m, n) => ({ m, n, p: metricProgress(m, values.get(m.id) ?? null) }))
    .filter((x): x is { m: (typeof x)["m"]; n: number; p: number } => x.p !== null);
  if (!parts.length) {
    const p = goalOverall(goal, data, index, today).progress;
    return p ? [{ id: goal.id, label: goal.title, color: goal.color, value: p }] : [];
  }
  return parts.map((x) => ({ id: x.m.id, label: x.m.label, color: SEGMENT_COLORS[x.n % SEGMENT_COLORS.length], value: x.p / parts.length }));
}

/**
 * Whole percentage points for each piece that add up to the rounded total shown (largest
 * remainder), so the legend's "20%p + 25%p" matches "45%".
 */
export function segmentPoints(segments: GoalSegment[]): number[] {
  const raw = segments.map((s) => s.value * 100);
  const total = Math.round(raw.reduce((a, v) => a + v, 0));
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, v) => a + v, 0);
  const order = raw.map((v, i) => ({ i, r: v - Math.floor(v) })).sort((a, b) => b.r - a.r);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i]++;
    left--;
  }
  return out;
}
