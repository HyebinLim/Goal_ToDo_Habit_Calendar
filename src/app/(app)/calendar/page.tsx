"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Occurrence } from "@/lib/types";
import {
  WEEKDAYS_KO,
  addDays,
  diffDays,
  addMonths,
  dayOfWeek,
  fromKey,
  minutesToTime,
  nowMinutes,
  rangeKeys,
  startOfWeek,
  timeToMinutes,
  todayKey,
  formatKoreanDate,
  formatTimeRange,
} from "@/lib/date";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import {
  useSettings,
  type CalendarFilter,
  type CalendarView,
} from "@/components/providers/SettingsProvider";
import { CheckCircle, KIND_COLOR, Segmented, btn, cx } from "@/components/ui";
import { IconChevronLeft, IconChevronRight } from "@/components/icons";

const HOUR = 35; // px per hour
const SNAP = 15; // minutes
const DEFAULT_DURATION = 30;

type Getter = (date: string) => Occurrence[];

/** Hold this long on an empty slot to create an item there, or on a block to move it. */
const LONG_PRESS_MS = 450;
/** While dragging a block this close (px) to the timeline's top / bottom edge, it scrolls. */
const EDGE_PX = 48;
/** A horizontal flick at least this long and this quick changes the period. */
const SWIPE_MIN_PX = 60;
const SWIPE_MAX_MS = 400;
/** Pointer movement (px) still treated as "not moved". */
const MOVE_TOLERANCE = 10;

function useColor() {
  const { goalsById } = useData();
  return (o: Occurrence) =>
    o.item.goal_ids.map((g) => goalsById.get(g)?.color).find(Boolean) || KIND_COLOR[o.item.kind];
}

/* ------------------------------------------------------------------ */

/**
 * Week-of-month label for the week containing `date`. A week that spans two
 * months belongs to the month holding its middle day (as in ISO week rules),
 * so "1주차" is the first week with most of its days in that month.
 */
function weekOfMonth(date: string, weekStart: 0 | 1): { month: string; week: number } {
  const start = startOfWeek(date, weekStart);
  const mid = addDays(start, 3);
  const month = mid.slice(0, 7);
  let first = startOfWeek(`${month}-01`, weekStart);
  if (addDays(first, 3).slice(0, 7) !== month) first = addDays(first, 7);
  return { month, week: Math.round(diffDays(start, first) / 7) + 1 };
}

export default function CalendarPage() {
  const { settings, update } = useSettings();
  const { occurrencesOn } = useData();
  const today = todayKey();
  const [cursor, setCursor] = useState(today);
  const view = settings.calendarView;
  const filter = settings.calendarFilter;

  const getOcc: Getter = useMemo(
    () => (date: string) =>
      // Only items with a time span appear in the calendar.
      occurrencesOn(date).filter((o) => o.item.start_time && (filter === "all" || o.item.kind === filter)),
    [occurrencesOn, filter],
  );

  const move = (dir: -1 | 1) => {
    if (view === "day") setCursor((c) => addDays(c, dir));
    else if (view === "week") setCursor((c) => addDays(c, 7 * dir));
    else setCursor((c) => addMonths(c, dir));
  };

  // Swipe left / right: next / previous day, week or month. A quick flick only:
  // a press held longer is a long-press (create or move a block), not a swipe.
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const p = e.touches[0];
    swipe.current = e.touches.length === 1 ? { x: p.clientX, y: p.clientY, t: e.timeStamp } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s0 = swipe.current;
    swipe.current = null;
    const p = e.changedTouches[0];
    if (!s0 || !p || e.timeStamp - s0.t > SWIPE_MAX_MS) return;
    const dx = p.clientX - s0.x;
    const dy = p.clientY - s0.y;
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    move(dx < 0 ? 1 : -1);
  };

  const title = useMemo(() => {
    const d = fromKey(cursor);
    // The year is shown only when it isn't this year, to keep the title short on phones.
    const thisYear = fromKey(today).getFullYear();
    const y = (dt: Date) => (dt.getFullYear() === thisYear ? "" : `${dt.getFullYear()}년 `);
    if (view === "month") return `${y(d)}${d.getMonth() + 1}월`;
    const wk = weekOfMonth(cursor, settings.weekStart);
    const wkLabel = `${y(fromKey(`${wk.month}-01`))}${Number(wk.month.slice(5))}월 ${wk.week}주차`;
    if (view === "day") return `${wkLabel} · ${formatKoreanDate(cursor)}`;
    const s = startOfWeek(cursor, settings.weekStart);
    const e = addDays(s, 6);
    const sd = fromKey(s);
    const ed = fromKey(e);
    return sd.getMonth() === ed.getMonth()
      ? `${wkLabel} · ${sd.getDate()}–${ed.getDate()}일`
      : `${wkLabel} · ${sd.getMonth() + 1}/${sd.getDate()}–${ed.getMonth() + 1}/${ed.getDate()}`;
  }, [cursor, view, settings.weekStart, today]);

  return (
    <div className="-mx-4 md:mx-0">
      <div className="mb-3 space-y-3 px-4 md:px-0">
        <div className="flex items-center gap-2">
          <h1 className="mr-auto min-w-0 truncate text-lg font-bold tracking-tight md:text-2xl">{title}</h1>
          <div className="flex shrink-0 items-center gap-0.5">
            <button type="button" aria-label="이전" className={cx(btn.ghost, "px-2")} onClick={() => move(-1)}>
              <IconChevronLeft width={20} height={20} />
            </button>
            <button type="button" className={btn.outline} onClick={() => setCursor(today)}>
              오늘
            </button>
            <button type="button" aria-label="다음" className={cx(btn.ghost, "px-2")} onClick={() => move(1)}>
              <IconChevronRight width={20} height={20} />
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <Segmented<CalendarView>
            size="sm"
            value={view}
            onChange={(v) => update({ calendarView: v })}
            options={[
              { value: "day", label: "일" },
              { value: "week", label: "주" },
              { value: "month", label: "월" },
            ]}
          />
          <Segmented<CalendarFilter>
            size="sm"
            value={filter}
            onChange={(v) => update({ calendarFilter: v })}
            options={[
              { value: "all", label: "All" },
              { value: "todo", label: "Todo" },
              { value: "habit", label: "Habit" },
            ]}
          />
        </div>
      </div>

      <div onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={() => (swipe.current = null)}>
      {view === "month" ? (
        <MonthView
          cursor={cursor}
          weekStart={settings.weekStart}
          getOcc={getOcc}
          onSelect={(d) => {
            setCursor(d);
            update({ calendarView: "day" });
          }}
        />
      ) : (
        <TimeGrid
          days={view === "day" ? [cursor] : rangeKeys(startOfWeek(cursor, settings.weekStart), 7)}
          getOcc={getOcc}
          filter={filter}
          onOpenDay={(d) => {
            setCursor(d);
            update({ calendarView: "day" });
          }}
        />
      )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Day / Week timeline                                                 */
/* ------------------------------------------------------------------ */

interface Placed {
  occ: Occurrence;
  start: number;
  end: number;
  col: number;
  cols: number;
}

function layoutDay(list: Occurrence[]): Placed[] {
  const evs = list
    .map((occ) => {
      const start = timeToMinutes(occ.item.start_time)!;
      const endRaw = timeToMinutes(occ.item.end_time);
      const end = endRaw !== null && endRaw > start ? endRaw : start + DEFAULT_DURATION;
      return { occ, start, end, col: 0, cols: 1 };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const out: Placed[] = [];
  let cluster: Placed[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const colsEnd: number[] = [];
    for (const e of cluster) {
      let c = colsEnd.findIndex((end) => end <= e.start);
      if (c === -1) {
        c = colsEnd.length;
        colsEnd.push(e.end);
      } else colsEnd[c] = e.end;
      e.col = c;
    }
    for (const e of cluster) e.cols = colsEnd.length;
    out.push(...cluster);
    cluster = [];
  };
  for (const e of evs) {
    if (cluster.length && e.start >= clusterEnd) flush();
    cluster.push(e);
    clusterEnd = Math.max(clusterEnd, e.end);
  }
  flush();
  return out;
}

const snap = (m: number) => Math.round(m / SNAP) * SNAP;
const clampMin = (m: number) => Math.max(0, Math.min(24 * 60, m));

function TimeGrid({
  days,
  getOcc,
  filter,
  onOpenDay,
}: {
  days: string[];
  getOcc: Getter;
  filter: CalendarFilter;
  onOpenDay: (d: string) => void;
}) {
  const { setDone, saveItem, postpone } = useData();
  const { openItem } = useEditor();
  const colorOf = useColor();
  const today = todayKey();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(nowMinutes());
  const [selection, setSelection] = useState<{ day: string; a: number; b: number } | null>(null);
  const [drag, setDrag] = useState<{ key: string; day: string; start: number; end: number } | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(nowMinutes()), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = Math.max(0, (Math.min(nowMinutes() / 60, 17) - 1.5) * HOUR);
  }, []);

  const perDay = days.map((d) => {
    const all = getOcc(d);
    return {
      day: d,
      timed: layoutDay(all.filter((o) => o.item.start_time)),
    };
  });

  const yToMin = (el: HTMLElement, clientY: number) => {
    const rect = el.getBoundingClientRect();
    return clampMin(((clientY - rect.top) / HOUR) * 60);
  };

  const defaultKind = filter === "habit" ? "habit" : "todo";

  /* Empty-slot creation: press and hold (≈0.45s) to start; on PC keep holding and drag to pick a range. */
  const press = useRef<{ day: string; m: number; x: number; y: number; timer: number; active: boolean } | null>(null);
  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
    setSelection(null);
  };
  function onColumnPointerDown(e: React.PointerEvent<HTMLDivElement>, day: string) {
    if (e.target !== e.currentTarget || e.button !== 0) return;
    cancelPress();
    const m = Math.floor(yToMin(e.currentTarget, e.clientY) / 30) * 30;
    if (e.pointerType === "mouse") e.currentTarget.setPointerCapture(e.pointerId);
    const timer = window.setTimeout(() => {
      if (!press.current) return;
      press.current.active = true;
      setSelection({ day, a: m, b: Math.min(m + 60, 24 * 60 - 1) });
      navigator.vibrate?.(15);
    }, LONG_PRESS_MS);
    press.current = { day, m, x: e.clientX, y: e.clientY, timer, active: false };
  }
  function onColumnPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const p = press.current;
    if (!p) return;
    if (!p.active) {
      // Moving before the hold completes (scrolling, a stray swipe) creates nothing.
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_TOLERANCE) cancelPress();
      return;
    }
    if (e.pointerType !== "mouse") return;
    const m = yToMin(e.currentTarget, e.clientY);
    setSelection((s) => (s ? { ...s, b: Math.max(s.a + SNAP, Math.ceil(m / SNAP) * SNAP) } : s));
  }
  function onColumnPointerUp() {
    const p = press.current;
    const sel = selection;
    if (p) window.clearTimeout(p.timer);
    press.current = null;
    setSelection(null);
    if (!p?.active || !sel) return; // a short tap does nothing
    openItem({
      defaults: {
        kind: defaultKind,
        date: sel.day,
        start_time: minutesToTime(sel.a),
        end_time: minutesToTime(Math.min(sel.b, 24 * 60 - 1)),
      },
    });
  }

  /* Existing blocks: tap opens the editor; press and hold (≈0.45s), then drag to move (also to another day). */
  function startBlockDrag(e: React.PointerEvent, p: Placed, fromDay: string) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const key = `${p.occ.item.id}|${p.occ.origin}`;
    const dur = p.end - p.start;
    let held = false;
    let moved = false;
    let ended = false;
    let cur = { day: fromDay, start: p.start, end: p.end };
    el.setPointerCapture(e.pointerId);
    // Where in the block it was grabbed, so the block doesn't jump to the finger.
    const column = el.closest<HTMLElement>("[data-day]");
    const grab = column ? ((y0 - column.getBoundingClientRect().top) / HOUR) * 60 - p.start : 0;
    let last = { x: x0, y: y0 };

    const timer = window.setTimeout(() => {
      held = true;
      navigator.vibrate?.(15);
      setDrag({ key, ...cur });
    }, LONG_PRESS_MS);
    // While a held block is being dragged, the page must not scroll.
    const noScroll = (ev: TouchEvent) => {
      if (held) ev.preventDefault();
    };
    window.addEventListener("touchmove", noScroll, { passive: false });

    // Block position from the finger's place in the (possibly scrolled) timeline.
    const place = () => {
      const col = document
        .elementsFromPoint(last.x, last.y)
        .find((n): n is HTMLElement => n instanceof HTMLElement && Boolean(n.dataset.day));
      const ref = col ?? column;
      if (!ref) return;
      const m = ((last.y - ref.getBoundingClientRect().top) / HOUR) * 60 - grab;
      const s = Math.max(0, Math.min(24 * 60 - dur, snap(m)));
      cur = { day: col?.dataset.day ?? cur.day, start: s, end: s + dur };
      setDrag({ key, ...cur });
    };
    // Near the top / bottom edge of the timeline, scroll it so hidden hours can be reached.
    let raf = 0;
    const autoScroll = () => {
      raf = 0;
      const box = scrollRef.current;
      if (ended || !moved || !box) return;
      const r = box.getBoundingClientRect();
      const top = last.y - r.top;
      const bottom = r.bottom - last.y;
      const v = top < EDGE_PX ? -Math.ceil((EDGE_PX - top) / 4) : bottom < EDGE_PX ? Math.ceil((EDGE_PX - bottom) / 4) : 0;
      if (!v) return;
      const before = box.scrollTop;
      box.scrollTop += v;
      if (box.scrollTop !== before) place();
      raf = requestAnimationFrame(autoScroll);
    };
    const onMove = (ev: PointerEvent) => {
      if (ended) return;
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      if (!held) {
        // Moving before the hold completes is a scroll or swipe: no tap, no drag.
        if (Math.hypot(dx, dy) > MOVE_TOLERANCE) finish(false);
        return;
      }
      if (!moved && Math.hypot(dx, dy) <= MOVE_TOLERANCE) return;
      moved = true;
      last = { x: ev.clientX, y: ev.clientY };
      place();
      if (!raf) raf = requestAnimationFrame(autoScroll);
    };
    const finish = (commit: boolean) => {
      if (ended) return;
      ended = true;
      window.clearTimeout(timer);
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("touchmove", noScroll);
      setDrag(null);
      if (!commit) return;
      if (!held) {
        openItem({ item: p.occ.item, occurrence: { date: p.occ.date, origin: p.occ.origin } });
        return;
      }
      if (!moved) return;
      void moveBlock(p, cur);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  }

  async function moveBlock(p: Placed, to: { day: string; start: number; end: number }) {
    const item = p.occ.item;
    const times = { start_time: minutesToTime(to.start), end_time: minutesToTime(Math.min(to.end, 24 * 60 - 1)) };
    const timeChanged = to.start !== p.start;
    if (item.recurrence === "none") {
      if (timeChanged || to.day !== p.occ.date) await saveItem({ ...item, ...times, date: to.day });
      return;
    }
    // Repeating: the time applies to the series, the day change only to this occurrence.
    if (timeChanged) await saveItem({ ...item, ...times });
    if (to.day !== p.occ.date) await postpone(p.occ, to.day);
  }

  const single = days.length === 1;

  return (
    <div className="overflow-hidden border-y border-line bg-surface md:rounded-2xl md:border md:ring-0">
      {/* Day headers */}
      <div className="flex border-b border-line">
        <div className="w-11 shrink-0" />
        {days.map((d) => {
          const dow = dayOfWeek(d);
          const isToday = d === today;
          return (
            <button
              key={d}
              type="button"
              onClick={() => !single && onOpenDay(d)}
              className={cx("flex flex-1 flex-col items-center py-2", !single && "hover:bg-surface-2")}
            >
              <span className={cx("text-[11px]", dow === 0 ? "text-red-500" : dow === 6 ? "text-blue-500" : "text-muted")}>
                {WEEKDAYS_KO[dow]}
              </span>
              <span
                className={cx(
                  "mt-0.5 grid h-7 min-w-7 place-items-center rounded-full px-1 text-sm font-semibold",
                  isToday && "bg-accent text-white",
                )}
              >
                {fromKey(d).getDate()}
              </span>
            </button>
          );
        })}
      </div>

      {/* Timeline */}
      <div ref={scrollRef} className="relative max-h-[calc(100dvh-200px)] min-h-[360px] overflow-y-auto md:max-h-[calc(100dvh-260px)]">
        <div className="relative flex" style={{ height: HOUR * 24 }}>
          {/* Hour gutter */}
          <div className="relative w-11 shrink-0">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="absolute right-1.5 -translate-y-1/2 text-[10px] text-muted" style={{ top: h * HOUR }}>
                {h === 0 ? "" : `${h < 12 ? "오전" : "오후"} ${h % 12 === 0 ? 12 : h % 12}`}
              </div>
            ))}
          </div>

          {perDay.map(({ day, timed }) => (
            <div
              key={day}
              data-col
              data-day={day}
              className="relative flex-1 cursor-cell touch-pan-y border-l border-line select-none"
              style={{
                backgroundImage: `repeating-linear-gradient(to bottom, var(--line) 0, var(--line) 1px, transparent 1px, transparent ${HOUR}px)`,
              }}
              onPointerDown={(e) => onColumnPointerDown(e, day)}
              onPointerMove={onColumnPointerMove}
              onPointerUp={onColumnPointerUp}
              onPointerCancel={cancelPress}
              onContextMenu={(e) => e.preventDefault()}
            >
              {/* Selection preview */}
              {selection?.day === day && (
                <div
                  className="pointer-events-none absolute inset-x-1 z-10 rounded-lg border-2 border-dashed border-accent bg-accent/10 px-1.5 py-0.5 text-[10px] font-semibold text-accent"
                  style={{ top: (selection.a / 60) * HOUR, height: ((selection.b - selection.a) / 60) * HOUR }}
                >
                  {minutesToTime(selection.a)} ~ {minutesToTime(selection.b)}
                </div>
              )}

              {/* Events */}
              {[
                ...timed,
                // A block dragged here from another day.
                ...perDay
                  .filter((c) => c.day !== day)
                  .flatMap((c) => c.timed)
                  .filter((p) => drag?.day === day && drag.key === `${p.occ.item.id}|${p.occ.origin}`)
                  .map((p) => ({ ...p, col: 0, cols: 1 })),
              ].map((p) => {
                const key = `${p.occ.item.id}|${p.occ.origin}`;
                const active = drag?.key === key ? drag : null;
                if (active && active.day !== day) return null; // shown in the column it's dragged to
                const start = active ? active.start : p.start;
                const end = active ? active.end : p.end;
                const color = colorOf(p.occ);
                const height = Math.max(((end - start) / 60) * HOUR, 20);
                const compact = height < 30;
                // Solid until handled; done / failed blocks fade to a pale, desaturated tint.
                const faded = p.occ.done || p.occ.failed;
                return (
                  <div
                    key={key}
                    className={cx(
                      // Flat, Google Calendar-like: solid fill, small radius, no shadow or edge.
                      "absolute z-20 overflow-hidden rounded-[4px] px-1.5 py-0.5 text-left",
                      active && "z-30 opacity-80 ring-2 ring-fg/60",
                      faded ? "text-muted saturate-[.35]" : "text-white",
                    )}
                    style={{
                      top: (start / 60) * HOUR + 0.5,
                      height: height - 1,
                      left: `calc(${(p.col / p.cols) * 100}% + 2px)`,
                      width: `calc(${100 / p.cols}% - 4px)`,
                      background: faded ? `color-mix(in srgb, ${color} 14%, var(--surface))` : color,
                      cursor: "pointer",
                      WebkitTouchCallout: "none",
                    }}
                    onPointerDown={(e) => startBlockDrag(e, p, p.occ.date)}
                    onClick={(e) => e.stopPropagation()}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    <div className={cx("flex gap-1", compact ? "items-center" : "items-start")}>
                      <span className={cx("mt-px", !single && "hidden md:inline")} onPointerDown={(e) => e.stopPropagation()}>
                        <CheckCircle
                          checked={p.occ.done}
                          color={faded ? color : "#fff"}
                          size={compact ? 11 : 13}
                          onChange={(v) => void setDone(p.occ.item.id, p.occ.date, v)}
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div
                          className={cx(
                            "truncate text-[11.5px] leading-tight font-semibold",
                            faded && "line-through",
                          )}
                        >
                          {p.occ.item.title}
                        </div>
                        {!compact && (
                          <div className={cx("truncate text-[10px] leading-tight", faded ? "text-muted" : "text-white/85")}>
                            {formatTimeRange(minutesToTime(start), minutesToTime(Math.min(end, 1439)))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Now line */}
              {day === today && (
                <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top: (now / 60) * HOUR }}>
                  <div className="relative h-0.5 bg-red-500">
                    <span className="absolute -top-[4px] -left-[5px] h-2.5 w-2.5 rounded-full bg-red-500" />
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <p className="border-t border-line px-3 py-2 text-[11px] text-muted">
        빈 시간을 길게 누르면 일정을 만들 수 있어요 (PC는 누른 채로 끌어 범위 선택). 일정을 길게 누른 채로
        끌면 시간이나 날짜를 옮길 수 있어요.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Month overview                                                      */
/* ------------------------------------------------------------------ */

function MonthView({
  cursor,
  weekStart,
  getOcc,
  onSelect,
}: {
  cursor: string;
  weekStart: 0 | 1;
  getOcc: Getter;
  onSelect: (d: string) => void;
}) {
  const colorOf = useColor();
  const today = todayKey();
  const c = fromKey(cursor);
  const first = `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, "0")}-01`;
  const gridStart = startOfWeek(first, weekStart);
  const cells = rangeKeys(gridStart, 42);
  const weekdayOrder = Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7);
  return (
    <div>
      <div className="overflow-hidden border-y border-line bg-surface md:rounded-2xl md:border">
        <div className="grid grid-cols-7 border-b border-line">
          {weekdayOrder.map((d) => (
            <div
              key={d}
              className={cx("py-2 text-center text-[11px] font-medium", d === 0 ? "text-red-500" : d === 6 ? "text-blue-500" : "text-muted")}
            >
              {WEEKDAYS_KO[d]}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((d, i) => {
            const inMonth = fromKey(d).getMonth() === c.getMonth();
            const list = getOcc(d).sort(
              (a, b) => (timeToMinutes(a.item.start_time) ?? 9999) - (timeToMinutes(b.item.start_time) ?? 9999),
            );
            const dow = dayOfWeek(d);
            return (
              <button
                key={d}
                type="button"
                onClick={() => onSelect(d)}
                className={cx(
                  "flex min-h-[76px] flex-col items-stretch gap-0.5 border-line p-1 text-left transition md:min-h-[108px]",
                  i % 7 !== 0 && "border-l",
                  i >= 7 && "border-t",
                  !inMonth && "bg-surface-2/40",
                )}
              >
                <span
                  className={cx(
                    "mb-0.5 grid h-6 w-6 place-items-center self-center rounded-full text-xs font-semibold md:self-start",
                    d === today ? "bg-accent text-white" : !inMonth ? "text-muted/50" : dow === 0 ? "text-red-500" : dow === 6 ? "text-blue-500" : "",
                  )}
                >
                  {fromKey(d).getDate()}
                </span>
                {list.slice(0, 3).map((o) => {
                  const color = colorOf(o);
                  return (
                    <span
                      key={`${o.item.id}|${o.origin}`}
                      className={cx(
                        "truncate rounded px-1 py-px text-[10px] leading-tight font-medium md:text-[11px]",
                        (o.done || o.failed) && "line-through saturate-[.35]",
                      )}
                      style={
                        o.done || o.failed
                          ? { background: `color-mix(in srgb, ${color} 14%, var(--surface))`, color: "var(--muted)" }
                          : { background: color, color: "#fff" }
                      }
                    >
                      {o.item.title}
                    </span>
                  );
                })}
                {list.length > 3 && <span className="px-1 text-[10px] text-muted">+{list.length - 3}개</span>}
              </button>
            );
          })}
        </div>
      </div>

    </div>
  );
}
