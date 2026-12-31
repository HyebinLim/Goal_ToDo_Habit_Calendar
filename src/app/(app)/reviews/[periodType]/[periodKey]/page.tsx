"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { todayKey } from "@/lib/date";
import { getSupabase } from "@/lib/supabase/client";
import { loadReview, saveReview } from "@/lib/reviewStore";
import {
  REVIEW_NAME,
  REVIEW_TYPES,
  buildReviewSnapshot,
  renderReviewInsights,
  reviewBounds,
  reviewLabel,
  reviewUrl,
  shiftReviewKey,
  type ReviewType,
  type Suggestion,
} from "@/lib/review";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { useSettings } from "@/components/providers/SettingsProvider";
import { EmptyState, PageHeader, btn, cx } from "@/components/ui";
import { IconChevronLeft, IconChevronRight } from "@/components/icons";

const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);
const PREV: Record<ReviewType, string> = { weekly: "지난주", monthly: "지난달", quarterly: "지난 분기", yearly: "작년" };

function Delta({ pp }: { pp: number | null }) {
  if (pp === null) return null;
  return (
    <span className={cx("text-xs font-semibold tabular-nums", pp > 0 ? "text-emerald-600" : pp < 0 ? "text-red-500" : "text-muted")}>
      {pp > 0 ? "▲" : pp < 0 ? "▼" : "±"}
      {Math.abs(pp)}%p
    </span>
  );
}

const card = "rounded-2xl border border-line bg-surface p-4";

/**
 * Names in a row, "A • B • C", filling up to `lines` lines; what doesn't fit is counted at the
 * end ("외 N개"). Measured in place, so it fits whatever the screen width.
 */
function InlineList({ names, more = 0, lines = 3 }: { names: string[]; more?: number; lines?: number }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [shown, setShown] = useState(names.length);
  const [width, setWidth] = useState(0);
  // Back to all of them when the names or the width change; the effect below trims again.
  const [seen, setSeen] = useState({ names, width });
  if (seen.names !== names || seen.width !== width) {
    setSeen({ names, width });
    setShown(names.length);
  }
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const lineH = parseFloat(getComputedStyle(el).lineHeight) || 20;
    if (el.scrollHeight > lineH * lines + 2 && shown > 1) setShown((n) => n - 1);
  }, [shown, lines]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rest = names.length - shown + more;
  return (
    <p ref={ref} className="leading-relaxed">
      {names.slice(0, shown).join(" • ")}
      {rest > 0 && <span className="whitespace-nowrap text-muted"> 외 {rest}개</span>}
    </p>
  );
}

/** One period's review: numbers, what went well or got stuck, and what to change next. */
export default function ReviewPage() {
  const params = useParams<{ periodType: string; periodKey: string }>();
  const router = useRouter();
  const type = params.periodType as ReviewType;
  const key = decodeURIComponent(params.periodKey ?? "");
  const valid = REVIEW_TYPES.includes(type) && reviewBounds(type, key) !== null;
  const { data, index, ready, user } = useData();
  const { openItem } = useEditor();
  const { settings } = useSettings();
  const today = todayKey();

  const ended = valid && reviewBounds(type, key)!.end < today;
  const sb = user && !user.demo ? getSupabase() : null;

  // An ended period shows its saved copy (the record); a period still going is counted live.
  const [stored, setStored] = useState<{ tag: string; value: Awaited<ReturnType<typeof loadReview>> } | null>(null);
  const tag = `${type}|${key}`;
  useEffect(() => {
    if (!ready || !ended || !sb) return;
    let off = false;
    void loadReview(sb, type, key).then((value) => {
      if (!off) setStored({ tag, value });
    });
    return () => {
      off = true;
    };
  }, [ready, ended, sb, type, key, tag]);
  const storedValue = stored?.tag === tag ? stored.value : undefined;
  const waiting = ended && !!sb && stored?.tag !== tag;

  const live = useMemo(
    () => (valid && !waiting && !storedValue ? buildReviewSnapshot(data, type, key, today, settings.weekStart) : null),
    [valid, waiting, storedValue, data, type, key, today, settings.weekStart],
  );
  const liveInsights = useMemo(() => (live ? renderReviewInsights(live, today) : null), [live, today]);
  const snapshot = storedValue?.snapshot ?? live;
  // Always written from the snapshot, so earlier reviews show in the current layout too.
  const insights = useMemo(
    () => (storedValue?.snapshot ? renderReviewInsights(storedValue.snapshot, today) : liveInsights),
    [storedValue, today, liveInsights],
  );

  // Save the live count: replaced while the period goes on; once ended, kept if one is there.
  const saved = useRef("");
  useEffect(() => {
    if (!ready || !live || !liveInsights || !sb || !user || live.start > today) return;
    if (saved.current === tag) return;
    saved.current = tag;
    void saveReview(sb, user.id, live, liveInsights, { ended });
  }, [ready, live, liveInsights, sb, user, tag, today, ended]);

  if (valid && waiting) return <div className="h-40" />;

  if (!valid || !snapshot || !insights) {
    return (
      <div>
        <PageHeader title="회고" />
        <EmptyState title="찾을 수 없는 기간이에요" action={<Link href="/reviews" className={btn.outline}>회고 목록</Link>} />
      </div>
    );
  }

  const prevKey = shiftReviewKey(type, key, -1);
  const nextKey = shiftReviewKey(type, key, 1);
  const hasNext = reviewBounds(type, nextKey)!.start <= today;
  const ups = snapshot.goals.filter((g) => g.change !== null && g.change > 0.005).sort((a, b) => b.change! - a.change!).slice(0, 2);
  const downs = snapshot.goals.filter((g) => g.change !== null && g.change < -0.005).sort((a, b) => a.change! - b.change!).slice(0, 2);
  const item = (id: string) => data.items.find((i) => i.id === id);
  /** A todo suggestion still applies: the todo is still undone on the day it was waiting. */
  const stillWaiting = (s: Suggestion) => {
    if (s.kind !== "todo") return true;
    const it = item(s.itemId);
    if (!it || index.done.has(`${it.id}|${s.date}`)) return false;
    return it.recurrence === "none"
      ? it.date === s.date
      : data.overrides.some((o) => o.item_id === it.id && o.from_date === s.origin && o.to_date === s.date);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={`${REVIEW_NAME[type]} 회고`}
        subtitle={<Link href="/reviews" className="hover:underline">← 회고 목록</Link>}
        right={
          <div className="flex items-center">
            <button type="button" aria-label="이전 기간" className={cx(btn.ghost, "px-2")} onClick={() => router.push(reviewUrl(type, prevKey))}>
              <IconChevronLeft />
            </button>
            <span className="px-1 text-sm font-medium tabular-nums">{reviewLabel(type, key)}</span>
            <button type="button" aria-label="다음 기간" disabled={!hasNext} className={cx(btn.ghost, "px-2", !hasNext && "opacity-30")} onClick={() => router.push(reviewUrl(type, nextKey))}>
              <IconChevronRight />
            </button>
          </div>
        }
      />

      {snapshot.empty ? (
        <EmptyState title="아직 집계할 기록이 없어요" body="이 기간에 예정된 할 일이나 습관이 생기면 여기에 정리돼요." />
      ) : (
        <>
          {/* ① 숫자 요약 */}
          <section className={cx(card, "!py-3")}>
            <div className="grid grid-cols-2 divide-x divide-line">
              {[
                { label: "습관", rate: snapshot.habit.rate, delta: snapshot.delta.habit, sub: `${snapshot.habit.done}/${snapshot.habit.scheduled}`, color: "#10b981" },
                { label: "할일", rate: snapshot.todo.rate, delta: snapshot.delta.todo, sub: `${snapshot.todo.done}/${snapshot.todo.total}`, color: "#6366f1" },
              ].map((n, k) => (
                <div key={n.label} className={cx("min-w-0", k === 0 ? "pr-3" : "pl-3")}>
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="text-xs font-medium text-muted">{n.label}</span>
                    <span className="text-[0.6875rem] text-muted tabular-nums">{n.sub}</span>
                  </div>
                  <div className="flex h-8 items-center justify-between gap-1">
                    <span className="text-xl font-bold leading-tight tabular-nums">{pct(n.rate)}</span>
                    {n.delta !== null && (
                      <span className="flex flex-col items-end whitespace-nowrap text-[0.6875rem] leading-tight">
                        <Delta pp={n.delta} />
                        <span className="text-[0.625rem] text-muted">{PREV[type]} 대비</span>
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full" style={{ width: `${Math.round((n.rate ?? 0) * 100)}%`, background: n.color }} />
                  </div>
                </div>
              ))}
            </div>
            {(ups.length > 0 || downs.length > 0) && (
              <div className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
                <div className="text-xs text-muted">목표 계획 대비 변화</div>
                {[...ups, ...downs].map((g) => (
                  <div key={g.id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">{g.title}</span>
                    <span className="shrink-0 text-xs text-muted tabular-nums">
                      <Delta pp={Math.round(g.change! * 100)} />
                      {g.paceEnd !== null && ` · 지금 ${g.paceEnd >= 0 ? "+" : "−"}${Math.abs(Math.round(g.paceEnd * 100))}%p`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* ② 잘한 것 / 막힌 것 / 패턴 */}
          {(insights.good.length > 0 || insights.stuck.length > 0 || insights.patterns.length > 0) && (
            <section className={cx(card, "space-y-3 text-sm")}>
              {insights.good.length > 0 && (
                <div>
                  <div className="mb-1 text-xs font-semibold text-emerald-600">👍 잘한 것</div>
                  <ul className="space-y-0.5">{(insights.goodHabits ?? insights.good).map((t) => <li key={t}>{t}</li>)}</ul>
                  {(insights.goodTodos?.length ?? 0) > 0 && (
                    <>
                      <div className="mt-2 mb-0.5 text-xs text-muted">중요 할일 완료</div>
                      <InlineList names={insights.goodTodos!} more={insights.goodTodosMore ?? 0} />
                    </>
                  )}
                </div>
              )}
              {insights.stuck.length > 0 && (
                <div>
                  <div className="mb-1 text-xs font-semibold text-red-500">🧱 막힌 것</div>
                  {insights.stuckHabits || insights.stuckTodos ? (
                    <>
                      {(insights.stuckHabits?.length ?? 0) > 0 && (
                        <>
                          <div className="mb-0.5 text-xs text-muted">습관</div>
                          <ul className="space-y-0.5">{insights.stuckHabits!.map((t) => <li key={t}>{t}</li>)}</ul>
                        </>
                      )}
                      {(insights.stuckTodos?.length ?? 0) > 0 && (
                        <>
                          <div className={cx("mb-0.5 text-xs text-muted", (insights.stuckHabits?.length ?? 0) > 0 && "mt-2")}>할일</div>
                          <ul className="space-y-0.5">{insights.stuckTodos!.map((t) => <li key={t}>{t}</li>)}</ul>
                        </>
                      )}
                    </>
                  ) : (
                    <ul className="space-y-0.5">{insights.stuck.map((t) => <li key={t}>{t}</li>)}</ul>
                  )}
                </div>
              )}
              {insights.patterns.length > 0 && (
                <div>
                  <div className="mb-1 text-xs font-semibold text-accent">💡 패턴</div>
                  <ul className="space-y-0.5 text-muted">{insights.patterns.map((t) => <li key={t}>{t}</li>)}</ul>
                </div>
              )}
            </section>
          )}

          {/* ③ 다음 기간 방향성 */}
          {insights.suggestions.length > 0 && (
            <section className={cx(card, "space-y-2.5")}>
              <div>
                <div className="text-xs font-semibold text-muted">🧭 다음 {REVIEW_NAME[type] === "연간" ? "해" : "기간"}엔</div>
                {insights.suggestions.some((s) => s.kind !== "goal") && (
                  <div className="mt-0.5 text-sm">횟수나 요일·시간을 조정해 보세요.</div>
                )}
              </div>
              {insights.suggestions.map((s) => {
                const id = s.kind === "goal" ? s.goalId : s.itemId;
                if (s.kind === "goal") {
                  return (
                    <div key={`goal-${id}`} className="space-y-2">
                      <div className="text-sm">
                        <span className="font-medium">{s.title}</span>
                        <span className={cx("ml-1.5 rounded-full px-1.5 py-0.5 text-[0.6875rem] font-semibold", s.verdict === "유지" ? "bg-emerald-500/15 text-emerald-600" : s.verdict === "축소" ? "bg-amber-500/15 text-amber-600" : "bg-red-500/15 text-red-500")}>
                          {s.verdict}
                        </span>
                        <div className="text-xs text-muted">{s.text}</div>
                      </div>
                      <Link href={`/goals?goal=${encodeURIComponent(s.goalId)}`} className={cx(btn.outline, "block py-1.5 text-center text-xs")}>
                        목표 보기
                      </Link>
                    </div>
                  );
                }
                const done = s.kind === "todo" && !stillWaiting(s);
                return (
                  <div key={`${s.kind}-${id}`} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1 text-sm">
                      <span className="font-medium">{s.title}</span>
                      <span className="ml-1 text-muted">({s.text})</span>
                    </div>
                    {done ? (
                      <span className="shrink-0 text-xs font-medium text-accent">✓ 처리했어요</span>
                    ) : (
                      <button
                        type="button"
                        className={cx(btn.outline, "shrink-0 px-3 py-1.5 text-xs")}
                        onClick={() => {
                          const it = item(s.itemId);
                          if (it) openItem({ item: it });
                        }}
                      >
                        조정하기
                      </button>
                    )}
                  </div>
                );
              })}
            </section>
          )}

          {/* ④ 추이 */}
          {type !== "weekly" && snapshot.trend.length > 0 && (
            <section className={card}>
              <div className="mb-2 text-xs font-semibold text-muted">📈 추이</div>
              <div className="space-y-1.5">
                {snapshot.trend.map((t) => (
                  <div key={t.key} className="flex items-center gap-2 text-xs">
                    <span className="w-12 shrink-0 text-muted tabular-nums">{t.label}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round((t.rate ?? 0) * 100)}%` }} />
                    </div>
                    <span className="w-9 shrink-0 text-right tabular-nums">{pct(t.rate)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
