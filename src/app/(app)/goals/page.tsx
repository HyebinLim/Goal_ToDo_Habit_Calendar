"use client";

import { useState } from "react";
import type { Goal, Item } from "@/lib/types";
import { addDays, diffDays, formatKoreanDate, todayKey } from "@/lib/date";
import { nextOccurrence, recurrenceText, ruleOccurs, type DataIndex } from "@/lib/recurrence";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { EmptyState, PageHeader, ProgressBar, btn, cx, CheckCircle } from "@/components/ui";
import { IconChevronRight, IconPlus } from "@/components/icons";

interface GoalStats {
  todos: Item[];
  habits: Item[];
  todoDone: number;
  todoTotal: number;
  rhythmDone: number;
  rhythmScheduled: number;
  progress: number;
}

function computeStats(goal: Goal, items: Item[], index: DataIndex, today: string): GoalStats {
  const linked = items.filter((i) => i.goal_ids.includes(goal.id));
  const todos = linked.filter((i) => i.kind === "todo");
  const habits = linked.filter((i) => i.kind === "habit");
  const oneOff = todos.filter((t) => t.recurrence === "none");
  const todoDone = oneOff.filter((t) => index.done.has(`${t.id}|${t.date}`)).length;
  // Recurring items (habits + repeating todos): completion over the last 7 days.
  let rhythmDone = 0;
  let rhythmScheduled = 0;
  for (const r of linked.filter((i) => i.recurrence !== "none")) {
    for (let k = 0; k < 7; k++) {
      const d = addDays(today, -k);
      if (ruleOccurs(r, d)) {
        rhythmScheduled++;
        if (index.done.has(`${r.id}|${d}`)) rhythmDone++;
      }
    }
  }
  const parts: number[] = [];
  if (oneOff.length) parts.push(todoDone / oneOff.length);
  if (rhythmScheduled) parts.push(rhythmDone / rhythmScheduled);
  const progress = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0;
  return { todos, habits, todoDone, todoTotal: oneOff.length, rhythmDone, rhythmScheduled, progress };
}

function GoalCard({ goal }: { goal: Goal }) {
  const { data, index, setDone } = useData();
  const { openGoal, openItem } = useEditor();
  const [expanded, setExpanded] = useState(false);
  const today = todayKey();
  const s = computeStats(goal, data.items, index, today);
  const dday = goal.target_date ? diffDays(goal.target_date, today) : null;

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
          {i.recurrence === "none" ? formatKoreanDate(i.date, false) : recurrenceText(i)}
        </span>
      </li>
    );
  };

  const linkedCount = s.todos.length + s.habits.length;
  return (
    <div
      className={cx("overflow-hidden rounded-2xl border-l-4 bg-surface ring-1 ring-line/70", goal.archived && "opacity-60")}
      style={{ borderLeftColor: goal.color }}
    >
      <div className="px-3.5 py-3">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => openGoal(goal)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
            <h3 className="truncate text-[15px] font-bold">{goal.title}</h3>
            {dday !== null && (
              <span
                className="shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-bold"
                style={{ background: `${goal.color}1f`, color: goal.color }}
              >
                {dday === 0 ? "D-Day" : dday > 0 ? `D-${dday}` : `D+${-dday}`}
              </span>
            )}
            {goal.archived && <span className="shrink-0 text-[11px] text-muted">보관됨</span>}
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

        {expanded && (
          <ul className="mt-2 border-t border-line pt-1.5">{ordered([...s.habits, ...s.todos]).map(itemLine)}</ul>
        )}
      </div>
    </div>
  );
}

export default function GoalsPage() {
  const { data } = useData();
  const { openGoal } = useEditor();
  const active = data.goals.filter((g) => !g.archived);
  const archived = data.goals.filter((g) => g.archived);

  return (
    <div>
      <PageHeader
        title="목표"
        subtitle={`진행 중인 목표 ${active.length}개`}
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
        <>
          <div className="grid gap-3 md:grid-cols-2">
            {active.map((g) => (
              <GoalCard key={g.id} goal={g} />
            ))}
          </div>
          {archived.length > 0 && (
            <>
              <h3 className="mt-8 mb-2 px-1 text-[13px] font-semibold text-muted">보관된 목표</h3>
              <div className="grid gap-3 md:grid-cols-2">
                {archived.map((g) => (
                  <GoalCard key={g.id} goal={g} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
