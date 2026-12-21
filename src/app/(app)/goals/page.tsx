"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { GoalCheckin, checkinGoals } from "@/components/GoalCheckin";
import type { Goal } from "@/lib/types";
import { diffDays, todayKey } from "@/lib/date";
import { BEHIND, NOW_NAME, goalOverall, goalPeriod, periodLabel, shiftPeriod } from "@/lib/goalStats";
import { QUOTES, quoteIndexFor } from "@/lib/quotes";
import { Delta, GoalReview, Pace, ddayLabel, pct } from "@/components/GoalReview";
import { useSettings } from "@/components/providers/SettingsProvider";
import { periodBounds, type TrackRange } from "@/components/HabitTracker";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { EmptyState, PageHeader, ProgressBar, btn, cx, CheckCircle } from "@/components/ui";
import { IconPlus } from "@/components/icons";

/** A goal is finished when its circle is ticked (stored in the archived flag). */
const isFinished = (goal: Goal) => goal.archived;

const RANGES: TrackRange[] = ["week", "month", "quarter", "year"];

/** 이번 주 · 이번 달 · 이번 분기 · 올해, one card each, swiped sideways. */
function PeriodCards({ today }: { today: string }) {
  const { data, index } = useData();
  const { settings } = useSettings();
  const ws = settings.weekStart;
  const ref = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  // The average of each goal's own rate, so every goal weighs the same however many items it has.
  const active = data.goals.filter((g) => !isFinished(g));
  const average = (start: string, end: string) => {
    const rates = active
      .map((g) => goalPeriod(g.id, data.items, index, start, end, today).rate)
      .filter((r): r is number => r !== null);
    return rates.length ? rates.reduce((a, r) => a + r, 0) / rates.length : null;
  };
  const go = (n: number) => ref.current?.scrollTo({ left: n * ref.current.clientWidth, behavior: "smooth" });

  return (
    <div className="mb-2.5">
      <div
        ref={ref}
        onScroll={(e) => setPage(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
      >
        {RANGES.map((r) => {
          const b = periodBounds(r, today, ws);
          const p = periodBounds(r, shiftPeriod(r, today, ws, -1), ws);
          const now = average(b.start, b.end);
          return (
            <div key={r} className="w-full shrink-0 snap-center">
              <div className="mx-px rounded-2xl bg-surface px-4 py-3 ring-1 ring-line/70">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[13px] font-semibold">{NOW_NAME[r]}</span>
                  <span className="text-xs text-muted tabular-nums">{periodLabel(r, b.start, today, ws).replace(/주차$/, "주")}</span>
                </div>
                <div className="mt-2 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <ProgressBar value={now ?? 0} />
                  </div>
                  <span className="flex shrink-0 items-baseline gap-1.5">
                    <b className="text-sm text-accent">{pct(now)}</b>
                    <span className="text-[11.5px] font-semibold">
                      <Delta now={now} prev={average(p.start, p.end)} />
                    </span>
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-center gap-1.5">
        {RANGES.map((r, n) => (
          <button
            key={r}
            type="button"
            aria-label={NOW_NAME[r]}
            onClick={() => go(n)}
            className={cx("h-1.5 rounded-full transition-all", page === n ? "w-4 bg-accent" : "w-1.5 bg-line")}
          />
        ))}
      </div>
    </div>
  );
}

/** 순항 / 뒤처짐 and the goal whose date is nearest. */
function GoalSummary({ today, onReview }: { today: string; onReview: (g: Goal) => void }) {
  const { data, index } = useData();
  const active = data.goals.filter((g) => !isFinished(g));
  const paced = active
    .map((g) => ({ g, pace: goalOverall(g, data, index, today).pace }))
    .filter((x): x is { g: Goal; pace: number } => x.pace !== null);
  const behind = paced.filter((x) => x.pace < BEHIND).sort((a, b) => a.pace - b.pace);
  const nearest = active
    .filter((g) => g.target_date && g.target_date >= today)
    .sort((a, b) => a.target_date!.localeCompare(b.target_date!))[0];
  if (!paced.length && !nearest) return null;
  return (
    <div className="mb-4 space-y-1 rounded-2xl bg-surface px-4 py-2.5 text-[12.5px] ring-1 ring-line/70">
      {paced.length > 0 && (
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 font-semibold">🎯 순항 {paced.length - behind.length}</span>
          {behind.length > 0 && (
            <>
              <span className="shrink-0 text-muted">·</span>
              <span className="shrink-0 font-semibold text-red-500">⚠️ 뒤처짐 {behind.length}</span>
              <span className="min-w-0 truncate">
                {behind.map((x, n) => (
                  <button key={x.g.id} type="button" className="text-red-500 hover:underline" onClick={() => onReview(x.g)}>
                    {n > 0 && ", "}
                    {x.g.title}
                  </button>
                ))}
              </span>
            </>
          )}
        </div>
      )}
      {nearest && (
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 text-muted">가장 가까운 목표</span>
          <button
            type="button"
            className="min-w-0 truncate font-semibold hover:underline"
            style={{ color: nearest.color }}
            onClick={() => onReview(nearest)}
          >
            {nearest.title}
          </button>
          <span className="shrink-0 font-semibold tabular-nums">{ddayLabel(diffDays(nearest.target_date!, today))}</span>
        </div>
      )}
    </div>
  );
}

/** A small tile: name, D-day, how far along and whether that is on plan. Tap for the review. */
function GoalCard({ goal, onReview }: { goal: Goal; onReview: () => void }) {
  const { data, index, saveGoal } = useData();
  const today = todayKey();
  const finished = isFinished(goal);
  const dday = goal.target_date ? diffDays(goal.target_date, today) : null;
  // Where the goal stands overall, against how far through its span it should be.
  const overall = goalOverall(goal, data, index, today);

  return (
    <div
      className={cx("h-full overflow-hidden rounded-2xl border-t-4 bg-surface ring-1 ring-line/70", finished && "opacity-60")}
      style={{ borderTopColor: goal.color }}
    >
      <div className="flex h-full flex-col px-3 pt-2.5 pb-3">
        <div className="flex items-start gap-1.5">
          <span className="mt-px">
            <CheckCircle
              checked={finished}
              color={goal.color}
              size={18}
              label={`${goal.title} 목표 달성`}
              onChange={(v) => void saveGoal({ ...goal, archived: v })}
            />
          </span>
          <button
            type="button"
            onClick={onReview}
            className={cx("line-clamp-2 min-w-0 flex-1 text-left text-[14px] leading-snug font-bold", finished && "text-muted line-through")}
          >
            {goal.title}
          </button>
        </div>
        <button type="button" onClick={onReview} className="mt-auto block w-full pt-2 text-left">
          <div className="flex items-end justify-between gap-1">
            <span className="text-xl leading-none font-bold" style={{ color: goal.color }}>
              {pct(overall.progress)}
            </span>
            {dday !== null && (
              <span
                className="shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-bold"
                style={{ background: `${goal.color}1f`, color: goal.color }}
              >
                {ddayLabel(dday)}
              </span>
            )}
          </div>
          <div className="mt-2">
            <ProgressBar value={overall.progress ?? 0} color={goal.color} mark={finished ? null : overall.expected} />
          </div>
          <div className="mt-1.5 h-4 text-[11.5px] font-semibold">{!finished && <Pace pace={overall.pace} />}</div>
        </button>
      </div>
    </div>
  );
}

export default function GoalsPage() {
  const { data, index } = useData();
  const { openGoal } = useEditor();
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
        <PeriodCards today={today} />
        <GoalSummary today={today} onReview={setReview} />
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 md:gap-3 xl:grid-cols-4">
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
              <GoalCard goal={c.g} onReview={() => setReview(c.g)} />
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
          onCheckin={() => {
            setReview(null);
            setCheckin({ only: review.id });
          }}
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
