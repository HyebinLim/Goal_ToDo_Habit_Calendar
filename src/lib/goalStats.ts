import type { Item } from "./types";
import { addDays, fromKey, weekOfMonth } from "./date";
import { isPeriodTarget, ruleOccurs, type DataIndex } from "./recurrence";
import { periodBounds, periodStats, type AmountTotals, type TrackRange } from "@/components/HabitTracker";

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
export function goalPeriod(goalId: string, items: Item[], index: DataIndex, start: string, end: string, today: string): GoalPeriod {
  return itemsPeriod(items.filter((i) => i.goal_ids.includes(goalId)), index, start, end, today);
}

/** Same as goalPeriod, for any set of items (e.g. everything linked to an active goal). */
export function itemsPeriod(items: Item[], index: DataIndex, start: string, end: string, today: string): GoalPeriod {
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
      if (i.no_date && !isDone) continue;
      if (i.date < start || i.date > end) continue;
      if (i.date >= today && !isDone) continue;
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

/** The period before / after the one containing `anchor`. */
export function shiftPeriod(range: TrackRange, anchor: string, weekStart: 0 | 1, step: -1 | 1): string {
  const { start, end } = periodBounds(range, anchor, weekStart);
  return step < 0 ? addDays(start, -1) : addDays(end, 1);
}

export function periodLabel(range: TrackRange, start: string, today: string, weekStart: 0 | 1, short = false): string {
  const d = fromKey(start);
  const thisYear = today.slice(0, 4) === start.slice(0, 4);
  if (range === "year") return `${d.getFullYear()}년`;
  if (range === "month") return short ? `${d.getMonth() + 1}월` : `${thisYear ? "" : `${d.getFullYear()}년 `}${d.getMonth() + 1}월`;
  const { month, week } = weekOfMonth(start, weekStart);
  const m = Number(month.slice(5));
  return short ? `${m}/${week}주` : `${thisYear || month.slice(0, 4) === today.slice(0, 4) ? "" : `${month.slice(0, 4)}년 `}${m}월 ${week}주차`;
}

export const PREV_NAME: Record<TrackRange, string> = { week: "지난주", month: "지난달", year: "작년" };
export const NOW_NAME: Record<TrackRange, string> = { week: "이번 주", month: "이번 달", year: "올해" };
