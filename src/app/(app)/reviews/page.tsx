"use client";

import Link from "next/link";
import { useMemo } from "react";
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

const HOW_MANY: Record<ReviewType, number> = { weekly: 6, monthly: 4, quarterly: 4, yearly: 2 };
const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);

/** 회고 목록: recent weeks, months, quarters and years, newest first. */
export default function ReviewsPage() {
  const { data, index } = useData();
  const today = todayKey();
  const groups = useMemo(
    () =>
      REVIEW_TYPES.map((type) => {
        const rows: { key: string; current: boolean; habit: number | null; todo: number | null }[] = [];
        let key = periodKeyOf(type, today);
        for (let n = 0; n < HOW_MANY[type]; n++) {
          const b = reviewBounds(type, key)!;
          const r = periodRates(data, index, b.start, b.end, today);
          rows.push({ key, current: b.end >= today, habit: r.habitRate, todo: r.todoRate });
          key = shiftReviewKey(type, key, -1);
        }
        return { type, rows };
      }),
    [data, index, today],
  );

  return (
    <div>
      <PageHeader title="회고" subtitle={<Link href="/goals" className="hover:underline">← 목표</Link>} />
      <div className="grid gap-4 md:grid-cols-2">
        {groups.map(({ type, rows }) => (
          <section key={type} className="rounded-2xl border border-line bg-surface">
            <h2 className="px-4 pt-3.5 pb-1 text-sm font-semibold">{REVIEW_NAME[type]}</h2>
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <li key={r.key}>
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
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
