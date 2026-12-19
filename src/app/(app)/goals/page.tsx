"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { GoalCheckin, checkinGoals } from "@/components/GoalCheckin";
import { goalMetricValues, milestoneDone, openMilestones } from "@/lib/goalPlan";
import type { Goal } from "@/lib/types";
import { diffDays, todayKey } from "@/lib/date";
import { goalOverall, goalPeriod, periodLabel, shiftPeriod } from "@/lib/goalStats";
import { QUOTES, quoteIndexFor } from "@/lib/quotes";
import { Delta, GoalReview, MetricRows, Pace, ddayLabel, pct } from "@/components/GoalReview";
import { useSettings } from "@/components/providers/SettingsProvider";
import { periodBounds, type TrackRange } from "@/components/HabitTracker";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { EmptyState, PageHeader, ProgressBar, Segmented, btn, cx, CheckCircle } from "@/components/ui";
import { IconCheck, IconChevronLeft, IconChevronRight, IconPlus } from "@/components/icons";

/** A goal is finished when its circle is ticked (stored in the archived flag). */
const isFinished = (goal: Goal) => goal.archived;

function GoalCard({ goal, onReview, onCheckin }: { goal: Goal; onReview: () => void; onCheckin: () => void }) {
  const { data, index, saveGoal } = useData();
  const today = todayKey();
  const [showMs, setShowMs] = useState(false);
  const nextMs = openMilestones(goal, goalMetricValues(goal, data, index, today))[0];
  const finished = isFinished(goal);
  const dday = goal.target_date ? diffDays(goal.target_date, today) : null;
  // Where the goal stands overall, against how far through its span it should be.
  const overall = goalOverall(goal, data, index, today);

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
                {ddayLabel(dday)}
              </span>
            )}
          </button>
          <span className="flex shrink-0 items-baseline gap-1.5">
            <span className="text-base font-bold" style={{ color: goal.color }}>
              {pct(overall.progress)}
            </span>
            {!finished && (
              <span className="text-[11.5px] font-semibold">
                <Pace pace={overall.pace} short />
              </span>
            )}
          </span>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <ProgressBar value={overall.progress ?? 0} color={goal.color} mark={finished ? null : overall.expected} />
          </div>
          {(goal.milestones ?? []).length > 0 && (
            <button
              type="button"
              aria-expanded={showMs}
              onClick={() => setShowMs((v) => !v)}
              className={cx(
                "-my-1 inline-flex max-w-[55%] shrink-0 items-center gap-0.5 rounded-lg px-1.5 py-1 text-[11.5px] hover:bg-surface-2",
                nextMs && nextMs.due < today ? "font-semibold text-red-500" : "text-muted",
              )}
            >
              <span className="truncate">
                {nextMs ? `${Number(nextMs.due.slice(5, 7))}/${Number(nextMs.due.slice(8))} ${nextMs.title}` : "중간 목표"}
              </span>
              <IconChevronRight width={14} height={14} className={cx("shrink-0 transition-transform", showMs && "rotate-90")} />
            </button>
          )}
        </div>

        <MetricRows goal={goal} today={today} onClick={onCheckin} />
        {showMs && <MilestoneList goal={goal} today={today} onClick={onCheckin} />}

      </div>
    </div>
  );
}

/** All of the goal's 중간 목표 by date: reached ones ticked, missed ones red, the next one bold. */
function MilestoneList({ goal, today, onClick }: { goal: Goal; today: string; onClick: () => void }) {
  const { data, index } = useData();
  const values = goalMetricValues(goal, data, index, today);
  const list = [...(goal.milestones ?? [])].sort((a, b) => a.due.localeCompare(b.due));
  const nextId = openMilestones(goal, values)[0]?.id;
  return (
    <ul className="mt-2 space-y-0.5 border-t border-line pt-1.5">
      {list.map((ms) => {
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
                {ms.title}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function GoalsPage() {
  const { data, index } = useData();
  const { openGoal } = useEditor();
  const { settings } = useSettings();
  const ws = settings.weekStart;
  const [review, setReview] = useState<Goal | null>(null);
  const reorder = useGoalDrag();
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
    .map((g, n) => ({ g, n }))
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
            <div
              key={c.g.id}
              data-goal={c.finished ? undefined : c.g.id}
              className={cx(
                "select-none [-webkit-touch-callout:none]",
                reorder.drag?.id === c.g.id && "relative z-20 scale-[1.02] rounded-2xl shadow-xl",
              )}
              style={{
                ...(reorder.drag?.id === c.g.id ? { transform: `translate(${reorder.drag.dx}px, ${reorder.drag.dy}px)` } : {}),
                ...(reorder.marker(c.g.id) ? { boxShadow: reorder.marker(c.g.id) } : {}),
                borderRadius: "1rem",
              }}
              onPointerDown={c.finished ? undefined : (e) => reorder.start(e, c.g.id)}
              onClickCapture={reorder.swallowClick}
              onContextMenu={(e) => e.preventDefault()}
            >
              <GoalCard goal={c.g} onReview={() => setReview(c.g)} onCheckin={() => setCheckin({ only: c.g.id })} />
            </div>
          ))}
        </div>
        </>
      )}
      {checkin && <GoalCheckin only={checkin.only} onClose={() => setCheckin(null)} />}
      {review && (
        <GoalReview
          key={review.id}
          goal={data.goals.find((g) => g.id === review.id) ?? review}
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

const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE = 8;

/**
 * 순서 바꾸기: press and hold a goal in progress (≈0.45s), then drag it up or down and let go.
 * The held card follows the finger; a line shows where it will land.
 */
function useGoalDrag() {
  const { data, reorderGoals } = useData();
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; before: string | null; after: string | null } | null>(null);
  const justDragged = useRef(false);

  function start(e: React.PointerEvent<HTMLDivElement>, id: string) {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const sy0 = window.scrollY;
    let held = false;
    let ended = false;
    let last = { x: x0, y: y0 };
    // The other goals in progress, in page coordinates, taken when the hold completes.
    let others: { id: string; top: number; bottom: number; cx: number }[] = [];
    let insertAt = -1;

    const timer = window.setTimeout(() => {
      held = true;
      navigator.vibrate?.(15);
      const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-goal]"));
      others = nodes
        .filter((n) => n.dataset.goal !== id)
        .map((n) => {
          const r = n.getBoundingClientRect();
          return { id: n.dataset.goal!, top: r.top + window.scrollY, bottom: r.bottom + window.scrollY, cx: r.left + r.width / 2 };
        });
      place();
    }, LONG_PRESS_MS);
    const noScroll = (ev: TouchEvent) => {
      if (held) ev.preventDefault();
    };
    window.addEventListener("touchmove", noScroll, { passive: false });

    // Where it lands: before the first card that the finger is above (or left of, on the same row).
    const place = () => {
      const px = last.x;
      const py = last.y + window.scrollY;
      insertAt = others.findIndex((o) => py < (o.top + o.bottom) / 2 || (py <= o.bottom && px < o.cx));
      if (insertAt === -1) insertAt = others.length;
      setDrag({
        id,
        dx: 0,
        dy: last.y - y0 + (window.scrollY - sy0),
        before: others[insertAt]?.id ?? null,
        after: insertAt === others.length ? (others[others.length - 1]?.id ?? null) : null,
      });
    };
    // Near the top / bottom of the screen, scroll so far-away goals can be reached.
    let raf = 0;
    const autoScroll = () => {
      raf = 0;
      if (ended || !held) return;
      const edge = 80;
      const v = last.y < edge ? -Math.ceil((edge - last.y) / 4) : window.innerHeight - last.y < edge ? Math.ceil((edge - (window.innerHeight - last.y)) / 4) : 0;
      if (!v) return;
      const before = window.scrollY;
      window.scrollBy(0, v);
      if (window.scrollY !== before) place();
      raf = requestAnimationFrame(autoScroll);
    };
    const onMove = (ev: PointerEvent) => {
      if (ended) return;
      last = { x: ev.clientX, y: ev.clientY };
      if (!held) {
        // Moving before the hold completes is a scroll: no drag.
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > MOVE_TOLERANCE) finish(false);
        return;
      }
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
      if (!held) return;
      // The tap that ends a drag must not open the card.
      justDragged.current = true;
      window.setTimeout(() => (justDragged.current = false), 400);
      if (!commit || insertAt < 0) return;
      const ids = others.map((o) => o.id);
      ids.splice(insertAt, 0, id);
      const before = data.goals.filter((g) => !g.archived).map((g) => g.id);
      if (ids.join() !== before.join()) void reorderGoals(ids);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  }

  const line = "var(--accent)";
  return {
    drag,
    start,
    /** The landing line: above the card it will go before, or under the last one. */
    marker: (id: string) =>
      !drag || drag.id === id ? undefined : drag.before === id ? `0 -6px 0 -3px ${line}` : drag.after === id ? `0 6px 0 -3px ${line}` : undefined,
    swallowClick: (e: React.MouseEvent) => {
      if (!justDragged.current) return;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
