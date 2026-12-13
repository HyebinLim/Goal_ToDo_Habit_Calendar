"use client";

import { useState } from "react";
import type { Goal, Item } from "@/lib/types";
import { addDays, diffDays, formatKoreanDate, todayKey } from "@/lib/date";
import { goalPeriod } from "@/lib/goalStats";
import { GoalReview } from "@/components/GoalReview";
import { useSettings } from "@/components/providers/SettingsProvider";
import { nextOccurrence, recurrenceText, type DataIndex } from "@/lib/recurrence";
import { amountLabel, periodBounds, periodStats, type AmountTotals } from "@/components/HabitTracker";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { EmptyState, PageHeader, ProgressBar, btn, cx, CheckCircle } from "@/components/ui";
import { IconChevronRight, IconPlus } from "@/components/icons";

interface GoalStats {
  todos: Item[];
  habits: Item[];
  done: number;
  scheduled: number;
  amounts: AmountTotals;
  progress: number;
}

/**
 * Times done vs. times required across the goal's whole span: each one-off todo counts once,
 * a repeating item counts every occurrence from its start until the goal's target date
 * (or until today when the goal has none).
 */
function computeStats(goal: Goal, items: Item[], index: DataIndex, today: string): GoalStats {
  const linked = items.filter((i) => i.goal_ids.includes(goal.id));
  const end = goal.target_date ?? today;
  let done = 0;
  let scheduled = 0;
  const amounts = { cDone: 0, cSched: 0, tDone: 0, tSched: 0 };
  for (const i of linked) {
    if (i.recurrence === "none") {
      scheduled++;
      amounts.cSched++;
      if (index.done.has(`${i.id}|${i.date}`)) {
        done++;
        amounts.cDone++;
      }
    } else {
      const st = periodStats(i, index, i.date, i.end_date && i.end_date < end ? i.end_date : end, today);
      // Each time period ("주에 6시간") weighs as one 회 in the %.
      done += st.done / st.scale;
      scheduled += st.scheduled / st.scale;
      if (st.scale > 1) {
        amounts.tDone += st.done;
        amounts.tSched += st.scheduled;
      } else {
        amounts.cDone += st.done;
        amounts.cSched += st.scheduled;
      }
    }
  }
  return {
    todos: linked.filter((i) => i.kind === "todo"),
    habits: linked.filter((i) => i.kind === "habit"),
    done,
    scheduled,
    amounts,
    progress: scheduled ? done / scheduled : 0,
  };
}

/** A goal is finished when its circle is ticked (stored in the archived flag). */
const isFinished = (goal: Goal) => goal.archived;

function GoalCard({ goal, s, onReview }: { goal: Goal; s: GoalStats; onReview: () => void }) {
  const { data, index, setDone, saveGoal } = useData();
  const { settings } = useSettings();
  const { openItem } = useEditor();
  const [expanded, setExpanded] = useState(false);
  const today = todayKey();
  const finished = isFinished(goal);
  const dday = goal.target_date ? diffDays(goal.target_date, today) : null;
  // This week so far vs. last week.
  const wk = periodBounds("week", today, settings.weekStart);
  const thisWeek = goalPeriod(goal.id, data.items, index, wk.start, wk.end, today);
  const lastWeek = goalPeriod(goal.id, data.items, index, addDays(wk.start, -7), addDays(wk.start, -1), today);

  const lineDate = (i: Item) => (i.recurrence === "none" ? i.date : (nextOccurrence(i, index, today) ?? today));
  const lineDone = (i: Item) => index.done.has(`${i.id}|${lineDate(i)}`);
  const lineHandled = (i: Item) => lineDone(i) || index.failed.has(`${i.id}|${lineDate(i)}`);
  const lineTime = (i: Item) => i.start_time ?? i.reminder_time ?? "99";
  // Undone first, completed at the bottom; each half by date, then time.
  const ordered = (list: Item[]) =>
    [...list].sort(
      (a, b) =>
        Number(lineHandled(a)) - Number(lineHandled(b)) ||
        lineDate(a).localeCompare(lineDate(b)) ||
        lineTime(a).localeCompare(lineTime(b)),
    );

  const itemLine = (i: Item) => {
    const date = lineDate(i);
    const done = lineDone(i);
    return (
      <li key={i.id} className="flex items-center gap-3 py-1.5">
        <CheckCircle checked={done} color={goal.color} size={18} onChange={(v) => void setDone(i.id, date, v)} />
        <button
          type="button"
          onClick={() => openItem({ item: i })}
          className={cx("min-w-0 flex-1 truncate text-left text-sm", done && "text-muted line-through")}
        >
          {i.title}
        </button>
        <span className="shrink-0 text-[11px] text-muted">
          {i.recurrence !== "none"
            ? recurrenceText(i)
            : i.no_date && !index.done.has(`${i.id}|${i.date}`)
              ? "날짜 없음"
              : formatKoreanDate(i.date, false)}
        </span>
      </li>
    );
  };

  const linkedCount = s.todos.length + s.habits.length;
  return (
    <div
      className={cx("overflow-hidden rounded-2xl border-l-4 bg-surface ring-1 ring-line/70", finished && "opacity-60")}
      style={{ borderLeftColor: goal.color }}
    >
      <div className="px-3.5 py-3">
        <div className="flex items-center gap-2">
          <CheckCircle
            checked={finished}
            color={goal.color}
            size={20}
            label={`${goal.title} 목표 달성`}
            onChange={(v) => void saveGoal({ ...goal, archived: v })}
          />
          <button type="button" onClick={onReview} className="flex min-w-0 flex-1 items-center gap-2 text-left">
            <h3 className={cx("truncate text-[15px] font-bold", finished && "text-muted line-through")}>{goal.title}</h3>
            {dday !== null && (
              <span
                className="shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-bold"
                style={{ background: `${goal.color}1f`, color: goal.color }}
              >
                {dday === 0 ? "D-Day" : dday > 0 ? `D-${dday}` : `D+${-dday}`}
              </span>
            )}
          </button>
          <span className="shrink-0 text-base font-bold" style={{ color: goal.color }}>
            {Math.round(s.progress * 100)}%
          </span>
        </div>
        {goal.description && <p className="mt-0.5 truncate text-xs text-muted">{goal.description}</p>}

        <div className="mt-2 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <ProgressBar value={s.progress} color={goal.color} />
          </div>
          {s.scheduled > 0 && (
            <span className="shrink-0 text-[11px] text-muted">
              {amountLabel(s.amounts)}
            </span>
          )}
          {linkedCount > 0 ? (
            <button
              type="button"
              aria-expanded={expanded}
              className="-my-1 inline-flex shrink-0 items-center gap-0.5 rounded-lg px-1.5 py-1 text-xs text-muted hover:bg-surface-2 hover:text-fg"
              onClick={() => setExpanded((e) => !e)}
            >
              항목 {linkedCount}
              <IconChevronRight width={14} height={14} className={cx("transition-transform", expanded && "rotate-90")} />
            </button>
          ) : (
            <span className="shrink-0 text-xs text-muted">연결된 항목 없음</span>
          )}
        </div>

        {(thisWeek.rate !== null || lastWeek.rate !== null) && (
          <button
            type="button"
            onClick={onReview}
            className="mt-1.5 flex w-full items-center gap-1.5 text-left text-[11.5px] text-muted"
          >
            <span>
              이번 주 <b className="text-fg">{thisWeek.rate === null ? "–" : `${Math.round(thisWeek.rate * 100)}%`}</b>
            </span>
            <span>·</span>
            <span>지난주 {lastWeek.rate === null ? "–" : `${Math.round(lastWeek.rate * 100)}%`}</span>
            {thisWeek.rate !== null && lastWeek.rate !== null && Math.round((thisWeek.rate - lastWeek.rate) * 100) !== 0 && (
              <b className={thisWeek.rate > lastWeek.rate ? "text-emerald-500" : "text-red-500"}>
                {thisWeek.rate > lastWeek.rate ? "↑" : "↓"}
                {Math.abs(Math.round((thisWeek.rate - lastWeek.rate) * 100))}%p
              </b>
            )}
            <span className="ml-auto inline-flex items-center">
              리뷰 <IconChevronRight width={13} height={13} />
            </span>
          </button>
        )}

        {expanded && (
          <ul className="mt-2 border-t border-line pt-1.5">{ordered([...s.habits, ...s.todos]).map(itemLine)}</ul>
        )}
      </div>
    </div>
  );
}

export default function GoalsPage() {
  const { data, index } = useData();
  const { openGoal } = useEditor();
  const [review, setReview] = useState<Goal | null>(null);
  const today = todayKey();
  // Finished goals sink to the bottom of the same list.
  const cards = data.goals
    .map((g, n) => ({ g, n, s: computeStats(g, data.items, index, today) }))
    .map((c) => ({ ...c, finished: isFinished(c.g) }))
    .sort((a, b) => Number(a.finished) - Number(b.finished) || a.n - b.n);
  const activeCount = cards.filter((c) => !c.finished).length;

  return (
    <div>
      <PageHeader
        title="목표"
        subtitle={`진행 중인 목표 ${activeCount}개`}
        right={
          <button type="button" className={cx(btn.primary, "hidden md:inline-flex")} onClick={() => openGoal()}>
            <IconPlus width={16} height={16} /> 새 목표
          </button>
        }
      />
      {data.goals.length === 0 ? (
        <EmptyState
          title="첫 목표를 만들어 보세요"
          body="목표에 할 일과 습관을 연결하면 진행 상황을 한눈에 볼 수 있어요."
          action={
            <button type="button" className={btn.primary} onClick={() => openGoal()}>
              목표 만들기
            </button>
          }
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {cards.map((c) => (
            <GoalCard key={c.g.id} goal={c.g} s={c.s} onReview={() => setReview(c.g)} />
          ))}
        </div>
      )}
      {review && <GoalReview key={review.id} goal={data.goals.find((g) => g.id === review.id) ?? review} onClose={() => setReview(null)} />}
    </div>
  );
}
