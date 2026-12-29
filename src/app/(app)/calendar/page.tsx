"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Item, Occurrence } from "@/lib/types";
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
  weekOfMonth,
  timeToMinutes,
  todayKey,
  formatKoreanDate,
  formatTimeRange,
} from "@/lib/date";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { openReminderSheet } from "@/components/ReminderActions";
import { holidayName } from "@/lib/holidays";
import { SettingsGear } from "@/components/SettingsGear";
import {
  useSettings,
  type CalendarColor,
  type CalendarFilter,
  type CalendarView,
} from "@/components/providers/SettingsProvider";
import { NO_PRIORITY_SHADE } from "@/lib/priority";
import { CheckCircle, Segmented, SortToggle, btn, cx } from "@/components/ui";
import { NONE, filterSelection, matchesGoal } from "@/components/GoalFilter";

const BASE_HOUR = 35; // px per hour at 1x
const ZOOM_MIN = 0.6;
const ZOOM_MAX = 3;
const SNAP = 15; // minutes
const DEFAULT_DURATION = 30;

type Getter = (date: string) => Occurrence[];

/** Hold this long on an empty slot to create an item there, or on a block to move it. */
const LONG_PRESS_MS = 450;
/** Holding a block before it can be moved: a little shorter, so moving is easy to start. */
const BLOCK_HOLD_MS = 320;
/** Finger jitter allowed while holding a block (touch is less steady than a mouse). */
const BLOCK_HOLD_TOLERANCE = 16;
/** Holding the bottom bar before the end time follows the finger (touch only). */
const RESIZE_HOLD_MS = 280;
/** Blocks shorter than this (px) have no bottom bar for a finger: a touch anywhere moves them. */
const SHORT_BLOCK_PX = 44;
/** While dragging a block this close (px) to the timeline's top / bottom edge, it scrolls. */
const EDGE_PX = 48;
/** A horizontal flick at least this long and this quick changes the period. */
const SWIPE_MIN_PX = 60;
const SWIPE_MAX_MS = 400;
/** Pointer movement (px) still treated as "not moved". */
const MOVE_TOLERANCE = 10;

const SECTION_COLORS = ["#6366f1", "#f59e0b", "#10b981", "#ec4899", "#06b6d4", "#8b5cf6"];

/**
 * The 할 일 / 습관 tabs (설정 → 탭 구성) as calendar sections, and which one an item belongs to:
 * the tab of its kind whose goal filter takes it, the narrowest one when several do.
 */
function useSections() {
  const { data } = useData();
  const { settings } = useSettings();
  return useMemo(() => {
    const ids = [...data.goals.filter((g) => !g.archived).map((g) => g.id), NONE];
    const list = settings.tabs
      .filter((t) => t.kind === "todos" || t.kind === "habits")
      .map((t, i) => ({ tab: t, color: SECTION_COLORS[i % SECTION_COLORS.length], size: filterSelection(t.goal, ids).length }));
    const of = (item: Item) => {
      let best: (typeof list)[number] | undefined;
      for (const s of list) {
        if ((s.tab.kind === "todos") !== (item.kind === "todo")) continue;
        if (!matchesGoal(item.goal_ids, s.tab.goal)) continue;
        if (!best || s.size < best.size) best = s;
      }
      return best;
    };
    return { list, of };
  }, [data.goals, settings.tabs]);
}

function useColor() {
  const { settings } = useSettings();
  const { goalsById, data } = useData();
  const sections = useSections();
  // 목표별: the item's first goal's color (a 세부 할 일 follows its parent's goals).
  const goalOf = (item: Item) => {
    const ids = item.goal_ids.length ? item.goal_ids : (data.items.find((i) => i.id === item.parent_id)?.goal_ids ?? []);
    return ids.map((g) => goalsById.get(g)).find(Boolean);
  };
  return (o: Occurrence) =>
    settings.calendarColor === "goal"
      ? (goalOf(o.item)?.color ?? NO_PRIORITY_SHADE)
      : (sections.of(o.item)?.color ?? NO_PRIORITY_SHADE);
}

/* ------------------------------------------------------------------ */

export default function CalendarPage() {
  const { settings, update } = useSettings();
  const { occurrencesOn, data } = useData();
  const today = todayKey();
  // ?date=YYYY-MM-DD (from the calendar widgets): open on that day.
  const [cursor, setCursor] = useState(() => {
    const d = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("date");
    return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : today;
  });
  const view = settings.calendarView;
  const filter: CalendarFilter = "all";
  const sections = useSections();
  // 탭별: tapping a section shows only its items.
  const [section, setSection] = useState<string | null>(null);
  const only = settings.calendarColor === "tab" && sections.list.some((s) => s.tab.id === section) ? section : null;
  // 목표별: tapping a goal shows only its items (a 세부 할 일 follows its parent).
  const goalChips = data.goals.filter((g) => !g.archived);
  const [goalPick, setGoalPick] = useState<string | null>(null);
  const onlyGoal = settings.calendarColor === "goal" && goalChips.some((g) => g.id === goalPick) ? goalPick : null;
  const goalIdsOf = (item: Item) =>
    item.goal_ids.length ? item.goal_ids : (data.items.find((i) => i.id === item.parent_id)?.goal_ids ?? []);

  const getOcc: Getter = useMemo(
    () => (date: string) =>
      // Only items with a time span appear in the calendar (and todos over several days).
      occurrencesOn(date).filter(
        (o) =>
          (o.item.start_time || o.span) &&
          (filter === "all" || o.item.kind === filter) &&
          (!only || sections.of(o.item)?.tab.id === only) &&
          (!onlyGoal || goalIdsOf(o.item).includes(onlyGoal)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [occurrencesOn, filter, only, sections, onlyGoal, data.items],
  );

  // Is today inside the day / week / month on screen? (Otherwise a "오늘" button brings it back.)
  const showsToday =
    view === "day"
      ? cursor === today
      : view === "week"
        ? startOfWeek(cursor, settings.weekStart) === startOfWeek(today, settings.weekStart)
        : cursor.slice(0, 7) === today.slice(0, 7);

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
  // PC: a quick mouse flick works the same way.
  const onMouseFlickDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    swipe.current = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  };
  const onMouseFlickUp = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const s0 = swipe.current;
    swipe.current = null;
    if (!s0 || e.timeStamp - s0.t > SWIPE_MAX_MS) return;
    const dx = e.clientX - s0.x;
    const dy = e.clientY - s0.y;
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    move(dx < 0 ? 1 : -1);
  };
  // PC: a two-finger sideways swipe on a trackpad (or shift + wheel).
  const wheel = useRef({ sum: 0, until: 0 });
  const onWheel = (e: React.WheelEvent) => {
    const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
    if (Math.abs(dx) <= Math.abs(e.shiftKey ? 0 : e.deltaY)) return;
    const w = wheel.current;
    if (e.timeStamp < w.until) return;
    w.sum += dx;
    if (Math.abs(w.sum) < 80) return;
    move(w.sum > 0 ? 1 : -1);
    w.sum = 0;
    w.until = e.timeStamp + 600;
  };
  // PC: ← / → keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.altKey || e.ctrlKey || e.metaKey || t?.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
      if (e.key === "ArrowLeft") move(-1);
      else if (e.key === "ArrowRight") move(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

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
          {!showsToday && (
            <button type="button" className={cx(btn.outline, "shrink-0 px-2.5 py-1 text-xs")} onClick={() => setCursor(today)}>
              오늘
            </button>
          )}
          <SettingsGear />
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
          <SortToggle<CalendarColor>
            value={settings.calendarColor}
            onChange={(v) => update({ calendarColor: v })}
            options={[
              { value: "tab", label: "탭별" },
              { value: "goal", label: "목표별" },
            ]}
          />
        </div>
        {settings.calendarColor === "tab" && sections.list.length > 0 && (
          <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
            {sections.list.map((s) => (
              <button
                key={s.tab.id}
                type="button"
                aria-pressed={only === s.tab.id}
                onClick={() => setSection(only === s.tab.id ? null : s.tab.id)}
                className={cx(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 transition",
                  only === s.tab.id ? "bg-fg text-bg ring-fg" : "bg-surface text-muted ring-line hover:text-fg",
                  only && only !== s.tab.id && "opacity-50",
                )}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                {s.tab.label}
              </button>
            ))}
          </div>
        )}
        {settings.calendarColor === "goal" && goalChips.length > 0 && (
          <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
            {goalChips.map((g) => (
              <button
                key={g.id}
                type="button"
                aria-pressed={onlyGoal === g.id}
                onClick={() => setGoalPick(onlyGoal === g.id ? null : g.id)}
                className={cx(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap ring-1 transition",
                  onlyGoal === g.id ? "bg-fg text-bg ring-fg" : "bg-surface text-muted ring-line hover:text-fg",
                  onlyGoal && onlyGoal !== g.id && "opacity-50",
                )}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: g.color }} />
                {g.title}
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        className="overscroll-x-contain"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchCancel={() => (swipe.current = null)}
        onPointerDownCapture={onMouseFlickDown}
        onPointerUpCapture={onMouseFlickUp}
        onWheel={onWheel}
      >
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
  /** Horizontal place in the day column, as fractions of its width. */
  left: number;
  width: number;
  /** Stacking order: a later block lies on top of the ones it overlaps. */
  z: number;
}

/** Blocks starting this close together sit side by side; a later one overlaps, indented. */
const SIDE_BY_SIDE_MIN = 30;
const INDENT = 0.14;

/**
 * Google Calendar-like layout. `shift` moves real minutes onto the column's timeline (see
 * DAY_START). Blocks that start within 30 minutes of each other share the width side by side;
 * a block starting later is drawn over the earlier ones, indented one step per level, so their
 * titles stay readable.
 */
function layoutDay(list: { occ: Occurrence; shift: number }[]): Placed[] {
  const evs = list
    .map(({ occ, shift }) => {
      const real = timeToMinutes(occ.item.start_time)!;
      const endRaw = timeToMinutes(occ.item.end_time);
      const start = real + shift;
      const end = Math.min(24 * 60, (endRaw !== null && endRaw > real ? endRaw : real + DEFAULT_DURATION) + shift);
      return { occ, start, end, left: 0, width: 1, z: 0 };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const out: (Placed & { level: number })[] = [];
  let i = 0;
  while (i < evs.length) {
    // A group: this block and the ones starting within 30 minutes of it.
    const head = evs[i];
    const group = [head];
    while (i + group.length < evs.length && evs[i + group.length].start - head.start < SIDE_BY_SIDE_MIN) {
      group.push(evs[i + group.length]);
    }
    // One level deeper than the deepest block still running when the group starts.
    const under = out.filter((p) => p.end > head.start);
    const level = under.length ? Math.max(...under.map((p) => p.level)) + 1 : 0;
    const left = Math.min(level * INDENT, 0.6);
    const share = (1 - left) / group.length;
    group.forEach((e, k) => out.push({ ...e, left: left + k * share, width: share, z: out.length, level }));
    i += group.length;
  }
  return out;
}

/**
 * The timeline runs from 02:00 to 02:00 the next morning, so late-night items aren't
 * pinned to the bottom edge. Positions use "timeline minutes" (0 = 02:00, 1440 = next 02:00);
 * a column's last two hours hold the next date's 00:00–02:00 items.
 */
const DAY_START = 2 * 60;
/** Timeline minutes in `day`'s column → the real date and minutes since midnight. */
function toReal(day: string, tm: number): { date: string; min: number } {
  const m = tm + DAY_START;
  return m >= 24 * 60 ? { date: addDays(day, 1), min: m - 24 * 60 } : { date: day, min: m };
}
/** Label for timeline minutes. */
const tmTime = (tm: number) => minutesToTime((tm + DAY_START) % (24 * 60));
/** 02:00–05:00 is hidden unless 설정 → "새벽 시간 보기" is on. */
const NIGHT_HIDDEN = 3 * 60;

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
  const { setDone, postpone } = useData();
  const { settings, update } = useSettings();
  // Pinch (two fingers, or a trackpad pinch on PC) zooms the timeline; kept between visits.
  const [zoom, setZoom] = useState(() => settings.calendarZoom ?? 1);
  const HOUR = BASE_HOUR * zoom;
  const pinching = useRef(false);
  // Keeps the spot between the fingers in place while zooming.
  const anchor = useRef<{ min: number; y: number } | null>(null);
  // Timeline minutes at the top edge (02:00, or 05:00 with the small hours hidden).
  const top0 = settings.showNight ? 0 : NIGHT_HIDDEN;
  const px = (tm: number) => ((tm - top0) / 60) * HOUR;
  const { openItem } = useEditor();
  const colorOf = useColor();
  const today = todayKey();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(nowMinutes());
  const [selection, setSelection] = useState<{ day: string; a: number; b: number } | null>(null);
  const [drag, setDrag] = useState<{ key: string; day: string; start: number; end: number } | null>(null);
  // The block last pointed at or touched comes to the front, so a block partly under another
  // (overlapping times) can show its bottom bar and be resized or moved.
  const [front, setFront] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(nowMinutes()), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    const m = nowMinutes();
    const tm = m >= DAY_START ? m - DAY_START : m + 24 * 60 - DAY_START;
    if (el) el.scrollTop = Math.max(0, ((Math.min(tm, 15 * 60) - top0) / 60 - 1.5) * HOUR);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [top0]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    const a = anchor.current;
    if (el && a) el.scrollTop = (a.min / 60) * HOUR - a.y;
  }, [HOUR]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const clamp = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));
    let start: { dist: number; zoom: number } | null = null;
    let cur = zoom;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const setAnchor = (y: number) => {
      const top = el.getBoundingClientRect().top;
      anchor.current = { min: ((el.scrollTop + y - top) / (BASE_HOUR * cur)) * 60, y: y - top };
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      pinching.current = true;
      start = { dist: dist(e.touches), zoom: cur };
      setAnchor((e.touches[0].clientY + e.touches[1].clientY) / 2);
    };
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2) return;
      e.preventDefault();
      cur = clamp((start.zoom * dist(e.touches)) / start.dist);
      setZoom(cur);
    };
    const onEnd = (e: TouchEvent) => {
      if (!start || e.touches.length >= 2) return;
      start = null;
      anchor.current = null;
      update({ calendarZoom: cur });
      window.setTimeout(() => (pinching.current = false), 50);
    };
    // Trackpad pinch on PC arrives as ctrl + wheel.
    let saveTimer = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setAnchor(e.clientY);
      cur = clamp(cur * Math.exp(-e.deltaY / 200));
      setZoom(cur);
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        anchor.current = null;
        update({ calendarZoom: cur });
      }, 300);
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
      el.removeEventListener("wheel", onWheel);
      window.clearTimeout(saveTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startOf = (o: Occurrence) => timeToMinutes(o.item.start_time) ?? -1;
  const anyHoliday = days.some((d) => holidayName(d));
  const perDay = days.map((d) => ({
    day: d,
    timed: layoutDay([
      // This date from 02:00 on, then the next date's small hours at the bottom.
      ...getOcc(d)
        .filter((o) => startOf(o) >= DAY_START && !o.span)
        .map((occ) => ({ occ, shift: -DAY_START })),
      ...getOcc(addDays(d, 1))
        .filter((o) => startOf(o) >= 0 && startOf(o) < DAY_START && !o.span)
        .map((occ) => ({ occ, shift: 24 * 60 - DAY_START })),
    ]),
  }));
  // Todos over several days: bars across the day columns in a strip above the timeline.
  const spanBars = (() => {
    const seen = new Map<string, Occurrence>();
    for (const d of days) for (const o of getOcc(d)) if (o.span && !seen.has(o.item.id)) seen.set(o.item.id, o);
    const bars = [...seen.values()]
      .map((o) => {
        const s = Math.max(0, diffDays(o.span!.start, days[0]));
        const e = Math.min(days.length - 1, diffDays(o.span!.end, days[0]));
        return { o, s, e, row: 0, cutL: o.span!.start < days[0], cutR: o.span!.end > days[days.length - 1] };
      })
      .sort((a, b) => a.s - b.s || b.e - a.e);
    const rowEnds: number[] = [];
    for (const b of bars) {
      let r = rowEnds.findIndex((end) => end < b.s);
      if (r < 0) r = rowEnds.push(-1) - 1;
      rowEnds[r] = b.e;
      b.row = r;
    }
    return { bars, rows: rowEnds.length };
  })();

  // The now line: today's column, or yesterday's bottom before 02:00.
  const nowCol = now >= DAY_START ? today : addDays(today, -1);
  const nowTm = now >= DAY_START ? now - DAY_START : now + 24 * 60 - DAY_START;

  const yToMin = (el: HTMLElement, clientY: number) => {
    const rect = el.getBoundingClientRect();
    return Math.max(top0, clampMin(((clientY - rect.top) / HOUR) * 60 + top0));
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
      if (!press.current || pinching.current) return;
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
    const a = toReal(sel.day, sel.a);
    const b = toReal(sel.day, sel.b);
    openItem({
      defaults: {
        kind: defaultKind,
        date: a.date,
        start_time: minutesToTime(a.min),
        // A range can't run past midnight: it ends at 23:59 then.
        end_time: minutesToTime(b.date === a.date ? Math.min(b.min, 24 * 60 - 1) : 24 * 60 - 1),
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
    const grab = column ? ((y0 - column.getBoundingClientRect().top) / HOUR) * 60 + top0 - p.start : 0;
    let last = { x: x0, y: y0 };

    const timer = window.setTimeout(() => {
      if (pinching.current) return finish(false);
      held = true;
      navigator.vibrate?.(15);
      setDrag({ key, ...cur });
    }, BLOCK_HOLD_MS);
    // While a held block is being dragged, the page must not scroll. Before the hold completes,
    // small finger jitter must not start a scroll either: once the browser scrolls, it cancels the
    // pointer and the block would drop out of the finger. A real scroll (past the jitter) goes on.
    const noScroll = (ev: TouchEvent) => {
      const t = ev.touches[0];
      const still = t && Math.hypot(t.clientX - x0, t.clientY - y0) <= BLOCK_HOLD_TOLERANCE;
      if ((held || still) && ev.cancelable) ev.preventDefault();
    };
    window.addEventListener("touchmove", noScroll, { passive: false });

    // Block position from the finger's place in the (possibly scrolled) timeline.
    const place = () => {
      const col = document
        .elementsFromPoint(last.x, last.y)
        .find((n): n is HTMLElement => n instanceof HTMLElement && Boolean(n.dataset.day));
      const ref = col ?? column;
      if (!ref) return;
      const m = ((last.y - ref.getBoundingClientRect().top) / HOUR) * 60 + top0 - grab;
      const s = Math.max(top0, Math.min(24 * 60 - dur, snap(m)));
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
        if (Math.hypot(dx, dy) > (ev.pointerType === "mouse" ? MOVE_TOLERANCE : BLOCK_HOLD_TOLERANCE)) finish(false);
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
        openReminderSheet({ itemId: p.occ.item.id, date: p.occ.date, origin: p.occ.origin, fromCalendar: true });
        return;
      }
      if (!moved) return;
      void moveBlock(p, cur);
    };
    const onUp = () => finish(!pinching.current);
    const onCancel = () => finish(false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  }

  /* The bar at a block's bottom: drag it up or down to change when the block ends. */
  function startBlockResize(e: React.PointerEvent, p: Placed, day: string, blockPx: number) {
    if (e.button !== 0) return;
    const touch = e.pointerType !== "mouse";
    // On a short block a finger covers the bar too: there, a touch always holds and moves the
    // block (the press goes on to the block); its length is changed on a mouse or in the editor.
    if (touch && blockPx < SHORT_BLOCK_PX) return;
    e.stopPropagation();
    if (!touch) e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const key = `${p.occ.item.id}|${p.occ.origin}`;
    const x0 = e.clientX;
    const y0 = e.clientY;
    // On touch the bar only takes over after a short hold; a quick drag is a scroll.
    let armed = !touch;
    const holdTimer = touch
      ? window.setTimeout(() => {
          if (pinching.current) return finish(false);
          armed = true;
          navigator.vibrate?.(10);
          setDrag({ key, day, start: p.start, end: p.end });
        }, RESIZE_HOLD_MS)
      : 0;
    const box0 = scrollRef.current?.scrollTop ?? 0;
    let lastY = y0;
    let moved = false;
    let ended = false;
    let end = p.end;
    const place = () => {
      const dy = lastY - y0 + ((scrollRef.current?.scrollTop ?? 0) - box0);
      end = Math.max(p.start + SNAP, Math.min(24 * 60, snap(p.end + (dy / HOUR) * 60)));
      setDrag({ key, day, start: p.start, end });
    };
    let raf = 0;
    const autoScroll = () => {
      raf = 0;
      const box = scrollRef.current;
      if (ended || !moved || !box) return;
      const r = box.getBoundingClientRect();
      const bottom = r.bottom - lastY;
      const top = lastY - r.top;
      const v = bottom < EDGE_PX ? Math.ceil((EDGE_PX - bottom) / 4) : top < EDGE_PX ? -Math.ceil((EDGE_PX - top) / 4) : 0;
      if (!v) return;
      const before = box.scrollTop;
      box.scrollTop += v;
      if (box.scrollTop !== before) place();
      raf = requestAnimationFrame(autoScroll);
    };
    const noScroll = (ev: TouchEvent) => {
      const t = ev.touches[0];
      const still = t && Math.hypot(t.clientX - x0, t.clientY - y0) <= BLOCK_HOLD_TOLERANCE;
      if ((armed || still) && ev.cancelable) ev.preventDefault();
    };
    window.addEventListener("touchmove", noScroll, { passive: false });
    const onMove = (ev: PointerEvent) => {
      if (ended) return;
      if (!armed) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > BLOCK_HOLD_TOLERANCE) finish(false);
        return;
      }
      lastY = ev.clientY;
      // Some slack so a tap or a steady hold on the bar doesn't change anything.
      if (!moved && Math.abs(lastY - y0) < 12) return;
      moved = true;
      place();
      if (!raf) raf = requestAnimationFrame(autoScroll);
    };
    const finish = (commit: boolean) => {
      if (ended) return;
      ended = true;
      window.clearTimeout(holdTimer);
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("touchmove", noScroll);
      setDrag(null);
      if (!commit) return;
      // A tap on the bar acts like a tap on the block.
      if (!moved) openReminderSheet({ itemId: p.occ.item.id, date: p.occ.date, origin: p.occ.origin, fromCalendar: true });
      else if (end !== p.end) void moveBlock(p, { day, start: p.start, end });
    };
    const onUp = () => finish(!pinching.current);
    const onCancel = () => finish(false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  }

  async function moveBlock(p: Placed, to: { day: string; start: number; end: number }) {
    const item = p.occ.item; // this occurrence (its own time, if it has one)
    const s = toReal(to.day, to.start);
    const e = toReal(to.day, to.end);
    const times = {
      start_time: minutesToTime(s.min),
      end_time: minutesToTime(e.date === s.date ? Math.min(e.min, 24 * 60 - 1) : 24 * 60 - 1),
    };
    const timeChanged =
      times.start_time !== item.start_time?.slice(0, 5) ||
      (item.end_time ? times.end_time !== item.end_time.slice(0, 5) : to.end - to.start !== p.end - p.start);
    if (item.recurrence === "none") {
      if (timeChanged || s.date !== p.occ.date) await postpone(p.occ, s.date, times);
      return;
    }
    // Repeating: only this occurrence moves (day and/or time); the rest of the series stays.
    if (timeChanged || s.date !== p.occ.date) await postpone(p.occ, s.date, timeChanged ? times : undefined);
  }

  const single = days.length === 1;

  return (
    <div className="isolate overflow-hidden border-y border-line bg-surface md:rounded-2xl md:border md:ring-0">
      {/* Day headers (a 공휴일 shows in red, with its name) */}
      <div className="flex border-b border-line">
        <div className="w-11 shrink-0" />
        {days.map((d) => {
          const dow = dayOfWeek(d);
          const isToday = d === today;
          const holiday = holidayName(d);
          return (
            <button
              key={d}
              type="button"
              onClick={() => !single && onOpenDay(d)}
              className={cx("flex flex-1 flex-col items-center py-2", !single && "hover:bg-surface-2")}
            >
              <span
                className={cx("text-[0.6875rem]", dow === 0 || holiday ? "text-red-500" : dow === 6 ? "text-blue-500" : "text-muted")}
              >
                {WEEKDAYS_KO[dow]}
              </span>
              <span
                className={cx(
                  "mt-0.5 grid h-7 min-w-7 place-items-center rounded-full px-1 text-sm font-semibold",
                  isToday ? "bg-accent text-white" : holiday && "text-red-500",
                )}
              >
                {fromKey(d).getDate()}
              </span>
              {anyHoliday && (
                <span className="mt-0.5 h-3 max-w-full truncate px-0.5 text-[0.5625rem] leading-3 text-red-500">{holiday ?? ""}</span>
              )}
            </button>
          );
        })}
      </div>

      {spanBars.rows > 0 && (
        <div className="flex border-b border-line">
          <div className="grid w-11 shrink-0 place-items-center text-[0.625rem] text-muted">종일</div>
          <div className="relative flex-1" style={{ height: spanBars.rows * 22 + 4 }}>
            {spanBars.bars.map(({ o, s, e, row, cutL, cutR }) => {
              const color = colorOf(o);
              const faded = o.done || o.failed;
              const st = o.span!.start;
              const first = getOcc(st).find((x) => x.item.id === o.item.id)?.item.start_time;
              return (
                <button
                  key={o.item.id}
                  type="button"
                  onClick={() =>
                    openReminderSheet({ itemId: o.item.id, date: o.date, origin: o.origin, fromCalendar: true })
                  }
                  className={cx(
                    "absolute truncate px-1.5 text-left text-[0.6875rem] leading-5 font-semibold",
                    cutL ? "rounded-l-none" : "rounded-l-[4px]",
                    cutR ? "rounded-r-none" : "rounded-r-[4px]",
                    faded ? "text-muted line-through saturate-[.35]" : "text-white",
                  )}
                  style={{
                    top: 2 + row * 22,
                    height: 20,
                    left: `calc(${(s / days.length) * 100}% + ${cutL ? 0 : 2}px)`,
                    width: `calc(${((e - s + 1) / days.length) * 100}% - ${(cutL ? 0 : 2) + (cutR ? 0 : 2)}px)`,
                    background: faded ? `color-mix(in srgb, ${color} 14%, var(--surface))` : color,
                  }}
                >
                  {cutL ? "← " : ""}
                  {first && !cutL ? `${first.slice(0, 5)} ` : ""}
                  {o.item.title}
                  {cutR ? " →" : ""}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Timeline */}
      <div ref={scrollRef} className="relative max-h-[calc(100dvh-200px)] min-h-[360px] overflow-y-auto md:max-h-[calc(100dvh-260px)]">
        <div className="relative flex" style={{ height: px(24 * 60) }}>
          {/* Hour gutter */}
          <div className="relative w-11 shrink-0">
            {Array.from({ length: 24 - top0 / 60 }, (_, i) => i + top0 / 60).map((h) => (
              <div key={h} className="absolute right-1.5 -translate-y-1/2 text-[0.625rem] text-muted" style={{ top: px(h * 60) }}>
                {(() => {
                  if (h * 60 === top0) return "";
                  const r = (h + DAY_START / 60) % 24; // real hour at this line
                  return `${r < 12 ? "오전" : "오후"} ${r % 12 === 0 ? 12 : r % 12}`;
                })()}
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
                  className="pointer-events-none absolute inset-x-1 z-10 rounded-lg border-2 border-dashed border-accent bg-accent/10 px-1.5 py-0.5 text-[0.625rem] font-semibold text-accent"
                  style={{ top: px(selection.a), height: ((selection.b - selection.a) / 60) * HOUR }}
                >
                  {tmTime(selection.a)} ~ {tmTime(selection.b)}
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
                  .map((p) => ({ ...p, left: 0, width: 1, z: 99 })),
              ].map((p) => {
                const key = `${p.occ.item.id}|${p.occ.origin}`;
                const active = drag?.key === key ? drag : null;
                if (active && active.day !== day) return null; // shown in the column it's dragged to
                const realStart = active ? active.start : p.start;
                const end = active ? active.end : p.end;
                if (end <= top0) return null; // entirely in the hidden small hours
                const start = Math.max(realStart, top0);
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
                      top: px(start) + 0.5,
                      height: height - 1,
                      left: `calc(${p.left * 100}% + 2px)`,
                      width: `calc(${p.width * 100}% - 4px)`,
                      zIndex: active ? 200 : front === key ? 150 : 20 + p.z,
                      // A thin edge in the page color keeps stacked blocks apart.
                      boxShadow: p.left > 0 || p.z > 0 ? "0 0 0 1px var(--surface)" : undefined,
                      background: faded ? `color-mix(in srgb, ${color} 14%, var(--surface))` : color,
                      cursor: "pointer",
                      WebkitTouchCallout: "none",
                    }}
                    onPointerEnter={(e) => e.pointerType === "mouse" && setFront(key)}
                    onPointerDown={(e) => {
                      setFront(key);
                      startBlockDrag(e, p, day);
                    }}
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
                            "truncate text-[0.7188rem] leading-tight font-semibold",
                            faded && "line-through",
                          )}
                        >
                          {p.occ.item.title}
                        </div>
                        {!compact && (
                          <div className={cx("truncate text-[0.625rem] leading-tight", faded ? "text-muted" : "text-white/85")}>
                            {formatTimeRange(tmTime(realStart), end >= 24 * 60 ? tmTime(end - 1) : tmTime(end))}
                          </div>
                        )}
                      </div>
                    </div>
                    {/* Bottom bar: drag to make the block longer or shorter (a thinner one on short blocks,
                        so most of a short block is still there to hold and move). */}
                    {(
                    <div
                      aria-label="끝 시간 조절"
                      className={cx(
                        "absolute inset-x-0 bottom-0 flex cursor-ns-resize items-end justify-center",
                        compact ? "h-[5px] pb-px" : "h-2 pb-[2px]",
                      )}
                      onPointerDown={(e) => startBlockResize(e, p, day, height)}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className={cx("w-5 rounded-full", compact ? "h-[2px]" : "h-[3px]", faded ? "bg-fg/25" : "bg-white/70")} />
                    </div>
                    )}
                  </div>
                );
              })}

              {/* Now line */}
              {day === nowCol && nowTm >= top0 && (
                <div className="pointer-events-none absolute inset-x-0" style={{ top: px(nowTm), zIndex: 160 }}>
                  <div className="relative h-0.5 bg-red-500">
                    <span className="absolute -top-[4px] -left-[5px] h-2.5 w-2.5 rounded-full bg-red-500" />
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <p className="border-t border-line px-3 py-2 text-[0.6875rem] text-muted">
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
  const occByDay = new Map(cells.map((d) => [d, getOcc(d)]));
  const spanKey = (o: Occurrence) => `${o.item.id}|${o.span!.start}`;
  // Multi-day todos get a lane (row) per week, the same on every day of it, so each bar stays on
  // one line; a day the bar doesn't cover keeps its lane empty only while a later lane is in use.
  const laneOf = new Map<string, number>();
  for (let w = 0; w < 6; w++) {
    const days = cells.slice(w * 7, w * 7 + 7);
    const spans = new Map<string, Occurrence>();
    for (const d of days) for (const o of occByDay.get(d)!) if (o.span && !spans.has(spanKey(o))) spans.set(spanKey(o), o);
    const sorted = [...spans.values()].sort(
      (a, b) => a.span!.start.localeCompare(b.span!.start) || b.span!.end.localeCompare(a.span!.end) || a.item.id.localeCompare(b.item.id),
    );
    const laneEnds: string[] = [];
    for (const o of sorted) {
      const from = o.span!.start > days[0] ? o.span!.start : days[0];
      const to = o.span!.end < days[6] ? o.span!.end : days[6];
      let lane = laneEnds.findIndex((end) => end < from);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = to;
      laneOf.set(`${w}|${spanKey(o)}`, lane);
    }
  }
  return (
    <div>
      <div className="isolate overflow-hidden border-y border-line bg-surface md:rounded-2xl md:border">
        <div className="grid grid-cols-7 border-b border-line">
          {weekdayOrder.map((d) => (
            <div
              key={d}
              className={cx("py-2 text-center text-[0.6875rem] font-medium", d === 0 ? "text-red-500" : d === 6 ? "text-blue-500" : "text-muted")}
            >
              {WEEKDAYS_KO[d]}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((d, i) => {
            const inMonth = fromKey(d).getMonth() === c.getMonth();
            const w = Math.floor(i / 7);
            const occ = occByDay.get(d)!;
            // Rows: the week's bar lanes, the same on every day so bars stay level; the day's own items by time.
            const lanes: (Occurrence | null)[] = [];
            for (const o of occ) if (o.span) lanes[laneOf.get(`${w}|${spanKey(o)}`) ?? 0] = o;
            const singles = occ
              .filter((o) => !o.span)
              .sort((a, b) => (timeToMinutes(a.item.start_time) ?? 9999) - (timeToMinutes(b.item.start_time) ?? 9999));
            // The day's own items take this day's empty lanes first, then go below.
            const rows: (Occurrence | null)[] = Array.from({ length: lanes.length }, (_, k) => lanes[k] ?? null);
            for (const o of singles) {
              const free = rows.indexOf(null);
              if (free >= 0) rows[free] = o;
              else rows.push(o);
            }
            const shown = rows.slice(0, 3);
            const hidden = occ.length - shown.filter(Boolean).length;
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
                    d === today
                      ? "bg-accent text-white"
                      : !inMonth
                        ? holidayName(d) ? "text-red-500/40" : "text-muted/50"
                        : dow === 0 || holidayName(d)
                          ? "text-red-500"
                          : dow === 6
                            ? "text-blue-500"
                            : "",
                  )}
                >
                  {fromKey(d).getDate()}
                </span>
                {/* The holiday's name; the week's other days keep an empty line of the same height,
                    so bars running across the week stay level. */}
                {cells.slice(i - (i % 7), i - (i % 7) + 7).some((x) => holidayName(x)) && (
                  <span
                    aria-hidden={!holidayName(d)}
                    className={cx("-mt-0.5 h-3 truncate px-0.5 text-center text-[0.5625rem] leading-3 text-red-500 md:text-left md:text-[0.625rem]", !inMonth && "opacity-40")}
                  >
                    {holidayName(d) ?? ""}
                  </span>
                )}
                {shown.map((o, k) => {
                  if (!o) return <span key={`lane-${k}`} aria-hidden className="px-1 py-px text-[0.625rem] leading-tight md:text-[0.6875rem]">&nbsp;</span>;
                  const color = colorOf(o);
                  // A multi-day todo: one bar running through the cells; its name on the first day
                  // and at the start of each week row.
                  const sp = o.span;
                  const isStart = !sp || d === sp.start;
                  const isEnd = !sp || d === sp.end;
                  return (
                    <span
                      key={`${o.item.id}|${o.origin}`}
                      className={cx(
                        "truncate px-1 py-px text-[0.625rem] leading-tight font-medium md:text-[0.6875rem]",
                        sp ? cx(isStart ? "rounded-l" : "-ml-1 rounded-l-none", isEnd ? "rounded-r" : "-mr-1 rounded-r-none") : "rounded",
                        (o.done || o.failed) && "line-through saturate-[.35]",
                        sp && !isStart && i % 7 !== 0 && "text-transparent!",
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
                {hidden > 0 && <span className="px-1 text-[0.625rem] text-muted">+{hidden}개</span>}
              </button>
            );
          })}
        </div>
      </div>

    </div>
  );
}
