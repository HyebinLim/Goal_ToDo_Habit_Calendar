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
  relativeLabel,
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
import { ItemRow } from "@/components/ItemRow";
import { CheckCircle, KIND_COLOR, Segmented, btn, cx } from "@/components/ui";
import { IconChevronLeft, IconChevronRight } from "@/components/icons";

const HOUR = 52; // px per hour
const SNAP = 15; // minutes
const DEFAULT_DURATION = 30;

type Getter = (date: string) => Occurrence[];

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

      {view === "month" ? (
        <MonthView
          cursor={cursor}
          weekStart={settings.weekStart}
          getOcc={getOcc}
          onSelect={setCursor}
          onOpenDay={(d) => {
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
  const { setDone, saveItem } = useData();
  const { openItem } = useEditor();
  const colorOf = useColor();
  const today = todayKey();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(nowMinutes());
  const [selection, setSelection] = useState<{ day: string; a: number; b: number } | null>(null);
  const [drag, setDrag] = useState<{
    key: string;
    mode: "move" | "resize";
    start: number;
    end: number;
  } | null>(null);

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

  /* Empty-slot selection (tap = 1h, drag = range) */
  function onColumnPointerDown(e: React.PointerEvent<HTMLDivElement>, day: string) {
    if (e.target !== e.currentTarget || e.button !== 0) return;
    const m = Math.floor(yToMin(e.currentTarget, e.clientY) / 30) * 30;
    if (e.pointerType === "mouse") e.currentTarget.setPointerCapture(e.pointerId);
    setSelection({ day, a: m, b: m + 30 });
  }
  function onColumnPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!selection || e.pointerType !== "mouse") return;
    const m = yToMin(e.currentTarget, e.clientY);
    setSelection((s) => (s ? { ...s, b: Math.max(s.a + SNAP, Math.ceil(m / SNAP) * SNAP) } : s));
  }
  function onColumnPointerUp() {
    if (!selection) return;
    const { day, a } = selection;
    let b = selection.b;
    if (b - a <= 30) b = Math.min(a + 60, 24 * 60 - 1); // simple tap => 1 hour
    setSelection(null);
    openItem({
      defaults: {
        kind: defaultKind,
        date: day,
        start_time: minutesToTime(a),
        end_time: minutesToTime(Math.min(b, 24 * 60 - 1)),
      },
    });
  }

  /* Move / resize existing blocks */
  function startBlockDrag(e: React.PointerEvent, p: Placed, mode: "move" | "resize") {
    if (mode === "move" && e.pointerType !== "mouse") return; // touch: tap to edit, handle to resize
    e.stopPropagation();
    const startY = e.clientY;
    const key = `${p.occ.item.id}|${p.occ.origin}`;
    let moved = false;
    let cur = { start: p.start, end: p.end };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      if (Math.abs(dy) > 4) moved = true;
      if (!moved) return;
      const dm = snap((dy / HOUR) * 60);
      if (mode === "move") {
        const dur = p.end - p.start;
        const s = Math.max(0, Math.min(24 * 60 - dur, p.start + dm));
        cur = { start: s, end: s + dur };
      } else {
        cur = { start: p.start, end: Math.max(p.start + SNAP, Math.min(24 * 60 - 1, p.end + dm)) };
      }
      setDrag({ key, mode, ...cur });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDrag(null);
      if (!moved) {
        // A tap without dragging opens the editor, on the resize strip too (short blocks are mostly strip).
        openItem({ item: p.occ.item, occurrence: { date: p.occ.date, origin: p.occ.origin } });
        return;
      }
      void saveItem({
        ...p.occ.item,
        start_time: minutesToTime(cur.start),
        end_time: minutesToTime(Math.min(cur.end, 24 * 60 - 1)),
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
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
      <div ref={scrollRef} className="relative max-h-[calc(100dvh-250px)] min-h-[360px] overflow-y-auto md:max-h-[calc(100dvh-260px)]">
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
              className="relative flex-1 cursor-cell touch-pan-y border-l border-line select-none"
              style={{
                backgroundImage: `repeating-linear-gradient(to bottom, var(--line) 0, var(--line) 1px, transparent 1px, transparent ${HOUR}px)`,
              }}
              onPointerDown={(e) => onColumnPointerDown(e, day)}
              onPointerMove={onColumnPointerMove}
              onPointerUp={onColumnPointerUp}
              onPointerCancel={() => setSelection(null)}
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
              {timed.map((p) => {
                const key = `${p.occ.item.id}|${p.occ.origin}`;
                const active = drag?.key === key ? drag : null;
                const start = active ? active.start : p.start;
                const end = active ? active.end : p.end;
                const color = colorOf(p.occ);
                const height = Math.max(((end - start) / 60) * HOUR, 20);
                const compact = height < 40;
                // Solid until handled; done / failed blocks fade to a pale, desaturated tint.
                const faded = p.occ.done || p.occ.failed;
                return (
                  <div
                    key={key}
                    className={cx(
                      "group absolute z-20 overflow-hidden rounded-lg border-l-[3px] px-1.5 py-1 text-left shadow-sm transition-shadow hover:shadow-md",
                      active && "z-30 opacity-90 shadow-lg ring-2 ring-accent",
                      faded ? "text-muted saturate-[.35]" : "text-white",
                    )}
                    style={{
                      top: (start / 60) * HOUR + 1,
                      height: height - 2,
                      left: `calc(${(p.col / p.cols) * 100}% + 2px)`,
                      width: `calc(${100 / p.cols}% - 4px)`,
                      background: faded ? `color-mix(in srgb, ${color} 14%, var(--surface))` : color,
                      borderColor: faded ? `color-mix(in srgb, ${color} 45%, var(--surface))` : `color-mix(in srgb, ${color} 70%, #000)`,
                      cursor: "pointer",
                    }}
                    onPointerDown={(e) => startBlockDrag(e, p, "move")}
                    onClick={(e) => {
                      e.stopPropagation();
                      // Touch devices: open editor on tap.
                      if ((e.nativeEvent as PointerEvent).pointerType !== "mouse") {
                        openItem({ item: p.occ.item, occurrence: { date: p.occ.date, origin: p.occ.origin } });
                      }
                    }}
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
                    {/* Resize handle */}
                    <div
                      className={cx("absolute inset-x-0 bottom-0 cursor-ns-resize touch-none", compact ? "h-1.5" : "h-2.5")}
                      onPointerDown={(e) => startBlockDrag(e, p, "resize")}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="mx-auto mt-1 h-0.5 w-5 rounded-full bg-current opacity-0 transition-opacity group-hover:opacity-40" />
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
        빈 시간을 탭하면 1시간 일정이 만들어지고, PC에서는 드래그로 시간 범위를 선택할 수 있어요. 블록을
        드래그해 이동하거나 아래쪽 가장자리를 끌어 길이를 조절하세요.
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
  onOpenDay,
}: {
  cursor: string;
  weekStart: 0 | 1;
  getOcc: Getter;
  onSelect: (d: string) => void;
  onOpenDay: (d: string) => void;
}) {
  const colorOf = useColor();
  const { openItem } = useEditor();
  const today = todayKey();
  const c = fromKey(cursor);
  const first = `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, "0")}-01`;
  const gridStart = startOfWeek(first, weekStart);
  const cells = rangeKeys(gridStart, 42);
  const weekdayOrder = Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7);
  const selected = getOcc(cursor).sort(
    (a, b) =>
      Number(a.done || a.failed) - Number(b.done || b.failed) ||
      (timeToMinutes(a.item.start_time) ?? 9999) - (timeToMinutes(b.item.start_time) ?? 9999),
  );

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
            const isSel = d === cursor;
            return (
              <button
                key={d}
                type="button"
                onClick={() => onSelect(d)}
                onDoubleClick={() => onOpenDay(d)}
                className={cx(
                  "flex min-h-[76px] flex-col items-stretch gap-0.5 border-line p-1 text-left transition md:min-h-[108px]",
                  i % 7 !== 0 && "border-l",
                  i >= 7 && "border-t",
                  !inMonth && "bg-surface-2/40",
                  isSel && "bg-accent-soft/70",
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

      {/* Agenda for selected day */}
      <div className="mt-5 px-4 md:px-0">
        <div className="mb-2 flex items-center justify-between px-1">
          <h3 className="text-sm font-semibold">
            {formatKoreanDate(cursor)} <span className="text-muted">· {relativeLabel(cursor)}</span>
          </h3>
          <div className="flex gap-1">
            <button type="button" className={cx(btn.ghost, "text-xs")} onClick={() => onOpenDay(cursor)}>
              타임라인 보기
            </button>
            <button
              type="button"
              className={cx(btn.ghost, "text-xs text-accent")}
              onClick={() => openItem({ defaults: { kind: "todo", date: cursor } })}
            >
              + 추가
            </button>
          </div>
        </div>
        {selected.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-xs text-muted">
            이 날은 일정이 없어요.
          </p>
        ) : (
          <div className="space-y-2">
            {selected.map((o) => (
              <ItemRow key={`${o.item.id}|${o.origin}`} item={o.item} date={o.date} origin={o.origin} done={o.done} showKind />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
