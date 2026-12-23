import type { AppData, Item, Occurrence } from "./types";
import { addDays, diffDays } from "./date";
import { buildIndex, formatProgress, isPeriodTarget, occurrencesOn, PERIOD_LABELS, recurrenceText, targetOf, type DataIndex } from "./recurrence";
import { goalMetricValues, metricProgress, milestoneDone, milestoneName } from "./goalPlan";
import { goalOverall, goalPlan } from "./goalStats";
import { periodBounds } from "./periods";
import { PRIORITIES } from "./priority";

const pct = (x: number | null) => (x === null ? null : Math.round(x * 100));

function timeOf(item: Item): string | null {
  return item.start_time ? (item.end_time ? `${item.start_time}-${item.end_time}` : item.start_time) : null;
}

function statusOf(o: Occurrence, today: string): "done" | "failed" | "partial" | "open" | "missed" {
  if (o.done) return "done";
  if (o.failed) return "failed";
  if (o.count > 0) return "partial";
  return o.date < today ? "missed" : "open";
}

function occ(o: Occurrence, today: string, goalTitle: (id: string) => string | undefined) {
  return {
    title: o.item.title,
    kind: o.item.kind === "todo" ? "할 일" : "습관",
    time: timeOf(o.item),
    status: statusOf(o, today),
    progress: targetOf(o.item) > 1 && !isPeriodTarget(o.item) ? formatProgress(o.item, o.count, targetOf(o.item)) : null,
    goals: o.item.goal_ids.map(goalTitle).filter(Boolean),
    moved_from: o.origin !== o.date ? o.origin : null,
  };
}

/** Read-only snapshot for another AI: plain titles and dates, no internal ids. */
export function buildAiFeed(data: AppData, opts: { today: string; timeZone: string; weekStart: 0 | 1; days: number }) {
  const { today, weekStart } = opts;
  const index: DataIndex = buildIndex(data, weekStart);
  const goalsById = new Map(data.goals.map((g) => [g.id, g]));
  const goalTitle = (id: string) => goalsById.get(id)?.title;
  const itemsById = new Map(data.items.map((i) => [i.id, i]));
  const week = periodBounds("week", today, weekStart);

  const goals = data.goals
    .slice()
    .sort((a, b) => Number(a.archived) - Number(b.archived) || (a.position ?? 1e9) - (b.position ?? 1e9))
    .map((g) => {
      const values = goalMetricValues(g, data, index, today);
      const overall = goalOverall(g, data, index, today);
      return {
        title: g.title,
        description: g.description,
        completed: g.archived,
        target_date: g.target_date,
        days_left: g.target_date ? diffDays(g.target_date, today) : null,
        progress_pct: pct(overall.progress),
        expected_pct_by_now: pct(overall.expected),
        pace_pct_points: pct(overall.pace),
        metrics: (g.metrics ?? []).map((m) => ({
          label: m.label,
          kind: m.kind === "manual" ? "직접 입력" : m.kind === "count" ? "완료 횟수" : "성공한 주",
          start: m.start,
          current: values.get(m.id) ?? null,
          target: m.target,
          unit: m.unit,
          progress_pct: pct(metricProgress(m, values.get(m.id) ?? null)),
          counting_since: m.since,
          counted_items: m.item_ids.map((id) => itemsById.get(id)?.title).filter(Boolean),
        })),
        milestones: (g.milestones ?? [])
          .slice()
          .sort((a, b) => a.due.localeCompare(b.due))
          .map((ms) => ({ name: milestoneName(g, ms), due: ms.due, done: milestoneDone(g, ms, values) })),
        this_week: goalPlan(g.id, data.items, index, week.start, week.end, today).map((x) => ({
          title: x.item.title,
          kind: x.item.kind === "todo" ? "할 일" : "습관",
          done: x.done,
          scheduled: x.scheduled,
        })),
        linked_items: data.items.filter((i) => i.goal_ids.includes(g.id)).map((i) => i.title),
      };
    });

  const items = data.items.map((i) => ({
    title: i.title,
    kind: i.kind === "todo" ? "할 일" : "습관",
    repeat: recurrenceText(i) || null,
    date: i.no_date ? null : i.date,
    until: i.recurrence === "none" ? null : i.end_date,
    last_day: i.recurrence === "none" ? i.end_date : null,
    time: timeOf(i),
    reminders: i.reminder_times.length ? i.reminder_times : null,
    target: i.target_count ? `${PERIOD_LABELS[i.target_period ?? "day"]} ${i.target_count}${i.target_unit === "hour" ? "시간" : i.target_unit === "minute" ? "분" : "번"}` : null,
    priority: i.kind === "todo" && i.priority ? PRIORITIES[i.priority].label : null,
    goals: i.goal_ids.map(goalTitle).filter(Boolean),
    parent: i.parent_id ? (itemsById.get(i.parent_id)?.title ?? null) : null,
    note: i.note,
    done: i.recurrence === "none" ? index.done.has(`${i.id}|${i.date}`) : null,
  }));

  const day = (date: string) => occurrencesOn(data, index, date).map((o) => occ(o, today, goalTitle));
  const upcoming = Array.from({ length: 7 }, (_, n) => addDays(today, n + 1)).map((date) => ({ date, items: day(date) }));

  const history = Array.from({ length: opts.days }, (_, n) => addDays(today, -(n + 1))).map((date) => {
    const list = occurrencesOn(data, index, date);
    const done = list.filter((o) => o.done);
    return {
      date,
      rate_pct: list.length ? Math.round((done.length / list.length) * 100) : null,
      done: done.map((o) => o.item.title),
      failed: list.filter((o) => o.failed).map((o) => o.item.title),
      missed: list.filter((o) => !o.done && !o.failed).map((o) => o.item.title),
    };
  });

  return {
    about:
      "Read-only snapshot of one person's goal / to-do / habit app (Korean). Dates are YYYY-MM-DD in the person's time zone. " +
      "status: done, failed, partial (some of several check-ins), open (still to do), missed (past and not done). " +
      "pace_pct_points: progress minus where the goal should be by now (negative = behind plan).",
    generated_at: new Date().toISOString(),
    today,
    time_zone: opts.timeZone,
    week: week,
    goals,
    today_items: day(today),
    next_7_days: upcoming,
    history,
    items,
  };
}
