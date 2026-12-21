import type { Item } from "./types";
import { addDays, fromKey, startOfWeek, toKey } from "./date";
import { isPeriodTarget, isTimeTarget, periodRange, ruleOccurs, targetOf, type DataIndex } from "./recurrence";

export type TrackRange = "week" | "month" | "quarter" | "year";

/** First and last day (inclusive) of the period containing `anchor`. */
export function periodBounds(range: TrackRange, anchor: string, weekStart: 0 | 1) {
  const d = fromKey(anchor);
  if (range === "week") {
    const s = startOfWeek(anchor, weekStart);
    return { start: s, end: addDays(s, 6) };
  }
  if (range === "month") {
    return {
      start: toKey(new Date(d.getFullYear(), d.getMonth(), 1)),
      end: toKey(new Date(d.getFullYear(), d.getMonth() + 1, 0)),
    };
  }
  if (range === "quarter") {
    const q = Math.floor(d.getMonth() / 3) * 3;
    return {
      start: toKey(new Date(d.getFullYear(), q, 1)),
      end: toKey(new Date(d.getFullYear(), q + 3, 0)),
    };
  }
  return { start: `${d.getFullYear()}-01-01`, end: `${d.getFullYear()}-12-31` };
}

export interface PeriodStats {
  scheduled: number; // times the habit is due in the whole period (from its start date)
  done: number; // of those, completed so far
  extra: number; // completions on non-scheduled days
  bestStreak: number;
  /** Amount per "회" when combining with other items: the period's minutes for time targets, else 1. */
  scale: number;
}

export interface AmountTotals {
  cDone: number; // check-ins (회)
  cSched: number;
  tDone: number; // minutes, for time targets
  tSched: number;
}

/** How many times the habit has to be done in [start, end], and how many of those are done. */
export function periodStats(
  item: Item,
  index: DataIndex,
  start: string,
  end: string,
  today: string,
): PeriodStats {
  if (isPeriodTarget(item)) return periodTargetStats(item, index, start, end, today);
  let scheduled = 0;
  let done = 0;
  let extra = 0;
  let run = 0;
  let bestStreak = 0;
  for (let d = start < item.date ? item.date : start; d <= end; d = addDays(d, 1)) {
    if (item.end_date && d > item.end_date) break;
    const isDone = index.done.has(`${item.id}|${d}`);
    if (ruleOccurs(item, d)) {
      scheduled++;
      if (isDone) {
        done++;
        run++;
        bestStreak = Math.max(bestStreak, run);
      } else if (d < today) {
        run = 0; // today (and later) isn't over yet, so it doesn't break the streak
      }
    } else if (isDone) {
      extra++;
    }
  }
  return { scheduled, done, extra, bestStreak, scale: 1 };
}

/** "주에 3번" style items: the target counts once per week / month / year. */
function periodTargetStats(item: Item, index: DataIndex, start: string, end: string, today: string): PeriodStats {
  const period = item.target_period!;
  const target = targetOf(item);
  let scheduled = 0;
  let done = 0;
  let run = 0;
  let bestStreak = 0;
  let s = periodRange(period, start < item.date ? item.date : start, index.weekStart)[0];
  while (s <= end) {
    const [, e] = periodRange(period, s, index.weekStart);
    const sum = Math.min(target, index.periodSums.get(`${item.id}|${s}`) ?? 0);
    scheduled += target;
    done += sum;
    if (sum >= target) bestStreak = Math.max(bestStreak, ++run);
    else if (e < today) run = 0; // the current period isn't over yet
    s = addDays(e, 1);
  }
  // Time targets ("주에 6시간") count minutes; each period weighs as one 회 when combined.
  return { scheduled, done, extra: 0, bestStreak, scale: isTimeTarget(item) ? target : 1 };
}
