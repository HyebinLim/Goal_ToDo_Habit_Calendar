"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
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

/** One period's review: numbers, what went well or got stuck, and what to change next. */
export default function ReviewPage() {
  const params = useParams<{ periodType: string; periodKey: string }>();
  const router = useRouter();
  const type = params.periodType as ReviewType;
  const key = decodeURIComponent(params.periodKey ?? "");
  const valid = REVIEW_TYPES.includes(type) && reviewBounds(type, key) !== null;
  const { data, index, ready, user, postpone, removeItem } = useData();
  const { openItem } = useEditor();
  const { settings } = useSettings();
  const today = todayKey();
  const [handled, setHandled] = useState<Record<string, string>>({});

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
  const insights = storedValue?.insights ?? liveInsights;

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

  const act = async (s: Suggestion, what: "carry" | "archive") => {
    if (s.kind !== "todo") return;
    const it = item(s.itemId);
    if (!it) return;
    if (what === "carry") {
      await postpone({ item: it, date: s.date, origin: s.origin }, s.carryTo);
      setHandled((h) => ({ ...h, [s.itemId]: "다음 기간으로 옮겼어요" }));
    } else {
      if (!confirm(`'${s.title}'을(를) 삭제할까요?`)) return;
      await removeItem(s.itemId);
      setHandled((h) => ({ ...h, [s.itemId]: "삭제했어요" }));
    }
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
          <section className={card}>
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: "습관 달성률", rate: snapshot.habit.rate, delta: snapshot.delta.habit, sub: `${snapshot.habit.done}/${snapshot.habit.scheduled}` },
                { label: "할일 완료율", rate: snapshot.todo.rate, delta: snapshot.delta.todo, sub: `${snapshot.todo.done}/${snapshot.todo.total}` },
              ].map((n) => (
                <div key={n.label}>
                  <div className="text-xs text-muted">{n.label}</div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-bold tabular-nums">{pct(n.rate)}</span>
                    <Delta pp={n.delta} />
                  </div>
                  <div className="text-xs text-muted tabular-nums">
                    {n.sub}
                    {n.delta !== null && ` · ${PREV[type]} 대비`}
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
                  <ul className="space-y-0.5">{insights.good.map((t) => <li key={t}>{t}</li>)}</ul>
                </div>
              )}
              {insights.stuck.length > 0 && (
                <div>
                  <div className="mb-1 text-xs font-semibold text-red-500">🧱 막힌 것</div>
                  <ul className="space-y-0.5">{insights.stuck.map((t) => <li key={t}>{t}</li>)}</ul>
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
            <section className={cx(card, "space-y-3")}>
              <div className="text-xs font-semibold text-muted">🧭 다음 {REVIEW_NAME[type] === "연간" ? "해" : "기간"}엔</div>
              {insights.suggestions.map((s) => {
                const id = s.kind === "goal" ? s.goalId : s.itemId;
                return (
                  <div key={`${s.kind}-${id}`} className="space-y-2">
                    <div className="text-sm">
                      <span className="font-medium">{s.title}</span>
                      {s.kind === "goal" && (
                        <span className={cx("ml-1.5 rounded-full px-1.5 py-0.5 text-[0.6875rem] font-semibold", s.verdict === "유지" ? "bg-emerald-500/15 text-emerald-600" : s.verdict === "축소" ? "bg-amber-500/15 text-amber-600" : "bg-red-500/15 text-red-500")}>
                          {s.verdict}
                        </span>
                      )}
                      <div className="text-xs text-muted">{s.text}</div>
                    </div>
                    {handled[id] || !stillWaiting(s) ? (
                      <div className="text-xs font-medium text-accent">✓ {handled[id] ?? "이미 처리했어요"}</div>
                    ) : (
                      <div className="flex gap-1.5">
                        {s.kind === "habit" && (
                          <>
                            <button type="button" className={cx(btn.outline, "flex-1 py-1.5 text-xs")} onClick={() => { const it = item(s.itemId); if (it) openItem({ item: it }); }}>
                              시행 횟수 줄이기
                            </button>
                            <button type="button" className={cx(btn.outline, "flex-1 py-1.5 text-xs")} onClick={() => { const it = item(s.itemId); if (it) openItem({ item: it }); }}>
                              시간·요일 조정
                            </button>
                          </>
                        )}
                        {s.kind === "todo" && (
                          <>
                            <button type="button" className={cx(btn.outline, "flex-1 py-1.5 text-xs")} onClick={() => void act(s, "carry")}>
                              다음 기간으로 이월
                            </button>
                            <button type="button" className={cx(btn.outline, "flex-1 py-1.5 text-xs text-red-500")} onClick={() => void act(s, "archive")}>
                              보관(삭제)
                            </button>
                          </>
                        )}
                        {s.kind === "goal" && (
                          <Link href={`/goals?goal=${encodeURIComponent(s.goalId)}`} className={cx(btn.outline, "flex-1 py-1.5 text-center text-xs")}>
                            목표 보기
                          </Link>
                        )}
                      </div>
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
