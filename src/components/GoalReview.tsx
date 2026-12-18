"use client";

import { useMemo, useState } from "react";
import type { Goal } from "@/lib/types";
import { diffDays, todayKey } from "@/lib/date";
import { formatProgress } from "@/lib/recurrence";
import { NOW_NAME, PREV_NAME, goalPeriod, periodLabel, shiftPeriod } from "@/lib/goalStats";
import { periodBounds, type TrackRange } from "./HabitTracker";
import { useData } from "./providers/DataProvider";
import { useEditor } from "./providers/EditorProvider";
import { useSettings } from "./providers/SettingsProvider";
import { KIND_COLOR, Modal, ProgressBar, Segmented, btn, cx } from "./ui";
import { IconChevronLeft, IconChevronRight } from "./icons";

export const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);

/** Change in percentage points against the period before, shown as ▲12% / ▼5%. */
export function Delta({ now, prev }: { now: number | null; prev: number | null }) {
  if (now === null || prev === null) return null;
  const d = Math.round((now - prev) * 100);
  if (d === 0) return <span className="text-muted">– 0%</span>;
  return <span className={d > 0 ? "text-emerald-500" : "text-red-500"}>{d > 0 ? `▲${d}` : `▼${-d}`}%</span>;
}

/** Goal review: how the goal went this week / month / year, the trend, and item by item. */
export function GoalReview({
  goal,
  onClose,
  initialRange = "week",
  initialAnchor,
}: {
  goal: Goal;
  onClose: () => void;
  initialRange?: TrackRange;
  initialAnchor?: string;
}) {
  const { data, index } = useData();
  const { openGoal, openItem } = useEditor();
  const { settings } = useSettings();
  const weekStart = settings.weekStart;
  const today = todayKey();
  const [range, setRange] = useState<TrackRange>(initialRange);
  const [anchor, setAnchor] = useState(initialAnchor ?? today);

  const { start, end } = periodBounds(range, anchor, weekStart);
  const isCurrent = start <= today && today <= end;

  const stats = useMemo(() => {
    const at = (a: string) => {
      const b = periodBounds(range, a, weekStart);
      return goalPeriod(goal.id, data.items, index, b.start, b.end, today);
    };
    const now = at(anchor);
    const prev = at(shiftPeriod(range, anchor, weekStart, -1));
    // Trend: this period and the 5 before it.
    const trend = [now];
    let a = anchor;
    for (let k = 0; k < 5; k++) {
      a = shiftPeriod(range, a, weekStart, -1);
      trend.unshift(at(a));
    }
    const prevRate = new Map(prev.items.map((x) => [x.item.id, x.rate]));
    const items = now.items
      .map((x) => ({ ...x, prev: prevRate.get(x.item.id) ?? null }))
      .sort((p, q) => q.rate - p.rate || p.item.title.localeCompare(q.item.title, "ko"));
    return { now, prev, trend, items };
  }, [goal.id, data.items, index, range, anchor, weekStart, today]);

  const dday = goal.target_date ? diffDays(goal.target_date, today) : null;
  const nowName = isCurrent ? NOW_NAME[range] : periodLabel(range, start, today, weekStart);

  return (
    <Modal
      open
      onClose={onClose}
      title={goal.title}
      footer={
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={btn.ghost}
            onClick={() => {
              onClose();
              openGoal(goal);
            }}
          >
            목표 편집
          </button>
          <button type="button" className={cx(btn.primary, "ml-auto")} onClick={onClose}>
            닫기
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {dday !== null && (
          <p className="-mt-2 text-xs text-muted">
            목표일까지 {dday === 0 ? "D-Day" : dday > 0 ? `D-${dday}` : `D+${-dday}`}
          </p>
        )}

        <div className="flex items-center gap-2">
          <Segmented
            value={range}
            onChange={(r) => {
              setRange(r);
              setAnchor(today);
            }}
            options={[
              { value: "week", label: "주간" },
              { value: "month", label: "월간" },
              { value: "year", label: "연간" },
            ]}
          />
          <div className="ml-auto flex items-center">
            <button
              type="button"
              aria-label="이전 기간"
              onClick={() => setAnchor(shiftPeriod(range, anchor, weekStart, -1))}
              className="rounded-full p-1.5 text-muted hover:bg-surface-2"
            >
              <IconChevronLeft width={18} height={18} />
            </button>
            <span className="min-w-[78px] text-center text-[13px] font-semibold">{periodLabel(range, start, today, weekStart)}</span>
            <button
              type="button"
              aria-label="다음 기간"
              disabled={isCurrent || start > today}
              onClick={() => setAnchor(shiftPeriod(range, anchor, weekStart, 1))}
              className="rounded-full p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30"
            >
              <IconChevronRight width={18} height={18} />
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-surface-2 p-4">
          <div className="flex items-baseline gap-2">
            <span className="text-[13px] font-semibold text-muted">{nowName}</span>
            <span className="text-3xl font-bold" style={{ color: goal.color }}>
              {pct(stats.now.rate)}
            </span>
            <span className="text-[13px] font-semibold">
              <Delta now={stats.now.rate} prev={stats.prev.rate} />
            </span>
          </div>
          <div className="mt-1 text-xs text-muted">
            {isCurrent ? PREV_NAME[range] : "이전 기간"} {pct(stats.prev.rate)}
          </div>

          {/* Trend of the last 6 periods; tap a bar to look at that period. */}
          <div className="mt-4 flex h-24 items-end gap-2">
            {stats.trend.map((t) => {
              const sel = t.start === start;
              return (
                <button
                  key={t.start}
                  type="button"
                  onClick={() => setAnchor(t.start)}
                  className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                  aria-label={`${periodLabel(range, t.start, today, weekStart)} ${pct(t.rate)}`}
                >
                  <span className="text-[10px] font-semibold text-muted">{t.rate === null ? "" : pct(t.rate)}</span>
                  <span
                    className="w-full rounded-md"
                    style={{
                      height: `${Math.max(t.rate ?? 0, 0.03) * 56}px`,
                      background: t.rate === null ? "var(--line)" : goal.color,
                      opacity: sel ? 1 : 0.4,
                    }}
                  />
                  <span className={cx("truncate text-[10px]", sel ? "font-bold text-fg" : "text-muted")}>
                    {periodLabel(range, t.start, today, weekStart, true)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-2 px-1 text-[13px] font-semibold text-muted">항목별</div>
          {stats.items.length === 0 ? (
            <p className="px-1 text-xs text-muted">이 기간에 해야 했던 항목이 없어요.</p>
          ) : (
            <ul className="space-y-2.5">
              {stats.items.map((x) => (
                <li key={x.item.id}>
                  <button type="button" onClick={() => openItem({ item: x.item })} className="block w-full text-left">
                    <div className="flex items-center gap-1.5 text-[13.5px]">
                      <span
                        className="shrink-0 rounded-md px-1.5 py-px text-[10.5px] font-semibold"
                        style={{ background: `${KIND_COLOR[x.item.kind]}1a`, color: KIND_COLOR[x.item.kind] }}
                      >
                        {x.item.kind === "todo" ? "할일" : "습관"}
                      </span>
                      <span className="min-w-0 truncate font-medium">{x.item.title}</span>
                      <span className="ml-auto shrink-0 text-[11.5px] text-muted">
                        {x.item.recurrence === "none" ? (x.done ? "완료" : "미완료") : formatProgress(x.item, x.done, x.scheduled)}
                      </span>
                      <span className="w-14 shrink-0 text-right text-[11.5px] font-semibold">
                        {x.item.recurrence === "none" ? null : <Delta now={x.rate} prev={x.prev} />}
                      </span>
                    </div>
                    <div className="mt-1">
                      <ProgressBar value={x.rate} color={goal.color} />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
