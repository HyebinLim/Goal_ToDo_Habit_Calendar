/**
 * 주간·월간·분기·연간 회고: rule-based, no AI.
 *
 *  - buildReviewSnapshot(): numbers only (the JSON saved as reviews.auto_snapshot). An AI
 *    comment can later be made from this alone.
 *  - renderReviewInsights(): sentences and suggestions from a snapshot (reviews.insights).
 */
import type { AppData, Item } from "./types";
import { addDays, diffDays, fromKey, startOfWeek, toKey } from "./date";
import { buildIndex, isPeriodTarget, occurrencesOn, timesOn, type DataIndex } from "./recurrence";
import { periodStats } from "./periods";
import { goalOverall } from "./goalStats";

export type ReviewType = "weekly" | "monthly" | "quarterly" | "yearly";
export const REVIEW_TYPES: ReviewType[] = ["weekly", "monthly", "quarterly", "yearly"];
export const REVIEW_NAME: Record<ReviewType, string> = { weekly: "주간", monthly: "월간", quarterly: "분기", yearly: "연간" };
const PREV_NAME: Record<ReviewType, string> = { weekly: "지난주", monthly: "지난달", quarterly: "지난 분기", yearly: "작년" };

/* ------------------------------------------------------------------ periods */

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO week (Monday–Sunday): the week's Thursday decides its year. */
function isoWeek(date: string): { year: number; week: number } {
  const monday = startOfWeek(date, 1);
  const thursday = fromKey(addDays(monday, 3));
  const year = thursday.getFullYear();
  const firstMonday = startOfWeek(`${year}-01-04`, 1);
  return { year, week: Math.floor(diffDays(monday, firstMonday) / 7) + 1 };
}

/** '2026-W52', '2026-12', '2026-Q4', '2026'. */
export function periodKeyOf(type: ReviewType, date: string): string {
  const d = fromKey(date);
  if (type === "weekly") {
    const { year, week } = isoWeek(date);
    return `${year}-W${pad(week)}`;
  }
  if (type === "monthly") return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  if (type === "quarterly") return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
  return String(d.getFullYear());
}

/** First and last day of a period, or null for a key that isn't one. */
export function reviewBounds(type: ReviewType, key: string): { start: string; end: string } | null {
  let m: RegExpExecArray | null;
  if (type === "weekly" && (m = /^(\d{4})-W(\d{2})$/.exec(key))) {
    const week = Number(m[2]);
    if (week < 1 || week > 53) return null;
    const start = addDays(startOfWeek(`${m[1]}-01-04`, 1), (week - 1) * 7);
    return periodKeyOf("weekly", start) === key ? { start, end: addDays(start, 6) } : null;
  }
  if (type === "monthly" && (m = /^(\d{4})-(\d{2})$/.exec(key))) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    if (mo < 1 || mo > 12) return null;
    return { start: `${y}-${pad(mo)}-01`, end: toKey(new Date(y, mo, 0)) };
  }
  if (type === "quarterly" && (m = /^(\d{4})-Q([1-4])$/.exec(key))) {
    const y = Number(m[1]);
    const q = Number(m[2]);
    return { start: `${y}-${pad(q * 3 - 2)}-01`, end: toKey(new Date(y, q * 3, 0)) };
  }
  if (type === "yearly" && /^\d{4}$/.test(key)) return { start: `${key}-01-01`, end: `${key}-12-31` };
  return null;
}

export function shiftReviewKey(type: ReviewType, key: string, step: -1 | 1): string {
  const b = reviewBounds(type, key)!;
  return periodKeyOf(type, step < 0 ? addDays(b.start, -1) : addDays(b.end, 1));
}

export function reviewLabel(type: ReviewType, key: string): string {
  const b = reviewBounds(type, key);
  if (!b) return key;
  const s = fromKey(b.start);
  const e = fromKey(b.end);
  if (type === "weekly") return `${s.getMonth() + 1}/${s.getDate()} ~ ${e.getMonth() + 1}/${e.getDate()}`;
  if (type === "monthly") return `${s.getFullYear()}년 ${s.getMonth() + 1}월`;
  if (type === "quarterly") return `${s.getFullYear()}년 ${Math.floor(s.getMonth() / 3) + 1}분기`;
  return `${s.getFullYear()}년`;
}

/** The periods that end on `date` (their review goes out that evening). */
export function reviewsEndingOn(date: string): ReviewType[] {
  return REVIEW_TYPES.filter((t) => reviewBounds(t, periodKeyOf(t, date))!.end === date);
}

/* ------------------------------------------------------------------ snapshot */

export type TimeBucket = "morning" | "afternoon" | "evening" | "anytime";
export const BUCKET_NAME: Record<TimeBucket, string> = {
  morning: "아침(12시 전)",
  afternoon: "오후(12~18시)",
  evening: "저녁(18시 이후)",
  anytime: "시간 미지정",
};

export interface HabitStat {
  id: string;
  title: string;
  goalIds: string[];
  scheduled: number;
  done: number;
  /** null when nothing was due. */
  rate: number | null;
  bestStreak: number;
  /** What a streak counts: 일 (every day), 회 (set days / every N), 주 · 개월 · 년 (N times a period). */
  streakUnit?: string;
  /** Its rate in each part of the period (weeks of a month, months of a quarter, …). */
  trend?: (number | null)[];
}

export interface GoalPaceStat {
  id: string;
  title: string;
  progress: number | null;
  paceStart: number | null;
  paceEnd: number | null;
  /** paceEnd − paceStart (null if either is unknown). */
  change: number | null;
}

export interface MovedStat {
  id: string;
  title: string;
  kind: Item["kind"];
  moved: number;
  failed: number;
}

export interface StaleTodo {
  id: string;
  title: string;
  date: string;
  origin: string;
  /** Days it has been waiting since it was first due. */
  days: number;
}

export interface TrendPoint {
  key: string;
  label: string;
  rate: number | null;
}

export interface ReviewSnapshot {
  version: 1;
  type: ReviewType;
  key: string;
  start: string;
  end: string;
  /** Counted up to here: the period's end, or today while it is still going. */
  upto: string;
  /** Nothing was due in the period (e.g. before the first goal started). */
  empty: boolean;
  habit: { done: number; scheduled: number; rate: number | null };
  todo: { done: number; total: number; rate: number | null };
  prev: { key: string; habitRate: number | null; todoRate: number | null };
  /** Change from the previous period, in %p (null without one to compare). */
  delta: { habit: number | null; todo: number | null };
  goals: GoalPaceStat[];
  habits: HabitStat[];
  /** High-priority todos (높음·보통) done in the period. */
  topTodos: { id: string; title: string; priority: number }[];
  /** Items moved (미루기) or failed twice or more in the period. */
  moved: MovedStat[];
  /** Past due occurrences, and those left undone, by weekday (0 = 일) and time of day. */
  weekday: { due: number[]; missed: number[] };
  buckets: Record<TimeBucket, { due: number; missed: number }>;
  /** Todos still undone 14+ days after they were first due. */
  stale: StaleTodo[];
  /** Earlier parts of the period: weeks of a month, months of a quarter, quarters of a year. */
  trend: TrendPoint[];
  /** Habits under 50% in two or more of those parts (the roll-up). */
  repeatedLow: { id: string; title: string; low: number; of: number }[];
}

const rate = (done: number, due: number) => (due > 0 ? done / due : null);
const pp = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.round((a - b) * 100));

function bucketOf(item: Item, date: string): TimeBucket {
  const t = timesOn(item, date).start_time ?? [...(item.reminder_times ?? [])].sort()[0] ?? null;
  if (!t) return "anytime";
  const h = Number(t.slice(0, 2));
  return h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
}

/** What a habit's streak counts: days if it's every day, periods for "N times a week", else times. */
export function streakUnitOf(i: Item): string {
  if (isPeriodTarget(i)) return ({ week: "주", month: "개월", year: "년" } as Record<string, string>)[i.target_period ?? ""] ?? "회";
  return i.recurrence === "daily" || (i.recurrence === "interval" && (i.recur_interval ?? 1) === 1) ? "일" : "회";
}

/** Each todo once: a repeating one that piled up several times shows at the time it waited longest. */
export function uniqueStale(list: StaleTodo[]): StaleTodo[] {
  const best = new Map<string, StaleTodo>();
  for (const t of list) {
    const b = best.get(t.id);
    if (!b || t.days > b.days) best.set(t.id, t);
  }
  return [...best.values()].sort((a, c) => c.days - a.days);
}

function habitsIn(data: AppData, idx: DataIndex, start: string, upto: string, today: string): HabitStat[] {
  const out: HabitStat[] = [];
  for (const i of data.items) {
    if (i.kind !== "habit" || i.parent_id || i.date > upto || (i.end_date && i.end_date < start)) continue;
    const st = periodStats(i, idx, start, upto, today);
    const scheduled = st.scheduled / st.scale;
    if (!scheduled) continue;
    const done = Math.min(scheduled, st.done / st.scale);
    const streakUnit = streakUnitOf(i);
    out.push({ id: i.id, title: i.title, goalIds: i.goal_ids, scheduled, done, rate: done / scheduled, bestStreak: st.bestStreak, streakUnit });
  }
  return out;
}

/** Todo occurrences due in [start, end] (the whole period, so leftovers count), done or not. */
function todosIn(data: AppData, idx: DataIndex, start: string, end: string) {
  let total = 0;
  let done = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    for (const o of occurrencesOn(data, idx, d)) {
      if (o.item.kind !== "todo" || (o.span && o.span.day > 1)) continue;
      total++;
      if (o.done) done++;
    }
  }
  return { total, done };
}

/** Habit and todo rates of a period, quickly (no insights). */
export function periodRates(data: AppData, idx: DataIndex, start: string, end: string, today: string) {
  const upto = end < today ? end : today;
  if (upto < start) return { habitRate: null, todoRate: null, rate: null };
  const hs = habitsIn(data, idx, start, upto, today);
  const hDone = hs.reduce((a, h) => a + h.done, 0);
  const hDue = hs.reduce((a, h) => a + h.scheduled, 0);
  const t = todosIn(data, idx, start, end);
  return { habitRate: rate(hDone, hDue), todoRate: rate(t.done, t.total), rate: rate(hDone + t.done, hDue + t.total) };
}

/** The data as it stood at the end of `day` (completions after it left out). */
function asOf(data: AppData, day: string): AppData {
  return { ...data, completions: data.completions.filter((c) => c.date <= day) };
}

/** Child periods for the roll-up: the weeks of a month, months of a quarter, quarters of a year. */
function childPeriods(type: ReviewType, start: string, end: string): { key: string; type: ReviewType; start: string; end: string }[] {
  const childType: ReviewType | null = type === "monthly" ? "weekly" : type === "quarterly" ? "monthly" : type === "yearly" ? "quarterly" : null;
  if (!childType) return [];
  const out: { key: string; type: ReviewType; start: string; end: string }[] = [];
  for (let d = start; d <= end; ) {
    const key = periodKeyOf(childType, d);
    const b = reviewBounds(childType, key)!;
    out.push({ key, type: childType, start: b.start < start ? start : b.start, end: b.end > end ? end : b.end });
    d = addDays(b.end, 1);
  }
  return out;
}

export function buildReviewSnapshot(
  data: AppData,
  type: ReviewType,
  key: string,
  today: string,
  weekStart: 0 | 1 = 0,
): ReviewSnapshot | null {
  const b = reviewBounds(type, key);
  if (!b) return null;
  const { start, end } = b;
  const upto = end < today ? end : today;
  const idx = buildIndex(data, weekStart);

  const habits = upto >= start ? habitsIn(data, idx, start, upto, today) : [];
  const hDone = habits.reduce((a, h) => a + h.done, 0);
  const hDue = habits.reduce((a, h) => a + h.scheduled, 0);
  const todo = upto >= start ? todosIn(data, idx, start, end) : { total: 0, done: 0 };

  const prevKey = shiftReviewKey(type, key, -1);
  const pb = reviewBounds(type, prevKey)!;
  const prev = periodRates(data, idx, pb.start, pb.end, today);
  const habitRate = rate(hDone, hDue);
  const todoRate = rate(todo.done, todo.total);

  // Day by day: where things were left undone, what was moved or failed.
  const weekday = { due: [0, 0, 0, 0, 0, 0, 0], missed: [0, 0, 0, 0, 0, 0, 0] };
  const buckets: ReviewSnapshot["buckets"] = {
    morning: { due: 0, missed: 0 },
    afternoon: { due: 0, missed: 0 },
    evening: { due: 0, missed: 0 },
    anytime: { due: 0, missed: 0 },
  };
  const topTodos: ReviewSnapshot["topTodos"] = [];
  const failed = new Map<string, number>();
  for (let d = start; d <= upto && d < today; d = addDays(d, 1)) {
    const dow = fromKey(d).getDay();
    for (const o of occurrencesOn(data, idx, d)) {
      if (o.span && o.span.day > 1) continue;
      const bk = bucketOf(o.item, d);
      weekday.due[dow]++;
      buckets[bk].due++;
      if (!o.done) {
        weekday.missed[dow]++;
        buckets[bk].missed++;
      }
      if (o.failed) failed.set(o.item.id, (failed.get(o.item.id) ?? 0) + 1);
    }
  }
  for (let d = start; d <= end; d = addDays(d, 1)) {
    for (const o of occurrencesOn(data, idx, d)) {
      if (o.item.kind === "todo" && o.done && o.item.priority && o.item.priority <= 2 && !(o.span && o.span.day > 1)) {
        topTodos.push({ id: o.item.id, title: o.item.title, priority: o.item.priority });
      }
    }
  }
  topTodos.sort((a, c) => a.priority - c.priority);

  const movedCount = new Map<string, number>();
  for (const o of data.overrides) {
    if (o.from_date === o.to_date || o.from_date < start || o.from_date > upto) continue;
    movedCount.set(o.item_id, (movedCount.get(o.item_id) ?? 0) + 1);
  }
  const moved: MovedStat[] = [];
  for (const id of new Set([...movedCount.keys(), ...failed.keys()])) {
    const item = idx.itemsById.get(id);
    const m = movedCount.get(id) ?? 0;
    const f = failed.get(id) ?? 0;
    if (item && m + f >= 2) moved.push({ id, title: item.title, kind: item.kind, moved: m, failed: f });
  }
  moved.sort((a, c) => c.moved + c.failed - (a.moved + a.failed));

  // Todos still waiting 14+ days after they were first due (as of the period's last counted day).
  const stale: StaleTodo[] = [];
  for (const i of data.items) {
    if (i.kind !== "todo" || i.no_date) continue;
    if (i.recurrence === "none") {
      if (i.date < upto && diffDays(upto, i.date) >= 14 && !idx.done.has(`${i.id}|${i.date}`) && !idx.failed.has(`${i.id}|${i.date}`)) {
        stale.push({ id: i.id, title: i.title, date: i.date, origin: i.date, days: diffDays(upto, i.date) });
      }
    }
  }
  for (const o of data.overrides) {
    const item = idx.itemsById.get(o.item_id);
    if (!item || item.kind !== "todo" || o.to_date === o.from_date) continue;
    const days = diffDays(o.to_date <= upto ? upto : o.to_date, o.from_date);
    if (days >= 14 && o.from_date <= upto && !idx.done.has(`${o.item_id}|${o.to_date}`)) {
      stale.push({ id: item.id, title: item.title, date: o.to_date, origin: o.from_date, days });
    }
  }
  stale.sort((a, c) => c.days - a.days);
  const staleOnce = uniqueStale(stale);

  // Goals: where they stood against plan when the period began and at its end.
  const before = addDays(start, -1);
  const dataBefore = asOf(data, before);
  const idxBefore = buildIndex(dataBefore, weekStart);
  const dataEnd = upto < today ? asOf(data, upto) : data;
  const idxEnd = upto < today ? buildIndex(dataEnd, weekStart) : idx;
  const goals: GoalPaceStat[] = data.goals
    .filter((g) => !g.archived)
    .map((g) => {
      const a = goalOverall(g, dataBefore, idxBefore, before);
      const z = goalOverall(g, dataEnd, idxEnd, upto);
      return {
        id: g.id,
        title: g.title,
        progress: z.progress,
        paceStart: a.pace,
        paceEnd: z.pace,
        change: a.pace !== null && z.pace !== null ? z.pace - a.pace : null,
      };
    });

  // Roll-up over the period's parts: the trend, and habits that kept falling short.
  const parts = childPeriods(type, start, end).filter((p) => p.start <= upto);
  const trend: TrendPoint[] = parts.map((p) => ({
    key: p.key,
    label: shortLabel(p.type, p.key),
    rate: periodRates(data, idx, p.start, p.end, today).rate,
  }));
  const lowCount = new Map<string, number>();
  const habitTrend = new Map<string, (number | null)[]>();
  parts.forEach((p, n) => {
    for (const h of habitsIn(data, idx, p.start, p.end < upto ? p.end : upto, today)) {
      if (h.scheduled >= 2 && h.rate !== null && h.rate < 0.5) lowCount.set(h.id, (lowCount.get(h.id) ?? 0) + 1);
      const row = habitTrend.get(h.id) ?? parts.map(() => null);
      row[n] = h.rate;
      habitTrend.set(h.id, row);
    }
  });
  for (const h of habits) if (habitTrend.has(h.id)) h.trend = habitTrend.get(h.id);
  const repeatedLow = [...lowCount]
    .filter(([, n]) => n >= 2)
    .map(([id, n]) => ({ id, title: idx.itemsById.get(id)?.title ?? "", low: n, of: parts.length }))
    .sort((a, c) => c.low - a.low);

  return {
    version: 1,
    type,
    key,
    start,
    end,
    upto,
    empty: hDue === 0 && todo.total === 0,
    habit: { done: Math.round(hDone * 10) / 10, scheduled: Math.round(hDue * 10) / 10, rate: habitRate },
    todo: { done: todo.done, total: todo.total, rate: todoRate },
    prev: { key: prevKey, habitRate: prev.habitRate, todoRate: prev.todoRate },
    delta: { habit: pp(habitRate, prev.habitRate), todo: pp(todoRate, prev.todoRate) },
    goals,
    habits: habits.sort((a, c) => (c.rate ?? 0) - (a.rate ?? 0)),
    topTodos: topTodos.slice(0, 10),
    moved: moved.slice(0, 10),
    weekday,
    buckets,
    stale: staleOnce.slice(0, 20),
    trend,
    repeatedLow,
  };
}

function shortLabel(type: ReviewType, key: string): string {
  const b = reviewBounds(type, key)!;
  const s = fromKey(b.start);
  if (type === "weekly") return `${s.getMonth() + 1}/${s.getDate()}`;
  if (type === "monthly") return `${s.getMonth() + 1}월`;
  if (type === "quarterly") return `${Math.floor(s.getMonth() / 3) + 1}분기`;
  return key;
}

/* ------------------------------------------------------------------ insights */

export type Suggestion =
  | { kind: "habit"; itemId: string; title: string; text: string }
  | { kind: "todo"; itemId: string; title: string; date: string; origin: string; text: string; carryTo: string }
  | { kind: "goal"; goalId: string; title: string; text: string; verdict: "유지" | "축소" | "교체 후보" };

export interface HabitRow {
  id: string;
  title: string;
  rate: number | null;
  done: number;
  scheduled: number;
  /** "최장 4주 연속", or "" (also "N회 실패" for a habit stuck on failures). */
  note: string;
  trend?: (number | null)[];
}

/** What the parts of a period are called (a month's weeks, a quarter's months, a year's quarters). */
export const PART_UNIT: Record<ReviewType, string> = { weekly: "일", monthly: "주", quarterly: "개월", yearly: "분기" };
const THIS_NAME: Record<ReviewType, string> = { weekly: "이번 주", monthly: "이번 달", quarterly: "이번 분기", yearly: "올해" };

const tier = (r: number) => (r >= 0.8 ? "잘 지켰어요" : r >= 0.6 ? "꽤 지켰어요" : r >= 0.4 ? "절반쯤 지켰어요" : "많이 놓쳤어요");
const tierTodo = (r: number) => (r >= 0.8 ? "잘 챙겼어요" : r >= 0.6 ? "꽤 챙겼어요" : r >= 0.4 ? "절반쯤 챙겼어요" : "많이 밀렸어요");

export interface ReviewInsights {
  version: 1;
  /** One line for the notification and the list. */
  headline: string;
  good: string[];
  stuck: string[];
  /** 잘한 것: habits (up to 3 lines) and the important todos done (up to 3 names, then how many more). */
  goodHabits?: string[];
  goodTodos?: string[];
  goodTodosMore?: number;
  /** 막힌 것, habits and todos apart. */
  stuckHabits?: string[];
  stuckTodos?: string[];
  /** The same habits with their numbers, for the bars. */
  goodHabitRows?: HabitRow[];
  stuckHabitRows?: HabitRow[];
  /** One sentence on the period, at the top. */
  summary?: string;
  patterns: string[];
  suggestions: Suggestion[];
}

const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);
const signedPp = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(n)}%p`;
const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

export function renderReviewInsights(s: ReviewSnapshot, today: string): ReviewInsights {
  s = { ...s, stale: uniqueStale(s.stale) };
  const head = [
    s.habit.rate !== null ? `습관 ${pct(s.habit.rate)}` : null,
    s.todo.rate !== null ? `할일 ${pct(s.todo.rate)}` : null,
  ].filter(Boolean);
  const d = s.delta.habit ?? s.delta.todo;
  const headline = s.empty
    ? "아직 집계할 기록이 없어요"
    : `${head.join(" · ")}${d !== null ? ` (${PREV_NAME[s.type]} 대비 ${signedPp(d)})` : ""}`;

  // 잘한 것: 습관 (최대 3줄), 중요 할일 (최대 3개)
  const goodHabits: string[] = [];
  const strong = s.habits
    .filter((h) => h.scheduled >= 3 && (h.rate ?? 0) >= 0.8)
    .sort((a, c) => (c.rate ?? 0) - (a.rate ?? 0) || c.bestStreak - a.bestStreak);
  const unit = (h: HabitStat) => h.streakUnit ?? "회";
  const streakNote = (h: HabitStat) => (h.bestStreak >= 3 ? `최장 ${h.bestStreak}${unit(h)} 연속` : "");
  const row = (h: HabitStat, note: string): HabitRow => ({ id: h.id, title: h.title, rate: h.rate, done: h.done, scheduled: h.scheduled, note, trend: h.trend });
  const goodHabitRows: HabitRow[] = [];
  for (const h of strong.slice(0, 3)) {
    goodHabits.push(`${h.title} ${pct(h.rate)} 달성 (${h.done}/${h.scheduled})${streakNote(h) ? ` · ${streakNote(h)}` : ""}`);
    goodHabitRows.push(row(h, streakNote(h)));
  }
  const streak = [...s.habits].sort((a, c) => c.bestStreak - a.bestStreak)[0];
  if (goodHabits.length < 3 && streak && streak.bestStreak >= 3 && !strong.slice(0, 3).some((h) => h.id === streak.id)) {
    goodHabits.push(`${streak.title} ${streak.bestStreak}${unit(streak)} 연속 유지`);
    goodHabitRows.push(row(streak, `${streak.bestStreak}${unit(streak)} 연속 유지`));
  }
  // All of them: the page fills up to 3 lines and counts the rest ("외 N개").
  const goodTodos = s.topTodos.map((t) => t.title);
  const goodTodosMore = 0;
  const good = [...goodHabits];
  if (goodTodos.length) good.push(`중요 할일 완료: ${goodTodos.slice(0, 3).join(", ")}${goodTodos.length > 3 ? ` 외 ${goodTodos.length - 3}개` : ""}`);

  // 막힌 것: 습관과 할일 따로 (각 최대 3)
  const weak = s.habits.filter((h) => h.scheduled >= 3 && (h.rate ?? 1) < 0.5).sort((a, c) => (a.rate ?? 0) - (c.rate ?? 0));
  const stuckHabits = weak.slice(0, 3).map((h) => `${h.title} ${pct(h.rate)} (${h.done}/${h.scheduled})`);
  const stuckHabitRows: HabitRow[] = weak.slice(0, 3).map((h) => row(h, ""));
  for (const m of s.moved) {
    if (stuckHabits.length >= 3) break;
    if (m.kind !== "habit" || weak.some((h) => h.id === m.id)) continue;
    const note = m.failed ? `${m.failed}회 실패` : `${m.moved}회 연기`;
    stuckHabits.push(`${m.title} ${note}`);
    const h = s.habits.find((x) => x.id === m.id);
    stuckHabitRows.push(h ? row(h, note) : { id: m.id, title: m.title, rate: null, done: 0, scheduled: 0, note });
  }
  const stuckTodos: string[] = [];
  for (const m of s.moved) {
    if (stuckTodos.length >= 3) break;
    if (m.kind !== "todo") continue;
    const what = [m.moved ? `${m.moved}회 연기` : null, m.failed ? `${m.failed}회 실패` : null].filter(Boolean).join(" · ");
    stuckTodos.push(`${m.title} ${what}`);
  }
  const stuck = [...stuckHabits, ...stuckTodos];

  // 패턴 (실제 데이터에서만, 최대 3)
  const patterns: string[] = [];
  const totalDue = s.weekday.due.reduce((a, n) => a + n, 0);
  const totalMissed = s.weekday.missed.reduce((a, n) => a + n, 0);
  const base = totalDue ? totalMissed / totalDue : 0;
  let worstDay = -1;
  let worstDayRate = 0;
  s.weekday.due.forEach((due, i) => {
    const r = due >= 3 ? s.weekday.missed[i] / due : 0;
    if (r > worstDayRate) {
      worstDayRate = r;
      worstDay = i;
    }
  });
  if (worstDay >= 0 && worstDayRate >= 0.4 && worstDayRate - base >= 0.15) {
    patterns.push(`${WEEKDAY[worstDay]}요일에 미완료가 몰려 있어요 (미완료 ${pct(worstDayRate)}, 평균 ${pct(base)})`);
  }
  const bk = (Object.keys(s.buckets) as TimeBucket[])
    .filter((k) => k !== "anytime" && s.buckets[k].due >= 4)
    .map((k) => ({ k, r: s.buckets[k].missed / s.buckets[k].due }))
    .sort((a, c) => c.r - a.r)[0];
  if (bk && bk.r >= 0.4 && bk.r - base >= 0.15) {
    patterns.push(`${BUCKET_NAME[bk.k]} 항목을 자주 놓쳤어요 (미완료 ${pct(bk.r)}, 평균 ${pct(base)})`);
  }
  const drop = s.goals.filter((g) => g.change !== null && g.change <= -0.03).sort((a, c) => a.change! - c.change!)[0];
  if (drop) {
    const linkedWeak = s.habits.filter((h) => h.goalIds.includes(drop.id) && (h.rate ?? 1) < 0.6).slice(0, 2);
    patterns.push(
      `${drop.title}이(가) 계획 대비 ${signedPp(Math.round(drop.change! * 100))} 떨어졌어요` +
        (linkedWeak.length ? ` — 연결 습관 ${linkedWeak.map((h) => `${h.title}(${pct(h.rate)})`).join(", ")} 체크가 적었어요` : ""),
    );
  }
  if (patterns.length < 3 && s.repeatedLow.length) {
    const r = s.repeatedLow[0];
    const u = PART_UNIT[s.type];
    patterns.push(`${r.title}: ${r.of}${u} 중 ${r.low}${u}는 달성률 50% 미만이었어요`);
  }
  if (patterns.length < 3 && s.stale.length) {
    const names = s.stale.slice(0, 3).map((t) => t.title).join(", ");
    patterns.push(`2주 넘게 밀린 할 일 ${s.stale.length}개: ${names}${s.stale.length > 3 ? ` 외 ${s.stale.length - 3}개` : ""}`);
  }

  // 다음 기간 방향성 (1~3)
  const suggestions: Suggestion[] = [];
  const nextStart = addDays(s.end, 1);
  const carryTo = nextStart > today ? nextStart : today;
  if (s.type === "quarterly" || s.type === "yearly") {
    const ranked = s.goals.filter((g) => g.paceEnd !== null).sort((a, c) => a.paceEnd! - c.paceEnd!);
    for (const g of ranked.slice(0, 3)) {
      const p = g.paceEnd!;
      const verdict = p >= -0.05 ? "유지" : p >= -0.15 ? "축소" : "교체 후보";
      const text =
        verdict === "유지"
          ? `계획대로 가고 있어요 (${signedPp(Math.round(p * 100))}). 지금 방식을 유지하세요`
          : verdict === "축소"
            ? `계획보다 ${Math.abs(Math.round(p * 100))}%p 뒤처져요. 세부 목표나 기한을 줄여 보세요`
            : `계획보다 ${Math.abs(Math.round(p * 100))}%p 뒤처져요. 다른 세부 목표로 바꿀지 검토해 보세요`;
      suggestions.push({ kind: "goal", goalId: g.id, title: g.title, text, verdict });
    }
  } else {
    for (const h of weak.slice(0, 3)) {
      suggestions.push({ kind: "habit", itemId: h.id, title: h.title, text: pct(h.rate) });
    }
    for (const t of s.stale.slice(0, 3)) {
      suggestions.push({ kind: "todo", itemId: t.id, title: t.title, date: t.date, origin: t.origin, carryTo, text: `${t.days}일 밀림` });
    }
  }

  // 한 줄 결론
  const parts = [
    s.habit.rate !== null ? `습관은 ${tier(s.habit.rate)}(${pct(s.habit.rate)})` : null,
    s.todo.rate !== null ? `할일은 ${tierTodo(s.todo.rate)}(${pct(s.todo.rate)})` : null,
  ].filter(Boolean);
  const moves = [
    s.delta.habit !== null && s.delta.habit !== 0 ? `습관 ${signedPp(s.delta.habit)}` : null,
    s.delta.todo !== null && s.delta.todo !== 0 ? `할일 ${signedPp(s.delta.todo)}` : null,
  ].filter(Boolean);
  const summary = s.empty
    ? "아직 집계할 기록이 없어요"
    : `${THIS_NAME[s.type]} ${parts.join(", ")}.${moves.length ? ` ${PREV_NAME[s.type]}보다 ${moves.join(" · ")}.` : ""}`;

  return {
    version: 1,
    headline,
    summary,
    goodHabitRows,
    stuckHabitRows,
    good,
    stuck,
    goodHabits,
    goodTodos,
    goodTodosMore,
    stuckHabits,
    stuckTodos,
    patterns: patterns.slice(0, 3),
    suggestions: suggestions.slice(0, 6),
  };
}

export function reviewUrl(type: ReviewType, key: string): string {
  return `/reviews/${type}/${key}`;
}
