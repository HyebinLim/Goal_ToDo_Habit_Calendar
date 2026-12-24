"use client";

import { useMemo } from "react";
import type { Item } from "@/lib/types";
import { formatKoreanDate, todayKey } from "@/lib/date";
import { recurrenceText } from "@/lib/recurrence";
import { useData } from "./providers/DataProvider";
import { useEditor } from "./providers/EditorProvider";
import { GoalDot, KIND_COLOR, cx } from "./ui";

/** Every todo and habit whose title contains the query (case-insensitive). */
export function SearchResults({ query }: { query: string }) {
  const { data, index, goalsById } = useData();
  const { openItem } = useEditor();
  const today = todayKey();
  const q = query.trim().toLowerCase();

  const results = useMemo(() => {
    if (!q) return [];
    const finished = (i: Item) =>
      (i.recurrence === "none" && index.done.has(`${i.id}|${i.date}`)) || Boolean(i.recurrence !== "none" && i.end_date && i.end_date < today);
    return data.items
      .filter((i) => i.title.toLowerCase().includes(q))
      .map((i) => ({ item: i, finished: finished(i) }))
      // Ongoing first; then habits before todos; todos by date.
      .sort(
        (a, b) =>
          Number(a.finished) - Number(b.finished) ||
          (a.item.kind === b.item.kind ? 0 : a.item.kind === "habit" ? -1 : 1) ||
          a.item.date.localeCompare(b.item.date) ||
          a.item.title.localeCompare(b.item.title, "ko"),
      );
  }, [data.items, index, q, today]);

  if (!q) return null;
  if (results.length === 0) return <p className="px-1 py-8 text-center text-sm text-muted">‘{query.trim()}’에 맞는 항목이 없어요.</p>;

  const highlight = (title: string) => {
    const at = title.toLowerCase().indexOf(q);
    if (at < 0) return title;
    return (
      <>
        {title.slice(0, at)}
        <mark className="rounded-sm bg-accent-soft text-fg">{title.slice(at, at + q.length)}</mark>
        {title.slice(at + q.length)}
      </>
    );
  };

  return (
    <div>
      <div className="mb-2 px-1 text-[0.8125rem] font-semibold text-muted">
        검색 결과 <span className="font-normal">{results.length}개</span>
      </div>
      <ul className="divide-y divide-line/70 overflow-hidden rounded-2xl bg-surface ring-1 ring-line/70">
        {results.map(({ item, finished }) => {
          const goals = item.goal_ids.map((g) => goalsById.get(g)).filter((g) => g !== undefined);
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => openItem({ item })}
                className="w-full px-3.5 py-2.5 text-left hover:bg-surface-2/60"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="shrink-0 rounded-md px-1.5 py-px text-[0.7188rem] font-semibold"
                    style={{ background: `${KIND_COLOR[item.kind]}1a`, color: KIND_COLOR[item.kind] }}
                  >
                    {item.kind === "todo" ? "할일" : "습관"}
                  </span>
                  <span className={cx("min-w-0 truncate text-[0.9375rem] font-medium", finished && "text-muted line-through")}>
                    {highlight(item.title)}
                  </span>
                </div>
                <div className="mt-0.5 flex min-w-0 items-center gap-2 overflow-hidden text-xs whitespace-nowrap text-muted">
                  <span className="shrink-0">
                    {item.recurrence !== "none"
                      ? recurrenceText(item)
                      : item.no_date && !index.done.has(`${item.id}|${item.date}`)
                        ? "날짜 없음"
                        : formatKoreanDate(item.date)}
                  </span>
                  {item.start_time && <span className="shrink-0">{item.start_time.slice(0, 5)}</span>}
                  {finished && <span className="shrink-0">{item.recurrence === "none" ? "완료" : "종료"}</span>}
                  {goals.map((g) => (
                    <span key={g.id} className="inline-flex min-w-0 items-center gap-1">
                      <GoalDot color={g.color} size={6} />
                      <span className="truncate">{g.title}</span>
                    </span>
                  ))}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
