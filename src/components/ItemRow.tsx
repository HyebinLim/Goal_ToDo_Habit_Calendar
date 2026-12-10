"use client";

import { useEffect, useRef, useState } from "react";
import type { Item } from "@/lib/types";
import { addDays, formatTimeRange, relativeLabel, todayKey } from "@/lib/date";
import { recurrenceText } from "@/lib/recurrence";
import { useData } from "./providers/DataProvider";
import { useEditor } from "./providers/EditorProvider";
import { useToast } from "./providers/ToastProvider";
import { CheckCircle, GoalDot, KIND_COLOR, cx } from "./ui";
import { IconBell, IconClock, IconFlame, IconMore, IconRepeat } from "./icons";

export interface ItemRowProps {
  item: Item;
  /** Date of the occurrence the checkbox controls. */
  date: string;
  origin?: string;
  done: boolean;
  showDate?: boolean;
  showKind?: boolean;
  hideGoal?: boolean;
  extra?: React.ReactNode;
  /** Rendered below the row, outside the edit button (may contain buttons). */
  footer?: React.ReactNode;
  streak?: number;
  overdue?: boolean;
}

export function ItemRow({
  item,
  date,
  origin,
  done,
  showDate,
  showKind,
  hideGoal,
  extra,
  footer,
  streak,
  overdue,
}: ItemRowProps) {
  const { goalsById, setDone, postpone, removeItem } = useData();
  const { openItem } = useEditor();
  const toast = useToast();
  const goal = item.goal_id ? goalsById.get(item.goal_id) : undefined;
  const color = goal?.color ?? KIND_COLOR[item.kind];
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  const occ = { date, origin: origin ?? date };
  const today = todayKey();
  const moved = origin && origin !== date;

  async function toTomorrow() {
    setMenu(false);
    const target = addDays(date > today ? date : today, 1);
    await postpone({ item, ...occ }, target);
    toast({ kind: "info", title: `${relativeLabel(target)}로 미뤘어요`, body: item.title });
  }

  return (
    <div className="group relative rounded-2xl bg-surface px-3.5 py-3 ring-1 ring-line/70 transition hover:ring-line">
    <div className={cx("flex items-center gap-3", done && !footer && "opacity-70")}>
      <CheckCircle
        checked={done}
        color={color}
        onChange={(v) => void setDone(item.id, date, v)}
        label={`${item.title} ${done ? "완료 취소" : "완료"}`}
      />
      <button
        type="button"
        onClick={() => openItem({ item, occurrence: occ })}
        className="min-w-0 flex-1 text-left"
      >
        <div
          className={cx(
            "truncate text-[15px] font-medium transition-colors",
            done && "text-muted line-through decoration-2",
          )}
          style={done ? { textDecorationColor: color } : undefined}
        >
          {item.title}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-muted">
          {showKind && (
            <span
              className="rounded-md px-1.5 py-px font-semibold"
              style={{ background: `${KIND_COLOR[item.kind]}1a`, color: KIND_COLOR[item.kind] }}
            >
              {item.kind === "todo" ? "할 일" : "습관"}
            </span>
          )}
          {showDate && (
            <span className={cx(overdue && "font-semibold text-red-500")}>{relativeLabel(date)}</span>
          )}
          {item.start_time && (
            <span className="inline-flex items-center gap-1">
              <IconClock width={12} height={12} />
              {formatTimeRange(item.start_time, item.end_time)}
            </span>
          )}
          {item.recurrence !== "none" && (
            <span className="inline-flex items-center gap-1">
              <IconRepeat width={12} height={12} />
              {recurrenceText(item)}
            </span>
          )}
          {item.reminder_time && (
            <span className="inline-flex items-center gap-1">
              <IconBell width={12} height={12} />
              {item.reminder_time}
            </span>
          )}
          {moved && <span className="text-amber-600 dark:text-amber-400">↪ {relativeLabel(origin!)}에서 이동</span>}
          {!hideGoal && goal && (
            <span className="inline-flex items-center gap-1">
              <GoalDot color={goal.color} size={7} />
              {goal.title}
            </span>
          )}
          {streak !== undefined && streak > 0 && (
            <span className="inline-flex items-center gap-0.5 font-semibold text-orange-500">
              <IconFlame width={12} height={12} />
              {streak}일 연속
            </span>
          )}
        </div>
        {extra}
      </button>

      <div ref={menuRef} className="relative">
        <button
          type="button"
          aria-label="더보기"
          onClick={() => setMenu((m) => !m)}
          className="rounded-full p-1.5 text-muted opacity-60 transition hover:bg-surface-2 hover:opacity-100"
        >
          <IconMore width={18} height={18} />
        </button>
        {menu && (
          <div className="pop-in absolute top-9 right-0 z-30 w-40 overflow-hidden rounded-xl bg-surface py-1 text-sm shadow-xl ring-1 ring-line">
            {!done && (
              <button type="button" className="block w-full px-3.5 py-2 text-left hover:bg-surface-2" onClick={toTomorrow}>
                내일로 미루기
              </button>
            )}
            <button
              type="button"
              className="block w-full px-3.5 py-2 text-left hover:bg-surface-2"
              onClick={() => {
                setMenu(false);
                openItem({ item, occurrence: occ });
              }}
            >
              편집 · 날짜 변경
            </button>
            <button
              type="button"
              className="block w-full px-3.5 py-2 text-left text-red-500 hover:bg-surface-2"
              onClick={async () => {
                setMenu(false);
                if (!window.confirm(`'${item.title}'을(를) 삭제할까요?`)) return;
                await removeItem(item.id);
                toast({ kind: "info", title: "삭제했어요" });
              }}
            >
              삭제
            </button>
          </div>
        )}
      </div>
    </div>
    {footer}
    </div>
  );
}
