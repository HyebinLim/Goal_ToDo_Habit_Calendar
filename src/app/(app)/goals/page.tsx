"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { GoalCheckin, checkinGoals } from "@/components/GoalCheckin";
import { fmtNum, goalMetricValues, metricProgress, openMilestones, withUnit } from "@/lib/goalPlan";
import type { Goal, Item } from "@/lib/types";
import { diffDays, formatKoreanDate, todayKey } from "@/lib/date";
import { PREV_NAME, goalPeriod, periodLabel, shiftPeriod } from "@/lib/goalStats";
import { QUOTES, quoteIndexFor } from "@/lib/quotes";
import { Delta, GoalReview, pct } from "@/components/GoalReview";
import { useSettings } from "@/components/providers/SettingsProvider";
import { nextOccurrence, recurrenceText, type DataIndex } from "@/lib/recurrence";
import { amountLabel, periodBounds, periodStats, type AmountTotals, type TrackRange } from "@/components/HabitTracker";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { EmptyState, PageHeader, ProgressBar, Segmented, btn, cx, CheckCircle } from "@/components/ui";
import { IconChevronLeft, IconChevronRight, IconPlus } from "@/components/icons";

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

function GoalCard({
  goal,
  s,
  range,
  anchor,
  onReview,
  onCheckin,
}: {
  goal: Goal;
  s: GoalStats;
  range: TrackRange;
  anchor: string;
  onReview: () => void;
  onCheckin: () => void;
}) {
  const { data, index, setDone, saveGoal } = useData();
  const { settings } = useSettings();
  const { openItem } = useEditor();
  const [expanded, setExpanded] = useState(false);
  const today = todayKey();
  const finished = isFinished(goal);
  const dday = goal.target_date ? diffDays(goal.target_date, today) : null;
  // The selected period (so far) vs. the one before it.
  const ws = settings.weekStart;
  const bounds = periodBounds(range, anchor, ws);
  const isCurrent = bounds.start <= today && today <= bounds.end;
  const now = goalPeriod(goal.id, data.items, index, bounds.start, bounds.end, today);
  const pb = periodBounds(range, shiftPeriod(range, anchor, ws, -1), ws);
  const prev = goalPeriod(goal.id, data.items, index, pb.start, pb.end, today);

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
          <span className="flex shrink-0 items-baseline gap-1.5">
            <span className="text-base font-bold" style={{ color: goal.color }}>
              {pct(now.rate)}
            </span>
            <span className="text-[11.5px] font-semibold">
              <Delta now={now.rate} prev={prev.rate} />
            </span>
          </span>
        </div>
        {goal.description && <p className="mt-0.5 truncate text-xs text-muted">{goal.description}</p>}
        <PlanLines goal={goal} today={today} onClick={onCheckin} />

        <div className="mt-2 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <ProgressBar value={now.rate ?? 0} color={goal.color} />
          </div>
          {now.scheduled > 0 && <span className="shrink-0 text-[11px] text-muted">{amountLabel(now.amounts)}</span>}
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

        <button type="button" onClick={onReview} className="mt-1.5 flex w-full items-center gap-1.5 text-left text-[11.5px] text-muted">
          <span>
            {isCurrent ? PREV_NAME[range] : "이전"} {pct(prev.rate)}
          </span>
          {s.scheduled > 0 && (
            <>
              <span>·</span>
              <span className="truncate">전체 기간 {Math.round(s.progress * 100)}%</span>
            </>
          )}
          <span className="ml-auto inline-flex shrink-0 items-center">
            리뷰 <IconChevronRight width={13} height={13} />
          </span>
        </button>

        {expanded && (
          <ul className="mt-2 border-t border-line pt-1.5">{ordered([...s.habits, ...s.todos]).map(itemLine)}</ul>
        )}
      </div>
    </div>
  );
}

/** Each metric and the next 중간 목표, under the goal's title. */
function PlanLines({ goal, today, onClick }: { goal: Goal; today: string; onClick: () => void }) {
  const { data, index } = useData();
  const metrics = goal.metrics ?? [];
  const values = goalMetricValues(goal, data, index, today);
  const next = openMilestones(goal, values)[0];
  if (!metrics.length && !next) return null;
  return (
    <button type="button" onClick={onClick} className="mt-2 block w-full space-y-1 rounded-xl bg-surface-2/60 px-2.5 py-2 text-left">
      {metrics.map((m) => {
        const v = values.get(m.id) ?? null;
        return (
          <div key={m.id} className="flex items-center gap-2 text-xs">
            <span className="w-[38%] min-w-0 shrink-0 truncate font-semibold">{m.label}</span>
            <div className="min-w-0 flex-1">
              <ProgressBar value={metricProgress(m, v) ?? 0} color={goal.color} />
            </div>
            <span className="shrink-0 tabular-nums">
              <b style={{ color: goal.color }}>{v != null ? fmtNum(v) : "–"}</b>
              <span className="text-muted">
                {m.kind === "manual" ? ` → ${withUnit(m.target, m.unit)}` : ` / ${withUnit(m.target, m.unit)}`}
              </span>
            </span>
          </div>
        );
      })}
      {next && (
        <div className={cx("flex items-center gap-1.5 text-xs", next.due < today ? "text-red-500" : "text-muted")}>
          <span className="shrink-0 font-semibold">{next.due < today ? "지남" : "다음"}</span>
          <span className="min-w-0 truncate">{next.title}</span>
          <span className="ml-auto shrink-0">{formatKoreanDate(next.due, false)}</span>
        </div>
      )}
    </button>
  );
}

export default function GoalsPage() {
  const { data, index } = useData();
  const { openGoal } = useEditor();
  const { settings } = useSettings();
  const ws = settings.weekStart;
  const [review, setReview] = useState<Goal | null>(null);
  // 목표 점검: all goals, or one (from its card); opened by the check-in push with ?checkin=1.
  const [checkin, setCheckin] = useState<{ only?: string } | null>(null);
  const params = useSearchParams();
  const router = useRouter();
  useEffect(() => {
    if (params.get("checkin") !== "1") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opened once from the URL
    setCheckin({});
    router.replace("/goals");
  }, [params, router]);
  const today = todayKey();
  const [range, setRange] = useState<TrackRange>("week");
  const [anchor, setAnchor] = useState(today);
  const bounds = periodBounds(range, anchor, ws);
  const isCurrent = bounds.start <= today && today <= bounds.end;
  // Everything linked to a goal still in progress, this period vs. the one before.
  // The average of each goal's own rate, so every goal weighs the same however many items it has.
  const active = data.goals.filter((g) => !isFinished(g));
  const average = (start: string, end: string) => {
    const rates = active
      .map((g) => goalPeriod(g.id, data.items, index, start, end, today).rate)
      .filter((r): r is number => r !== null);
    return { rate: rates.length ? rates.reduce((a, r) => a + r, 0) / rates.length : null, goals: rates.length };
  };
  const overall = average(bounds.start, bounds.end);
  const pb = periodBounds(range, shiftPeriod(range, anchor, ws, -1), ws);
  const overallPrev = average(pb.start, pb.end);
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
          <div className="flex gap-2">
            {checkinGoals(data, index).length > 0 && (
              <button type="button" className={btn.outline} onClick={() => setCheckin({})}>
                점검
              </button>
            )}
            <button type="button" className={cx(btn.primary, "hidden md:inline-flex")} onClick={() => openGoal()}>
              <IconPlus width={16} height={16} /> 새 목표
            </button>
          </div>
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
        <Quote today={today} />
        <div className="mb-4 rounded-2xl bg-surface px-3 py-3 ring-1 ring-line/70">
          <div className="flex items-center justify-between gap-1">
            <Segmented<TrackRange>
              size="sm"
              value={range}
              onChange={(v) => {
                setRange(v);
                setAnchor(today);
              }}
              options={[
                { value: "week", label: "주간" },
                { value: "month", label: "월간" },
                { value: "year", label: "연간" },
              ]}
            />
            <div className="flex min-w-0 items-center">
              <button
                type="button"
                aria-label="이전 기간"
                className={cx(btn.ghost, "px-1 py-1.5")}
                onClick={() => setAnchor(shiftPeriod(range, anchor, ws, -1))}
              >
                <IconChevronLeft width={18} height={18} />
              </button>
              <button
                type="button"
                aria-label={isCurrent ? undefined : "오늘로"}
                disabled={isCurrent}
                onClick={() => setAnchor(today)}
                className={cx("text-center text-[13px] font-semibold whitespace-nowrap tabular-nums", !isCurrent && "text-accent")}
              >
                {periodLabel(range, bounds.start, today, ws).replace(/주차$/, "주")}
              </button>
              <button
                type="button"
                aria-label="다음 기간"
                className={cx(btn.ghost, "px-1 py-1.5")}
                disabled={isCurrent}
                onClick={() => setAnchor(shiftPeriod(range, anchor, ws, 1))}
              >
                <IconChevronRight width={18} height={18} className={cx(isCurrent && "opacity-30")} />
              </button>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <ProgressBar value={overall.rate ?? 0} />
            </div>
            <span className="flex shrink-0 items-baseline gap-1.5">
              <b className="text-sm text-accent">{pct(overall.rate)}</b>
              <span className="text-[11.5px] font-semibold">
                <Delta now={overall.rate} prev={overallPrev.rate} />
              </span>
            </span>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {cards.map((c) => (
            <GoalCard key={c.g.id} goal={c.g} s={c.s} range={range} anchor={anchor} onReview={() => setReview(c.g)} onCheckin={() => setCheckin({ only: c.g.id })} />
          ))}
        </div>
        </>
      )}
      {checkin && <GoalCheckin only={checkin.only} onClose={() => setCheckin(null)} />}
      {review && (
        <GoalReview
          key={review.id}
          goal={data.goals.find((g) => g.id === review.id) ?? review}
          initialRange={range}
          initialAnchor={anchor}
          onClose={() => setReview(null)}
        />
      )}
    </div>
  );
}

/** One line a day above the progress card; tap for another. */
function Quote({ today }: { today: string }) {
  const [n, setN] = useState(() => quoteIndexFor(today));
  return (
    <button
      type="button"
      aria-label="다른 문장 보기"
      onClick={() => setN((i) => (i + 1) % QUOTES.length)}
      className="mb-3 block w-full px-1 text-left text-[15px] font-semibold italic text-fg/80"
    >
      “{QUOTES[n]}”
    </button>
  );
}
