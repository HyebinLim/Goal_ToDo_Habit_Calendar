"use client";

import { useEffect, useRef } from "react";
import type { Item } from "@/lib/types";
import {
  WEEKDAYS_KO,
  addDays,
  dayOfWeek,
  fromKey,
  rangeKeys,
  startOfWeek,
  toKey,
} from "@/lib/date";
import { formatAmount, isPeriodTarget, isTimeTarget, periodRange, ruleOccurs, targetOf, type DataIndex } from "@/lib/recurrence";
import { useData } from "./providers/DataProvider";
import { cx, ProgressBar } from "./ui";

export type TrackRange = "week" | "month" | "year";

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

const hours = (m: number) => Math.round((m / 60) * 10) / 10;

/** "8/50회 · 3.5/6시간": check-ins and time kept apart. */
export function amountLabel(a: AmountTotals): React.ReactNode {
  const parts: React.ReactNode[] = [];
  if (a.cSched > 0 || a.tSched === 0)
    parts.push(
      <span key="c">
        <b className="text-fg">{a.cDone}</b>/{a.cSched}회
      </span>,
    );
  if (a.tSched > 0)
    parts.push(
      <span key="t">
        <b className="text-fg">{hours(a.tDone)}</b>/{hours(a.tSched)}시간
      </span>,
    );
  return parts.reduce<React.ReactNode[]>((acc, p, i) => (i ? [...acc, " · ", p] : [p]), []);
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

type CellState = "done" | "partial" | "failed" | "missed" | "due" | "rest" | "future";

function cellState(item: Item, index: DataIndex, d: string, today: string): CellState {
  if (isPeriodTarget(item)) {
    // Each day just shows whether a check-in happened; there is no "missed" day.
    if (index.dayCounts.get(`${item.id}|${d}`)) return "done";
    if (index.failed.has(`${item.id}|${d}`)) return "failed";
    if (d > today) return "future";
    return d === today && !index.done.has(`${item.id}|${d}`) ? "due" : "rest";
  }
  if (index.done.has(`${item.id}|${d}`)) return "done";
  if (index.failed.has(`${item.id}|${d}`)) return "failed";
  if (index.counts.get(`${item.id}|${d}`)) return "partial";
  if (d > today) return "future";
  if (!ruleOccurs(item, d)) return "rest";
  return d === today ? "due" : "missed";
}

function weekdayOrder(weekStart: 0 | 1) {
  return Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7);
}

const dowColor = (dow: number) =>
  dow === 0 ? "text-red-500" : dow === 6 ? "text-blue-500" : "text-muted";


export function HabitTracker({
  item,
  range,
  anchor,
  weekStart,
  color,
  today,
}: {
  item: Item;
  range: TrackRange;
  anchor: string;
  weekStart: 0 | 1;
  color: string;
  today: string;
}) {
  const { index, setStatus } = useData();
  const { start, end } = periodBounds(range, anchor, weekStart);
  const stats = periodStats(item, index, start, end, today);

  const toggle = (d: string) => {
    if (d > today) return;
    // Cycle: 미완료 → 완료 → 실패 → 미완료
    const key = `${item.id}|${d}`;
    if (isPeriodTarget(item)) return void setStatus(item.id, d, index.dayCounts.has(key) ? null : "done");
    void setStatus(item.id, d, index.done.has(key) ? "failed" : index.failed.has(key) ? null : "done");
  };


  return (
    <div className={cx("border-t border-line/70", range === "year" ? "mt-3 pt-3" : "mt-2 pt-2")}>
      {range === "week" && (
        <WeekStrip item={item} index={index} start={start} color={color} today={today} onToggle={toggle} />
      )}
      {range === "month" && (
        <MonthGrid
          item={item}
          index={index}
          start={start}
          end={end}
          weekStart={weekStart}
          color={color}
          today={today}
          onToggle={toggle}
        />
      )}
      {range === "year" && (
        <YearHeatmap
          item={item}
          index={index}
          start={start}
          end={end}
          weekStart={weekStart}
          color={color}
          today={today}
        />
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
        <div className="w-full min-w-0 basis-full">
          <div className="flex items-center gap-2.5">
            <div className="min-w-0 flex-1">
              <ProgressBar value={stats.scheduled ? stats.done / stats.scheduled : 0} color={color} />
            </div>
            <span>
              {stats.scale > 1 ? (
                <>
                  <b className="text-fg">{formatAmount(item, stats.done).replace(/[^0-9.]+$/, "")}</b>/
                  {formatAmount(item, stats.scheduled)}
                </>
              ) : (
                <>
                  <b className="text-fg">{stats.done}</b>/{stats.scheduled}회
                </>
              )}
            </span>
            <b className="w-9 text-right text-fg">
              {stats.scheduled ? Math.round((stats.done / stats.scheduled) * 100) : 0}%
            </b>
          </div>
        </div>
        {range !== "week" && stats.bestStreak > 1 && (
          <span>
            최장 연속 {stats.bestStreak}
            {isPeriodTarget(item) ? { day: "일", week: "주", month: "개월", year: "년" }[item.target_period!] : "일"}
          </span>
        )}
        {stats.extra > 0 && <span>추가 기록 {stats.extra}회</span>}
      </div>
    </div>
  );
}

interface CellProps {
  item: Item;
  index: DataIndex;
  color: string;
  today: string;
}

function cellStyle(state: CellState, color: string): React.CSSProperties {
  switch (state) {
    case "done":
      return { background: color, color: "white" };
    case "partial":
      return { background: `color-mix(in srgb, ${color} 38%, var(--surface))`, color: "var(--fg)" };
    case "failed":
      return { background: "color-mix(in srgb, #ef4444 16%, var(--surface))", color: "#ef4444", boxShadow: "inset 0 0 0 1.5px #ef444499" };
    case "due":
      return { boxShadow: `inset 0 0 0 2px ${color}` };
    case "missed":
      return { boxShadow: `inset 0 0 0 1.5px color-mix(in srgb, ${color} 45%, transparent)` };
    case "rest":
      return { background: "var(--surface-2)" };
    case "future":
      return { boxShadow: "inset 0 0 0 1px var(--line)", opacity: 0.6 };
  }
}

const STATE_LABEL: Record<CellState, string> = {
  done: "완료",
  failed: "실패",
  partial: "일부 달성",
  due: "오늘 예정",
  missed: "미완료",
  rest: "쉬는 날",
  future: "예정",
};

function WeekStrip({
  item,
  index,
  start,
  color,
  today,
  onToggle,
}: CellProps & { start: string; onToggle: (d: string) => void }) {
  const days = rangeKeys(start, 7);
  return (
    <div className="grid grid-cols-7 gap-1">
      {days.map((d) => {
        const state = cellState(item, index, d, today);
        const dow = dayOfWeek(d);
        return (
          <div key={d} className="flex flex-col items-center gap-0.5">
            <span className={cx("text-[10px] leading-none font-medium", d === today ? "font-bold text-fg" : dowColor(dow))}>
              {WEEKDAYS_KO[dow]}
            </span>
            <button
              type="button"
              disabled={d > today}
              onClick={() => onToggle(d)}
              aria-label={`${fromKey(d).getMonth() + 1}월 ${fromKey(d).getDate()}일 ${STATE_LABEL[state]}`}
              className="grid h-6 w-6 place-items-center rounded-full text-[10.5px] font-semibold transition active:scale-90 disabled:cursor-default"
              style={cellStyle(state, color)}
            >
              {fromKey(d).getDate()}
            </button>
          </div>
        );
      })}
    </div>
  );
}

function MonthGrid({
  item,
  index,
  start,
  end,
  weekStart,
  color,
  today,
  onToggle,
}: CellProps & { start: string; end: string; weekStart: 0 | 1; onToggle: (d: string) => void }) {
  const order = weekdayOrder(weekStart);
  const lead = (dayOfWeek(start) - weekStart + 7) % 7;
  const days: (string | null)[] = [...Array(lead).fill(null)];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  return (
    <div className="mx-auto max-w-sm">
      <div className="mb-0.5 grid grid-cols-7 gap-1">
        {order.map((dow) => (
          <span key={dow} className={cx("text-center text-[10px] leading-tight font-medium", dowColor(dow))}>
            {WEEKDAYS_KO[dow]}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-x-1 gap-y-0.5">
        {days.map((d, i) => {
          if (!d) return <span key={`b${i}`} />;
          const state = cellState(item, index, d, today);
          return (
            <button
              key={d}
              type="button"
              disabled={d > today}
              onClick={() => onToggle(d)}
              aria-label={`${fromKey(d).getDate()}일 ${STATE_LABEL[state]}`}
              className={cx(
                "grid h-6 place-items-center rounded-md text-[10.5px] font-medium transition active:scale-90 disabled:cursor-default",
                d === today && state !== "done" && "font-bold",
                state === "rest" && "text-muted",
              )}
              style={cellStyle(state, color)}
            >
              {fromKey(d).getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const CELL = 11;
const GAP = 2;

function YearHeatmap({
  item,
  index,
  start,
  end,
  weekStart,
  color,
  today,
}: CellProps & { start: string; end: string; weekStart: 0 | 1 }) {
  const scroller = useRef<HTMLDivElement>(null);
  const gridStart = startOfWeek(start, weekStart);
  const weeks: string[][] = [];
  for (let w = gridStart; w <= end; w = addDays(w, 7)) weeks.push(rangeKeys(w, 7));
  const order = weekdayOrder(weekStart);

  // Month label above the first week that contains the 1st of that month.
  const monthLabels = weeks.map((wk) => {
    const first = wk.find((d) => d >= start && d <= end && d.endsWith("-01"));
    return first ? `${fromKey(first).getMonth() + 1}월` : "";
  });

  useEffect(() => {
    // Show the current week when looking at this year.
    const el = scroller.current;
    if (!el || today < start || today > end) return;
    const col = Math.floor((fromKey(today).getTime() - fromKey(gridStart).getTime()) / (7 * 86400000));
    el.scrollLeft = Math.max(0, (col + 2) * (CELL + GAP) - el.clientWidth);
  }, [today, start, end, gridStart]);

  return (
    <div className="flex gap-1.5">
      <div className="shrink-0 pt-[16px]" style={{ display: "grid", gridTemplateRows: `repeat(7, ${CELL}px)`, rowGap: GAP }}>
        {order.map((dow, r) => (
          <span key={dow} className={cx("text-[9px] leading-[11px]", dowColor(dow))}>
            {r % 2 === 0 ? WEEKDAYS_KO[dow] : ""}
          </span>
        ))}
      </div>
      <div ref={scroller} className="no-scrollbar min-w-0 overflow-x-auto">
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${weeks.length}, ${CELL}px)`, columnGap: GAP }}>
          {monthLabels.map((m, i) => (
            <span key={i} className="h-[14px] overflow-visible text-[9px] whitespace-nowrap text-muted">
              {m}
            </span>
          ))}
        </div>
        <div
          className="mt-[2px]"
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${weeks.length}, ${CELL}px)`,
            gridTemplateRows: `repeat(7, ${CELL}px)`,
            gridAutoFlow: "column",
            gap: GAP,
          }}
        >
          {weeks.flat().map((d) => {
            if (d < start || d > end) return <span key={d} />;
            const state = cellState(item, index, d, today);
            const dt = fromKey(d);
            return (
              <span
                key={d}
                title={`${dt.getMonth() + 1}월 ${dt.getDate()}일 · ${STATE_LABEL[state]}`}
                className="rounded-[3px]"
                style={
                  state === "done"
                    ? { background: color }
                    : state === "failed"
                      ? { background: "#ef4444b3" }
                      : state === "partial"
                        ? { background: `color-mix(in srgb, ${color} 45%, var(--surface-2))` }
                      : state === "missed"
                      ? { background: `color-mix(in srgb, ${color} 14%, var(--surface-2))` }
                      : state === "due"
                        ? { boxShadow: `inset 0 0 0 1.5px ${color}` }
                        : { background: "var(--surface-2)", opacity: state === "future" ? 0.5 : 1 }
                }
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
