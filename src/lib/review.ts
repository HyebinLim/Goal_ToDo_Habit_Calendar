import type { AppData, Goal, Item, ReviewPeriod } from "./types";
import { addDays, weekOfMonth } from "./date";
import { formatAmount, type DataIndex } from "./recurrence";
import { periodBounds, periodStats } from "@/components/HabitTracker";

/** "12월 2주차", "12월", "2026년". */
export function reviewLabel(period: ReviewPeriod, start: string, weekStart: 0 | 1): string {
  if (period === "week") {
    const wk = weekOfMonth(start, weekStart);
    return `${Number(wk.month.slice(5))}월 ${wk.week}주차`;
  }
  if (period === "month") return `${Number(start.slice(5, 7))}월`;
  return `${start.slice(0, 4)}년`;
}

export const PREV_WORD: Record<ReviewPeriod, string> = { week: "지난주", month: "지난달", year: "작년" };
/** How many earlier periods make up "평소". */
const BASELINE_COUNT: Record<ReviewPeriod, number> = { week: 4, month: 3, year: 1 };

/** The period just before the one starting at `start`. */
export function previousPeriod(period: ReviewPeriod, start: string, weekStart: 0 | 1) {
  return periodBounds(period, addDays(start, -1), weekStart);
}

interface ItemResult {
  item: Item;
  /** In 회 units (time periods weigh as one), for rates. */
  done: number;
  sched: number;
  /** "4/7회", "4.5/6시간", "완료", "미완료". */
  label: string;
  oneOff: boolean;
}

/** How the item went in [start, end] (end already clipped to today). null when it wasn't due. */
function itemResult(item: Item, index: DataIndex, start: string, end: string, today: string): ItemResult | null {
  if (end < start || item.date > end) return null;
  if (item.recurrence === "none") {
    if (item.date < start) return null;
    const done = index.done.has(`${item.id}|${item.date}`);
    // An undated todo only counts once it's done (on that day); until then it isn't due.
    if (item.no_date && !done) return null;
    return { item, done: done ? 1 : 0, sched: 1, label: done ? "완료" : "미완료", oneOff: true };
  }
  const st = periodStats(item, index, start, end, today);
  if (st.scheduled === 0) return null;
  const label =
    st.scale > 1
      ? `${formatAmount(item, st.done).replace(/[^0-9.]+$/, "")}/${formatAmount(item, st.scheduled)}`
      : `${st.done}/${st.scheduled}회`;
  return { item, done: st.done / st.scale, sched: st.scheduled / st.scale, label, oneOff: false };
}

const pct = (done: number, sched: number) => (sched ? Math.round((done / sched) * 100) : 0);

export interface KindRate {
  pct: number;
  /** Change from the previous period in %p; null when there's nothing to compare. */
  delta: number | null;
  done: number;
  sched: number;
}

export interface GoalLine {
  goal: Goal;
  pct: number;
  base: number | null; // 평소 %
  items: { name: string; label: string; todo: boolean }[];
}

export interface ReviewSummary {
  todo: KindRate | null;
  habit: KindRate | null;
  good: GoalLine[];
  missed: GoalLine[];
  /** Items without a goal that went clearly better / worse than usual. */
  otherGood: { name: string; label: string }[];
  otherMissed: { name: string; label: string }[];
  postponed: number;
  mostPostponed: { name: string; count: number } | null;
  /** Dates actually summarised (end is clipped to today). */
  start: string;
  end: string;
}

function sum(rs: (ItemResult | null)[]) {
  let done = 0;
  let sched = 0;
  for (const r of rs) {
    if (!r) continue;
    done += r.done;
    sched += r.sched;
  }
  return { done, sched };
}

/**
 * Template-made look back over one period: to-do and habit rates vs. the previous period,
 * goals that went better / worse than their own usual (the earlier periods' average) and
 * the items behind that. Comparing each goal with itself keeps easy habits from always
 * looking "best".
 */
export function buildReviewSummary(
  data: AppData,
  index: DataIndex,
  period: ReviewPeriod,
  start: string,
  today: string,
  weekStart: 0 | 1,
): ReviewSummary {
  const { end: fullEnd } = periodBounds(period, start, weekStart);
  const end = fullEnd < today ? fullEnd : today;
  const items = data.items;

  // Earlier periods, newest first.
  const earlier: { start: string; end: string }[] = [];
  let s = start;
  for (let i = 0; i < BASELINE_COUNT[period]; i++) {
    const p = previousPeriod(period, s, weekStart);
    earlier.push(p);
    s = p.start;
  }

  const now = new Map(items.map((i) => [i.id, itemResult(i, index, start, end, today)]));
  const prev = new Map(items.map((i) => [i.id, itemResult(i, index, earlier[0].start, earlier[0].end, today)]));
  const base = new Map(
    items.map((i) => [i.id, sum(earlier.map((p) => itemResult(i, index, p.start, p.end, today)))]),
  );

  const kind = (k: Item["kind"]): KindRate | null => {
    const ks = items.filter((i) => i.kind === k);
    const a = sum(ks.map((i) => now.get(i.id) ?? null));
    if (!a.sched) return null;
    const b = sum(ks.map((i) => prev.get(i.id) ?? null));
    return {
      pct: pct(a.done, a.sched),
      delta: b.sched ? pct(a.done, a.sched) - pct(b.done, b.sched) : null,
      done: a.done,
      sched: a.sched,
    };
  };

  const itemDelta = (i: Item) => {
    const r = now.get(i.id);
    const b = base.get(i.id)!;
    if (!r) return null;
    return r.done / r.sched - (b.sched ? b.done / b.sched : r.done / r.sched);
  };
  const name = (i: Item) => (i.kind === "todo" && i.recurrence === "none" ? `할 일 ${i.title}` : i.title);

  const good: GoalLine[] = [];
  const missed: GoalLine[] = [];
  for (const goal of data.goals) {
    if (goal.archived) continue;
    const linked = items.filter((i) => i.goal_ids.includes(goal.id));
    const a = sum(linked.map((i) => now.get(i.id) ?? null));
    if (!a.sched) continue;
    const b = linked.reduce(
      (acc, i) => ({ done: acc.done + base.get(i.id)!.done, sched: acc.sched + base.get(i.id)!.sched }),
      { done: 0, sched: 0 },
    );
    const p = pct(a.done, a.sched);
    const bp = b.sched ? pct(b.done, b.sched) : null;
    const delta = bp === null ? null : p - bp;
    const isGood = delta !== null ? delta >= 10 && a.done > 0 : p >= 80;
    const isMissed = delta !== null ? delta <= -10 : p < 50;
    if (!isGood && !isMissed) continue;

    const results = linked.map((i) => now.get(i.id)).filter((r): r is ItemResult => Boolean(r));
    const picks = isGood
      ? results
          .filter((r) => r.done > 0)
          .sort((x, y) => (itemDelta(y.item) ?? 0) - (itemDelta(x.item) ?? 0) || y.done / y.sched - x.done / x.sched)
      : results
          .filter((r) => r.done < r.sched)
          .sort((x, y) => (itemDelta(x.item) ?? 0) - (itemDelta(y.item) ?? 0) || y.sched - y.done - (x.sched - x.done));
    const line: GoalLine = {
      goal,
      pct: p,
      base: bp,
      items: picks.slice(0, 3).map((r) => ({ name: name(r.item), label: r.label, todo: r.oneOff })),
    };
    (isGood ? good : missed).push(line);
  }
  const byGap = (l: GoalLine) => Math.abs(l.pct - (l.base ?? 50));
  good.sort((x, y) => byGap(y) - byGap(x));
  missed.sort((x, y) => byGap(y) - byGap(x));

  // Repeating items with no goal: only clear changes against their own usual.
  const otherGood: { name: string; label: string }[] = [];
  const otherMissed: { name: string; label: string }[] = [];
  const loose = items
    .filter((i) => i.goal_ids.length === 0 && i.recurrence !== "none" && base.get(i.id)!.sched > 0)
    .map((i) => ({ i, d: itemDelta(i) }))
    .filter((x): x is { i: Item; d: number } => x.d !== null);
  for (const { i, d } of [...loose].sort((x, y) => y.d - x.d)) {
    if (d >= 0.2 && otherGood.length < 2) otherGood.push({ name: i.title, label: now.get(i.id)!.label });
  }
  for (const { i, d } of [...loose].sort((x, y) => x.d - y.d)) {
    if (d <= -0.2 && otherMissed.length < 2) otherMissed.push({ name: i.title, label: now.get(i.id)!.label });
  }

  // Postponed occurrences (repeating items keep a record of each move).
  const counts = new Map<string, number>();
  let postponed = 0;
  for (const o of data.overrides) {
    if (o.from_date < start || o.from_date > end || o.to_date <= o.from_date) continue;
    postponed++;
    counts.set(o.item_id, (counts.get(o.item_id) ?? 0) + 1);
  }
  let mostPostponed: ReviewSummary["mostPostponed"] = null;
  for (const [id, c] of counts) {
    const it = index.itemsById.get(id);
    if (it && c >= 2 && (!mostPostponed || c > mostPostponed.count)) mostPostponed = { name: it.title, count: c };
  }

  return {
    todo: kind("todo"),
    habit: kind("habit"),
    good: good.slice(0, 3),
    missed: missed.slice(0, 3),
    otherGood,
    otherMissed,
    postponed,
    mostPostponed,
    start,
    end,
  };
}
