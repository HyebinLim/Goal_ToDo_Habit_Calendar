"use client";

import { useState } from "react";
import type { Item } from "@/lib/types";
import { useData } from "@/components/providers/DataProvider";
import { countOf, dayCountOf, formatAmount, formatProgress, periodNowLabel, targetOf } from "@/lib/recurrence";
import { formatKoreanDate } from "@/lib/date";
import { Modal, cx } from "@/components/ui";

const STEPS = [15, 30, 60, 120];

function stepLabel(min: number) {
  return min % 60 === 0 ? `${min / 60}시간` : `${min}분`;
}

/** Log time toward a time target ("주에 6시간"): quick +15분 … +2시간 buttons or a typed amount. */
export function TimeLogSheet({ item, date, onClose }: { item: Item; date: string; onClose: () => void }) {
  const { index, setCount } = useData();
  const day = dayCountOf(index, item, date);
  const total = countOf(index, item, date);
  const target = targetOf(item);
  const periodNow = periodNowLabel(item) ?? "오늘";
  const [h, setH] = useState("");
  const [m, setM] = useState("");
  const typed = (Number(h) || 0) * 60 + (Number(m) || 0);

  async function add(min: number) {
    await setCount(item.id, date, day + min);
  }

  const btn = "rounded-xl bg-surface-2 py-2.5 text-sm font-semibold transition active:scale-95 disabled:opacity-40";
  const input = "w-14 rounded-lg bg-surface-2 px-2 py-2 text-center text-sm outline-none ring-1 ring-line focus:ring-accent";

  return (
    <Modal open onClose={onClose} title="시간 기록">
      <div className="space-y-4">
        <div>
          <p className="truncate font-semibold">{item.title}</p>
          <p className="text-sm text-muted">
            {formatKoreanDate(date)} · {formatAmount(item, day)} 기록
          </p>
          <p className="mt-1 text-sm font-semibold text-accent">
            {periodNow} {formatProgress(item, total, target)}
          </p>
        </div>

        <div className="grid grid-cols-4 gap-2">
          {STEPS.map((s) => (
            <button key={s} type="button" className={cx(btn, "text-accent")} onClick={() => void add(s)}>
              +{stepLabel(s)}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 text-sm">
          <input inputMode="numeric" aria-label="시간" className={input} value={h} onChange={(e) => setH(e.target.value.replace(/\D/g, ""))} />
          <span className="text-muted">시간</span>
          <input inputMode="numeric" aria-label="분" className={input} value={m} onChange={(e) => setM(e.target.value.replace(/\D/g, ""))} />
          <span className="text-muted">분</span>
          <button
            type="button"
            disabled={typed <= 0}
            className="ml-auto rounded-xl bg-accent px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-40"
            onClick={() => {
              void add(typed);
              setH("");
              setM("");
            }}
          >
            더하기
          </button>
        </div>

        {day > 0 && (
          <div className="flex gap-2 border-t border-line pt-3">
            <button type="button" className={cx(btn, "flex-1 text-muted")} onClick={() => void setCount(item.id, date, day - Math.min(day, 30))}>
              −30분
            </button>
            <button type="button" className={cx(btn, "flex-1 text-red-500")} onClick={() => void setCount(item.id, date, 0)}>
              이 날 기록 지우기
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
