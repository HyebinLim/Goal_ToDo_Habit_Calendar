"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Review, ReviewPeriod } from "@/lib/types";
import { useData } from "@/components/providers/DataProvider";
import { useSettings } from "@/components/providers/SettingsProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { GoalDot, Modal, cx } from "@/components/ui";
import { IconX } from "@/components/icons";
import { todayKey } from "@/lib/date";
import { PREV_WORD, buildReviewSummary, previousPeriod, reviewLabel, type KindRate, type ReviewSummary } from "@/lib/review";
import { periodBounds } from "@/components/HabitTracker";

const findReview = (reviews: Review[] | undefined, period: ReviewPeriod, start: string) =>
  reviews?.find((r) => r.period === period && r.start === start);

function Rate({ label, r, prevWord }: { label: string; r: KindRate | null; prevWord: string }) {
  if (!r) return null;
  return (
    <span className="inline-flex items-baseline gap-1">
      <span className="text-muted">{label}</span>
      <b className="text-base">{r.pct}%</b>
      {r.delta !== null && r.delta !== 0 && (
        <span className={cx("text-xs font-semibold", r.delta > 0 ? "text-emerald-600" : "text-red-500")}>
          {r.delta > 0 ? "↑" : "↓"}
          {Math.abs(r.delta)}%p
        </span>
      )}
      {r.delta === 0 && <span className="text-xs text-muted">{prevWord}와 같음</span>}
    </span>
  );
}

/** The template-made summary: rates, then goals that went better / worse than usual and why. */
function Summary({ s, period }: { s: ReviewSummary; period: ReviewPeriod }) {
  const items = (list: { name: string; label: string }[]) =>
    list.map((x, i) => (
      <span key={i}>
        {i > 0 && ", "}
        <b className="font-semibold text-fg">{x.name}</b> {x.label}
      </span>
    ));
  const nothing =
    !s.good.length && !s.missed.length && !s.otherGood.length && !s.otherMissed.length && !s.postponed;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <Rate label="할 일" r={s.todo} prevWord={PREV_WORD[period]} />
        <Rate label="습관" r={s.habit} prevWord={PREV_WORD[period]} />
      </div>

      {s.good.map((g) => (
        <p key={g.goal.id} className="leading-relaxed text-muted">
          📈 <GoalDot color={g.goal.color} size={8} /> <b className="text-fg">{g.goal.title}</b> 목표를{" "}
          {g.base !== null ? `평소보다 잘 챙겼어요 (${g.pct}%, 평소 ${g.base}%).` : `잘 챙겼어요 (${g.pct}%).`}
          {g.items.length > 0 && <> 잘 지킨 항목: {items(g.items)}.</>}
        </p>
      ))}
      {s.otherGood.length > 0 && (
        <p className="leading-relaxed text-muted">📈 목표 밖 항목 중 {items(s.otherGood)}을(를) 평소보다 잘 지켰어요.</p>
      )}

      {s.missed.map((g) => (
        <p key={g.goal.id} className="leading-relaxed text-muted">
          📉 <GoalDot color={g.goal.color} size={8} /> <b className="text-fg">{g.goal.title}</b> 목표는{" "}
          {g.base !== null ? `평소보다 놓쳤어요 (${g.pct}%, 평소 ${g.base}%).` : `많이 놓쳤어요 (${g.pct}%).`}
          {g.items.length > 0 && <> 놓친 항목: {items(g.items)}.</>}
        </p>
      ))}
      {s.otherMissed.length > 0 && (
        <p className="leading-relaxed text-muted">📉 목표 밖 항목 중 {items(s.otherMissed)}은(는) 평소보다 놓쳤어요.</p>
      )}

      {s.postponed > 0 && (
        <p className="text-muted">
          🔁 미룸 {s.postponed}회
          {s.mostPostponed && (
            <>
              {" "}
              · 가장 많이 미룬 항목: <b className="text-fg">{s.mostPostponed.name}</b> ({s.mostPostponed.count}회)
            </>
          )}
        </p>
      )}
      {nothing && <p className="text-muted">평소와 비슷하게 흘러간 기간이었어요.</p>}
    </div>
  );
}

/** A one-line textarea that grows with its text. */
function GrowText({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      aria-label={label}
      maxLength={2000}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="block w-full resize-none overflow-hidden rounded-xl bg-surface-2 px-3 py-2 text-sm outline-none ring-1 ring-line focus:ring-accent"
    />
  );
}

export function ReviewSheet({ period, start, onClose }: { period: ReviewPeriod; start: string; onClose: () => void }) {
  const { data, index, saveReview } = useData();
  const { settings } = useSettings();
  const toast = useToast();
  const weekStart = settings.weekStart;
  const today = todayKey();
  const saved = findReview(data.reviews, period, start);
  const [good, setGood] = useState(saved?.good ?? "");
  const [improve, setImprove] = useState(saved?.improve ?? "");
  const summary = useMemo(
    () => buildReviewSummary(data, index, period, start, today, weekStart),
    [data, index, period, start, today, weekStart],
  );
  const prev = previousPeriod(period, start, weekStart);
  const lastPledge = findReview(data.reviews, period, prev.start)?.improve?.trim();
  const future = start > today;

  async function save() {
    await saveReview({ period, start, good: good.trim() || null, improve: improve.trim() || null });
    toast({ kind: "info", title: "회고를 저장했어요" });
    onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`${reviewLabel(period, start, weekStart)} 회고`}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className="rounded-xl px-4 py-2 text-sm text-muted hover:bg-surface-2" onClick={onClose}>
            취소
          </button>
          <button type="button" className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white" onClick={() => void save()}>
            저장
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {future ? <p className="text-sm text-muted">아직 시작하지 않은 기간이에요.</p> : <Summary s={summary} period={period} />}
        {lastPledge && (
          <p className="rounded-xl bg-accent-soft px-3 py-2 text-sm">
            🎯 {PREV_WORD[period]} 다짐: <span className="font-medium">{lastPledge}</span>
          </p>
        )}
        <div className="space-y-2 border-t border-line pt-4">
          <GrowText label="잘한 점" value={good} onChange={setGood} placeholder="👍 잘한 점 · 어떤 점이 잘 됐나요?" />
          <GrowText
            label="개선점"
            value={improve}
            onChange={setImprove}
            placeholder="🎯 개선점 · 놓친 원인은? 다음엔 어떻게 할까요?"
          />
        </div>
      </div>
    </Modal>
  );
}

/** One line under the habits card: "📝 12월 2주차 회고 쓰기", or the saved review folded. */
export function ReviewRow({ period, start }: { period: ReviewPeriod; start: string }) {
  const { data } = useData();
  const { settings } = useSettings();
  const [open, setOpen] = useState(false);
  const saved = findReview(data.reviews, period, start);
  const label = reviewLabel(period, start, settings.weekStart);
  if (start > todayKey()) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 flex w-full items-center gap-2 border-t border-line pt-3 text-left text-sm"
      >
        <span>📝</span>
        {saved ? (
          <span className="min-w-0 flex-1 truncate text-muted">
            {saved.good && <>👍 {saved.good}</>}
            {saved.good && saved.improve && " · "}
            {saved.improve && <>🎯 {saved.improve}</>}
          </span>
        ) : (
          <span className="flex-1 font-medium text-accent">{label} 회고 쓰기</span>
        )}
        <span className="text-muted">›</span>
      </button>
      {open && <ReviewSheet period={period} start={start} onClose={() => setOpen(false)} />}
    </>
  );
}

const HIDE_KEY = "gthc:pledge-hidden";

/**
 * "🎯 이번 주 다짐: …" on the Today tab: the 개선점 from the last finished week / month review,
 * so it turns into something to act on. ✕ hides it until the next period.
 */
export function PledgeLines() {
  const { data } = useData();
  const { settings } = useSettings();
  const today = todayKey();
  const [hidden, setHidden] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(localStorage.getItem(HIDE_KEY) ?? "[]");
    } catch {
      return [];
    }
  });
  const [open, setOpen] = useState<{ period: ReviewPeriod; start: string } | null>(null);

  const lines = (["week", "month"] as const)
    .map((period) => {
      const cur = periodBounds(period, today, settings.weekStart);
      const prev = previousPeriod(period, cur.start, settings.weekStart);
      const text = findReview(data.reviews, period, prev.start)?.improve?.trim();
      const key = `${period}|${cur.start}`;
      return text && !hidden.includes(key) ? { period, prevStart: prev.start, key, text } : null;
    })
    .filter((x) => x !== null);

  if (!lines.length) return null;
  const hide = (key: string) => {
    const next = [...hidden.filter((k) => k.split("|")[1] >= today.slice(0, 4)), key];
    setHidden(next);
    localStorage.setItem(HIDE_KEY, JSON.stringify(next));
  };
  return (
    <div className="mb-6 space-y-1.5">
      {lines.map((l) => (
        <div key={l.key} className="flex items-center gap-2 rounded-xl bg-accent-soft px-3 py-2 text-sm">
          <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => setOpen({ period: l.period, start: l.prevStart })}>
            🎯 <span className="text-muted">{l.period === "week" ? "이번 주" : "이번 달"} 다짐</span>{" "}
            <span className="font-medium">{l.text}</span>
          </button>
          <button type="button" aria-label="다짐 숨기기" className="shrink-0 text-muted" onClick={() => hide(l.key)}>
            <IconX width={14} height={14} />
          </button>
        </div>
      ))}
      {open && <ReviewSheet period={open.period} start={open.start} onClose={() => setOpen(null)} />}
    </div>
  );
}
