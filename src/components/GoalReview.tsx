"use client";

import { useState } from "react";
import type { Goal } from "@/lib/types";
import { diffDays, todayKey } from "@/lib/date";
import { formatProgress } from "@/lib/recurrence";
import { fmtNum, goalMetricValues, metricProgress, milestoneDone, milestoneName, openMilestones, withUnit } from "@/lib/goalPlan";
import { BEHIND, goalOverall, goalPlan, goalSegments, segmentPoints } from "@/lib/goalStats";
import { periodBounds } from "./HabitTracker";
import { useData } from "./providers/DataProvider";
import { useEditor } from "./providers/EditorProvider";
import { useSettings } from "./providers/SettingsProvider";
import { KIND_COLOR, Modal, ProgressBar, StackedBar, btn, cx } from "./ui";
import { IconCheck } from "./icons";

export const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);

/** Change in percentage points against the period before, shown as ▲12% / ▼5%. */
export function Delta({ now, prev }: { now: number | null; prev: number | null }) {
  if (now === null || prev === null) return null;
  const d = Math.round((now - prev) * 100);
  if (d === 0) return <span className="text-muted">– 0%</span>;
  return <span className={d > 0 ? "text-emerald-500" : "text-red-500"}>{d > 0 ? `▲${d}` : `▼${-d}`}%</span>;
}

/** Ahead of / behind the plan, in percentage points: 계획 +5%p (green), −3%p (grey), −12%p (red). */
export function Pace({ pace, short = false }: { pace: number | null; short?: boolean }) {
  if (pace === null) return null;
  const d = Math.round(pace * 100);
  return (
    <span className={cx("whitespace-nowrap", d >= 0 ? "text-emerald-500" : pace < BEHIND ? "text-red-500" : "text-muted")}>
      {short ? "" : "계획 "}
      {d >= 0 ? `+${d}` : `−${-d}`}%p
    </span>
  );
}

export const ddayLabel = (dday: number) => (dday === 0 ? "D-Day" : dday > 0 ? `D-${dday}` : `D+${-dday}`);

/** Each metric on its own row: name, a small bar and how far it is. */
export function MetricRows({
  goal,
  today,
  onClick,
  legend,
}: {
  goal: Goal;
  today: string;
  onClick?: () => void;
  /** Each 세부 목표's color in the goal's bar and its share of the whole (%p). */
  legend?: Map<string, { color: string; points: number }>;
}) {
  const { data, index } = useData();
  const metrics = goal.metrics ?? [];
  if (!metrics.length) return null;
  const values = goalMetricValues(goal, data, index, today);
  const rows = metrics.map((m) => {
    const v = values.get(m.id) ?? null;
    const key = legend?.get(m.id);
    return (
      <div key={m.id} className="flex items-center gap-2 text-[0.7188rem]">
        <span className="flex w-[34%] min-w-0 shrink-0 items-center gap-1.5 font-medium">
          {legend && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: key?.color ?? "var(--line)" }} />}
          <span className="truncate">{m.label}</span>
        </span>
        <div className="min-w-0 flex-1">
          <ProgressBar value={metricProgress(m, v) ?? 0} color={key?.color ?? goal.color} />
        </div>
        {legend && <span className="w-9 shrink-0 text-right font-semibold text-muted tabular-nums">{key ? `${key.points}%p` : "–"}</span>}
        <span className="shrink-0 text-right tabular-nums">
          <b style={{ color: goal.color }}>{v != null ? fmtNum(v) : "–"}</b>
          <span className="text-muted">
            {m.kind === "manual" ? " → " : " / "}
            {withUnit(m.target, m.unit)}
          </span>
        </span>
      </div>
    );
  });
  return onClick ? (
    <button type="button" onClick={onClick} className="mt-1.5 block w-full space-y-1 text-left">
      {rows}
    </button>
  ) : (
    <div className="space-y-1.5">{rows}</div>
  );
}

/** All of the goal's checkpoints (milestones) by date: reached ones ticked, missed ones red, the next one bold. */
export function MilestoneList({
  goal,
  today,
  onClick,
  collapsible,
}: {
  goal: Goal;
  today: string;
  onClick: () => void;
  /** Show only the nearest open ones (this month's, else the next) with a toggle for the rest. */
  collapsible?: boolean;
}) {
  const { data, index } = useData();
  const [all, setAll] = useState(false);
  const values = goalMetricValues(goal, data, index, today);
  const list = [...(goal.milestones ?? [])].sort((a, b) => a.due.localeCompare(b.due));
  const open = openMilestones(goal, values);
  const nextId = open[0]?.id;
  const doneCount = list.filter((ms) => milestoneDone(goal, ms, values)).length;
  const monthEnd = `${today.slice(0, 7)}-31`;
  const near = open.filter((ms) => ms.due <= monthEnd).slice(0, 2);
  const shownIds = new Set((near.length ? near : open.slice(0, 1)).map((ms) => ms.id));
  const shown = collapsible && !all ? list.filter((ms) => shownIds.has(ms.id)) : list;
  const canToggle = collapsible && shown.length < list.length;
  return (
    <>
    <ul className="space-y-0.5">
      {collapsible && !all && shown.length === 0 && <li className="py-1 text-xs text-muted">남은 체크포인트가 없어요 🎉</li>}
      {shown.map((ms) => {
        const done = milestoneDone(goal, ms, values);
        const late = !done && ms.due < today;
        return (
          <li key={ms.id}>
            <button type="button" onClick={onClick} className="flex w-full items-center gap-2 py-1 text-left text-xs">
              <span
                className={cx("grid h-4 w-4 shrink-0 place-items-center rounded-full border-2", !done && "border-line")}
                style={done ? { background: goal.color, borderColor: goal.color } : undefined}
              >
                {done && <IconCheck width={9} height={9} stroke="white" strokeWidth={3.5} />}
              </span>
              <span className="w-10 shrink-0 tabular-nums text-muted">
                {Number(ms.due.slice(5, 7))}/{Number(ms.due.slice(8))}
              </span>
              <span
                className={cx(
                  "min-w-0 flex-1 truncate",
                  done && "text-muted line-through",
                  late && "text-red-500",
                  ms.id === nextId && "font-semibold",
                )}
              >
                {milestoneName(goal, ms)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
    {(canToggle || (collapsible && all)) && (
      <button
        type="button"
        aria-expanded={all}
        onClick={() => setAll((v) => !v)}
        className="mt-1 inline-flex min-h-8 items-center gap-1 rounded-lg px-1 text-xs font-medium text-accent hover:bg-accent-soft"
      >
        {all ? "접기" : `전체 체크포인트 보기 (${doneCount}/${list.length})`}
      </button>
    )}
    </>
  );
}

/** Goal review: where the goal stands against its plan, its metrics, and this week item by item. */
export function GoalReview({ goal, onClose, onCheckin }: { goal: Goal; onClose: () => void; onCheckin?: () => void }) {
  const { data, index } = useData();
  const { openGoal, openItem } = useEditor();
  const { settings } = useSettings();
  const today = todayKey();
  const overall = goalOverall(goal, data, index, today);
  const wb = periodBounds("week", today, settings.weekStart);
  const week = goalPlan(goal.id, data.items, index, wb.start, wb.end, today).sort(
    (a, b) => a.rate - b.rate || a.item.title.localeCompare(b.item.title, "ko"),
  );
  const dday = goal.target_date ? diffDays(goal.target_date, today) : null;
  // The bar's pieces, one per 세부 목표; the legend gives each its color and share (%p).
  const segments = goalSegments(goal, data, index, today);
  const points = segmentPoints(segments);
  const legend = new Map(segments.map((s, i) => [s.id, { color: s.color, points: points[i] }]));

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
          {onCheckin && (
            <button type="button" className={btn.outline} onClick={onCheckin}>
              달성 기록
            </button>
          )}
          <button type="button" className={cx(btn.primary, "ml-auto")} onClick={onClose}>
            닫기
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <div className="flex items-baseline gap-2 text-[0.8125rem] font-semibold">
            <span className="text-2xl font-bold" style={{ color: goal.color }}>
              {pct(overall.progress)}
            </span>
            <Pace pace={overall.pace} />
            {dday !== null && <span className="ml-auto text-xs font-medium text-muted">{ddayLabel(dday)}</span>}
          </div>
          <div className="mt-1.5">
            <StackedBar segments={segments} mark={overall.expected} />
          </div>
        </div>

        <MetricRows goal={goal} today={today} onClick={onCheckin} legend={legend} />

        <div>
          <div className="mb-1.5 text-[0.8125rem] font-semibold text-muted">이번 주</div>
          {week.length === 0 ? (
            <p className="text-xs text-muted">이번 주에 해야 했던 항목이 없어요.</p>
          ) : (
            <ul className="divide-y divide-line">
              {week.map((x) => (
                <li key={x.item.id}>
                  <button
                    type="button"
                    onClick={() => openItem({ item: x.item })}
                    className="flex w-full items-center gap-1.5 py-1.5 text-left text-[0.8125rem]"
                  >
                    <span
                      className="shrink-0 rounded-md px-1.5 py-px text-[0.6562rem] font-semibold"
                      style={{ background: `${KIND_COLOR[x.item.kind]}1a`, color: KIND_COLOR[x.item.kind] }}
                    >
                      {x.item.kind === "todo" ? "할일" : "습관"}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{x.item.title}</span>
                    <span className={cx("shrink-0 text-[0.7188rem] tabular-nums", x.rate >= 1 ? "font-semibold text-emerald-500" : "text-muted")}>
                      {x.item.recurrence === "none" ? (x.done ? "완료" : "미완료") : formatProgress(x.item, x.done, x.scheduled)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {(goal.milestones ?? []).length > 0 && (
          <div>
            <div className="mb-1 text-[0.8125rem] font-semibold text-muted">체크포인트</div>
            <MilestoneList goal={goal} today={today} onClick={onCheckin ?? (() => {})} collapsible />
          </div>
        )}
      </div>
    </Modal>
  );
}
