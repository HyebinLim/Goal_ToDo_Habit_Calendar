"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { todayKey } from "@/lib/date";
import {
  REVIEW_NAME,
  REVIEW_TYPES,
  periodKeyOf,
  periodRates,
  reviewBounds,
  reviewLabel,
  reviewUrl,
  shiftReviewKey,
  type ReviewType,
} from "@/lib/review";
import { useData } from "@/components/providers/DataProvider";
import { PageHeader } from "@/components/ui";

/** Recent periods shown; 월간·분기 also unfold to the whole current year. */
const HOW_MANY: Record<ReviewType, number> = { weekly: 4, monthly: 3, quarterly: 3, yearly: 2 };
const WHOLE_YEAR: Partial<Record<ReviewType, number>> = { monthly: 12, quarterly: 4 };
const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);

/** 회고 목록: recent weeks, months, quarters and years, newest first. */
export default function ReviewsPage() {
  const { data, index } = useData();
  const today = todayKey();
  const [open, setOpen] = useState<Partial<Record<ReviewType, boolean>>>({});
  const row = (type: ReviewType, key: string) => {
    const b = reviewBounds(type, key)!;
    const r = b.start <= today ? periodRates(data, index, b.start, b.end, today) : null;
    return { key, current: b.start <= today && b.end >= today, future: b.start > today, habit: r?.habitRate ?? null, todo: r?.todoRate ?? null };
  };
  const groups = useMemo(
    () =>
      REVIEW_TYPES.map((type) => {
        const rows: ReturnType<typeof row>[] = [];
        let key = periodKeyOf(type, today);
        for (let n = 0; n < HOW_MANY[type]; n++) {
          rows.push(row(type, key));
          key = shiftReviewKey(type, key, -1);
        }
        // The whole current year, newest first (months / quarters still to come included).
        const all = WHOLE_YEAR[type];
        const year: ReturnType<typeof row>[] = [];
        if (all) {
          let k = periodKeyOf(type, `${today.slice(0, 4)}-12-31`);
          for (let n = 0; n < all; n++) {
            year.push(row(type, k));
            k = shiftReviewKey(type, k, -1);
          }
        }
        return { type, rows, year };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, index, today],
  );

  return (
    <div>
      <PageHeader title="회고" subtitle={<Link href="/goals" className="hover:underline">← 목표</Link>} />
      <div className="grid gap-4 md:grid-cols-2">
        {groups.map(({ type, rows, year }) => {
          const unfolded = open[type] && year.length > 0;
          return (
            <section key={type} className="rounded-2xl border border-line bg-surface">
              <div className="flex items-center justify-between px-4 pt-3.5 pb-1">
                <h2 className="text-sm font-semibold">{REVIEW_NAME[type]}</h2>
                {year.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={unfolded}
                    className="text-xs font-medium text-accent"
                    onClick={() => setOpen((o) => ({ ...o, [type]: !o[type] }))}
                  >
                    {unfolded ? "접기" : `${today.slice(0, 4)}년 전체`}
                  </button>
                )}
              </div>
              <ul className="divide-y divide-line">
                {(unfolded ? year : rows).map((r) => (
                  <li key={r.key}>
                    {r.future ? (
                      <div className="flex items-center gap-3 px-4 py-2.5 text-sm text-muted/60">
                        <span className="min-w-0 flex-1 truncate">{reviewLabel(type, r.key)}</span>
                      </div>
                    ) : (
                      <Link href={reviewUrl(type, r.key)} className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-surface-2">
                        <span className="min-w-0 flex-1 truncate text-sm">
                          {reviewLabel(type, r.key)}
                          {r.current && <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-[0.6875rem] font-medium text-accent">진행 중</span>}
                        </span>
                        <span className="shrink-0 text-xs text-muted tabular-nums">
                          {r.habit === null && r.todo === null ? "기록 없음" : `습관 ${pct(r.habit)} · 할일 ${pct(r.todo)}`}
                        </span>
                        <span className="text-muted">›</span>
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
