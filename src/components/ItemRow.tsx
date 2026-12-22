"use client";

import { addSkip } from "@/lib/skips";
import { PRIORITIES } from "@/lib/priority";
import { useState } from "react";
import type { Item } from "@/lib/types";
import { addDays, formatTimeRange, relativeLabel, todayKey } from "@/lib/date";
import { countOf, dayCountOf, quickPostponeTarget, formatProgress, isPeriodTarget, isTimeTarget, periodNowLabel, recurrenceText, targetOf } from "@/lib/recurrence";
import { TimeLogSheet } from "@/components/TimeLogSheet";
import { useData } from "./providers/DataProvider";
import { useEditor } from "./providers/EditorProvider";
import { useToast } from "./providers/ToastProvider";
import { CheckCircle, GoalDot, KIND_COLOR, cx } from "./ui";
import { IconArrowRight, IconBell, IconCheck, IconChecklist, IconClock, IconFlame, IconLink, IconRepeat, IconX } from "./icons";
import { findLinks } from "@/lib/links";
import { SWIPE_ACTION_PX, useRowSwipe } from "./useRowSwipe";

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
  /** Shown indented under its parent todo in the same list. */
  nested?: boolean;
  /** Just the title (and streak, and the date when showDate): no second line of details. */
  minimal?: boolean;
  /** Shorter row (할 일 탭): less padding above and below. */
  dense?: boolean;
  /** Time shown first in a minimal row (start time or next reminder). */
  time?: string | null;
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
  nested,
  minimal,
  dense,
  time,
}: ItemRowProps) {
  const { data, goalsById, setDone, setStatus, setCount, checkIn, failDay, postpone, removeItem, index } = useData();
  const subs = item.kind === "todo" ? data.items.filter((i) => i.parent_id === item.id) : [];
  // A one-off 세부 할 일 counts on its own date; a repeating one on this row's date.
  const subDate = (s: Item) => (s.recurrence === "none" ? s.date : date);
  const subIsDone = (s: Item) => index.done.has(`${s.id}|${subDate(s)}`);
  const subsDone = subs.filter(subIsDone).length;
  const parentItem = item.parent_id ? data.items.find((i) => i.id === item.parent_id) : undefined;
  const [subsOpen, setSubsOpen] = useState(false);
  const failed = !done && index.failed.has(`${item.id}|${date}`);
  const handled = done || failed;
  const target = targetOf(item);
  const count = countOf(index, item, date);
  const periodTarget = isPeriodTarget(item);
  const dayCount = dayCountOf(index, item, date);
  const periodNow = periodNowLabel(item);
  const timeTarget = isTimeTarget(item);
  const [timeLog, setTimeLog] = useState(false);
  const failLabel = failed && target > 1 && !timeTarget && dayCount > 0 ? `${dayCount}/${target} 실패` : "실패";
  const { openItem } = useEditor();
  const link = findLinks(item.note)[0];
  const toast = useToast();
  const goals = item.goal_ids.map((g) => goalsById.get(g)).filter((g) => g !== undefined);
  const color = goals[0]?.color ?? KIND_COLOR[item.kind];

  const occ = { date, origin: origin ?? date };
  const today = todayKey();

  async function toTomorrow() {
    const target = addDays(date > today && !item.no_date ? date : today, 1);
    await postpone({ item, ...occ }, target);
  }

  async function swipeDelete() {
    const kids = data.items.filter((i) => i.parent_id === item.id).length;
    const what =
      item.recurrence !== "none" ? "\n반복 일정 전체가 삭제돼요." : kids ? `\n세부 할 일 ${kids}개도 함께 삭제돼요.` : "";
    if (!window.confirm(`'${item.title}'을(를) 삭제할까요?${what}`)) return;
    await removeItem(item.id);
    toast({ kind: "info", title: "삭제했어요", body: item.title });
  }

  async function swipePostpone() {
    if (item.recurrence === "none") return toTomorrow();
    await postpone({ item, ...occ }, quickPostponeTarget(item, index, date));
  }

  // 오른쪽으로 밀면 삭제, 왼쪽으로 밀면 미루기.
  const swipe = useRowSwipe(() => void swipePostpone(), () => void swipeDelete());

  // Today tab: one quick action at the far right — todos 미루기 (→), habits 실패 (✕).
  async function quickAction() {
    if (item.kind === "habit") {
      // Several times a day/week: ✕ skips only this round; a day short of its target
      // counts as missed on its own once it's over.
      if ((target > 1 || periodTarget) && !timeTarget) {
        // At the last time there's no round left: the day is given up ("1/2 실패").
        if (!periodTarget && addSkip(item.id, date, item.reminder_times, time)) {
          await failDay(item.id, date);
          toast({ kind: "info", title: "실패로 기록했어요", body: item.title });
          return;
        }
        toast({ kind: "info", title: "이번 회는 실패로 넘겼어요", body: item.title });
        return;
      }
      await setStatus(item.id, date, "failed");
      toast({ kind: "info", title: "실패로 기록했어요", body: item.title });
      return;
    }
    if (item.recurrence === "none") return toTomorrow();
    const to = quickPostponeTarget(item, index, date);
    await postpone({ item, ...occ }, to);
  }

  const radius = minimal || dense ? "rounded-xl" : "rounded-2xl";
  return (
    <div className={cx("relative", nested && "ml-6")} data-no-swipe>
    {swipe.dx !== 0 && (
      <div
        aria-hidden="true"
        className={cx(
          "absolute inset-0 flex items-center px-4 text-[13px] font-semibold text-white",
          radius,
          swipe.dx > 0 ? "justify-start bg-red-500" : "justify-end bg-accent",
          Math.abs(swipe.dx) < SWIPE_ACTION_PX && "opacity-60",
        )}
      >
        {swipe.dx > 0 ? "삭제" : item.recurrence === "none" ? "내일로" : "다음 일정"}
      </div>
    )}
    <div
      {...swipe.handlers}
      className={cx(
        "group relative touch-pan-y bg-surface px-3.5 ring-1 ring-line/70 hover:ring-line",
        swipe.dx === 0 && "transition",
        radius,
        minimal ? "py-1.5" : dense ? "py-1.5" : "py-3",
      )}
      style={swipe.dx ? { transform: `translateX(${swipe.dx}px)` } : undefined}
    >
    <div className={cx("flex items-center gap-3", handled && !footer && "opacity-70")}>
      {failed ? (
        <button
          type="button"
          role="checkbox"
          aria-checked="mixed"
          aria-label={`${item.title} 실패 표시됨 · 눌러서 완료로 바꾸기`}
          onClick={() => void (target > 1 && !timeTarget ? checkIn(item.id, date) : setDone(item.id, date, true))}
          className="grid shrink-0 place-items-center rounded-full transition-transform active:scale-90"
          style={{ width: 34, height: 34, margin: -6 }}
        >
          <span className="grid h-[22px] w-[22px] place-items-center rounded-full bg-red-500/15 text-red-500 ring-2 ring-red-500/70">
            <IconX width={13} height={13} strokeWidth={3} />
          </span>
        </button>
      ) : (target > 1 && !done) || timeTarget ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={done ? true : count > 0 ? "mixed" : false}
          aria-label={
            timeTarget
              ? `${item.title} ${formatProgress(item, count, target)} · 눌러서 시간 기록`
              : `${item.title} ${count}/${target}회 · 눌러서 1회 추가`
          }
          onClick={() => (timeTarget ? setTimeLog(true) : void checkIn(item.id, date))}
          className="grid shrink-0 place-items-center rounded-full transition-transform active:scale-90"
          style={{ width: 34, height: 34, margin: -6 }}
        >
          <span
            className="grid h-[22px] w-[22px] place-items-center rounded-full"
            style={{
              background: `conic-gradient(${color} ${Math.min(1, count / target) * 360}deg, color-mix(in srgb, ${color} 22%, transparent) 0)`,
            }}
          >
            {done ? (
              <IconCheck width={13} height={13} strokeWidth={3} className="text-white" />
            ) : (
              <span
                className="grid h-[16px] w-[16px] place-items-center rounded-full bg-surface text-[9.5px] font-bold tracking-tighter"
                style={{ color }}
              >
                {timeTarget ? (item.target_unit === "hour" ? Math.round((count / 60) * 10) / 10 : count) : count}
              </span>
            )}
          </span>
        </button>
      ) : (
        <CheckCircle
          checked={done}
          color={color}
          onChange={(v) => {
            if (!v && periodTarget && dayCount === 0) {
              toast({ kind: "info", title: `${periodNow} 목표를 이미 채웠어요`, body: "기록한 날의 체크를 취소해 주세요" });
              return;
            }
            if (!v && periodTarget) return void setCount(item.id, date, dayCount - 1);
            void setDone(item.id, date, v);
          }}
          label={`${item.title} ${done ? "완료 취소" : "완료"}`}
        />
      )}
      <button
        type="button"
        onClick={() => openItem({ item, occurrence: occ })}
        className="min-w-0 flex-1 text-left"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {minimal && time && (
            <span className="shrink-0 text-[12.5px] font-semibold text-muted tabular-nums">{time}</span>
          )}
          {showKind && (
            <span
              className="shrink-0 rounded-md px-1.5 py-px text-[11.5px] font-semibold"
              style={{ background: `${KIND_COLOR[item.kind]}1a`, color: KIND_COLOR[item.kind] }}
            >
              {item.kind === "todo" ? "할일" : "습관"}
            </span>
          )}
          <div
            className={cx(
              "min-w-0 truncate text-[15px] font-medium transition-colors",
              handled && "text-muted line-through decoration-2",
            )}
            style={done ? { textDecorationColor: color } : failed ? { textDecorationColor: "#ef4444" } : undefined}
          >
            {item.title}
          </div>
          {link && (
            <span
              role="link"
              tabIndex={0}
              aria-label="메모의 링크 열기"
              className="-my-1 shrink-0 rounded-full p-1 text-accent hover:bg-accent-soft"
              onClick={(e) => {
                e.stopPropagation();
                window.open(link, "_blank", "noopener,noreferrer");
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.stopPropagation();
                e.preventDefault();
                window.open(link, "_blank", "noopener,noreferrer");
              }}
            >
              <IconLink width={14} height={14} />
            </span>
          )}
          {minimal && streak !== undefined && streak > 0 && (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-[11.5px] font-semibold text-orange-500">
              <IconFlame width={12} height={12} />
              {streak}
              {periodTarget ? { week: "주", month: "개월", year: "년", day: "일" }[item.target_period!] : "일"} 연속
            </span>
          )}
        </div>
        {minimal ? (
          (showDate || failed) && (
            <div className="mt-0.5 flex items-center gap-x-2.5 text-[11.5px] whitespace-nowrap text-muted">
              {showDate && <span className={cx(overdue && "font-semibold text-red-500")}>{relativeLabel(date)}</span>}
              {failed && <span className="font-semibold text-red-500">{failLabel}</span>}
            </div>
          )
        ) : (
        <div className="mt-0.5 flex items-center gap-x-2.5 overflow-hidden text-[11.5px] whitespace-nowrap text-muted [&>*]:shrink-0">
          {parentItem && !nested && (
            <span className="inline-flex min-w-0 !shrink items-center gap-0.5">
              ↳ <span className="truncate">{parentItem.title}</span>
            </span>
          )}
          {item.kind === "todo" && item.priority && (
            <span className="font-semibold" style={{ color: PRIORITIES[item.priority].color }}>
              {PRIORITIES[item.priority].label}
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
          {item.reminder_times.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <IconBell width={12} height={12} />
              {item.reminder_times.length > 2
                ? `${item.reminder_times[0]} 외 ${item.reminder_times.length - 1}회`
                : item.reminder_times.join(", ")}
            </span>
          )}
          {(target > 1 || periodTarget) && !failed && (
            <span className="font-semibold" style={{ color }}>
              {periodNow ? `${periodNow} ` : ""}
              {formatProgress(item, count, target)}
            </span>
          )}
          {failed && <span className="font-semibold text-red-500">{failLabel}</span>}
          {!hideGoal &&
            goals.map((g) => (
              // Goals go last and shrink (with …) so the row stays two lines.
              <span key={g.id} className="inline-flex min-w-0 !shrink items-center gap-1">
                <GoalDot color={g.color} size={7} />
                <span className="truncate">{g.title}</span>
              </span>
            ))}
          {streak !== undefined && streak > 0 && (
            <span className="inline-flex items-center gap-0.5 font-semibold text-orange-500">
              <IconFlame width={12} height={12} />
              {streak}
              {periodTarget ? { week: "주", month: "개월", year: "년", day: "일" }[item.target_period!] : "일"} 연속
            </span>
          )}
        </div>
        )}
        {extra}
      </button>

      {subs.length > 0 && (
        <button
          type="button"
          aria-expanded={subsOpen}
          aria-label={`세부 할 일 ${subsDone}/${subs.length} ${subsOpen ? "접기" : "펼치기"}`}
          onClick={() => setSubsOpen((o) => !o)}
          className={cx(
            "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11.5px] font-semibold tabular-nums transition",
            subsOpen ? "bg-surface-2 text-fg" : "text-muted hover:bg-surface-2",
          )}
          style={subsDone === subs.length ? { color } : undefined}
        >
          <IconChecklist width={14} height={14} />
          {subsDone}/{subs.length}
        </button>
      )}
        <div className="grid w-8 shrink-0 place-items-center">
          {!handled && (
            <button
              type="button"
              aria-label={item.kind === "habit" ? `${item.title} 실패` : `${item.title} 미루기`}
              onClick={() => void quickAction()}
              className={cx(
                "-mr-1.5 rounded-full p-1.5 transition hover:bg-surface-2 active:scale-90",
                item.kind === "habit" ? "text-red-500/70 hover:text-red-500" : "text-muted hover:text-fg",
              )}
            >
              {item.kind === "habit" ? (
                <IconX width={18} height={18} strokeWidth={2.5} />
              ) : (
                <IconArrowRight width={18} height={18} />
              )}
            </button>
          )}
        </div>
    </div>
    {subsOpen && subs.length > 0 && (
      <ul className="mt-2 ml-[30px] space-y-0.5 border-l border-line pl-2.5">
        {subs.map((s) => {
          const on = subIsDone(s);
          return (
            <li key={s.id} className="flex items-center gap-1">
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                aria-label={`${s.title} ${on ? "완료 취소" : "완료"}`}
                onClick={() => void setDone(s.id, subDate(s), !on)}
                className="grid h-7 w-7 shrink-0 place-items-center rounded-full"
              >
                <span
                  className="grid h-4 w-4 place-items-center rounded-full transition"
                  style={on ? { background: color } : { boxShadow: "inset 0 0 0 1.5px var(--color-line)" }}
                >
                  {on && <IconCheck width={10} height={10} strokeWidth={3.5} className="text-white" />}
                </span>
              </button>
              <button
                type="button"
                onClick={() => openItem({ item: s, occurrence: { date: subDate(s), origin: subDate(s) } })}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-left text-[13.5px] hover:bg-surface-2"
              >
                <span className={cx("min-w-0 truncate", on && "text-muted line-through")}>{s.title}</span>
                <span className="ml-auto shrink-0 text-[11px] text-muted">
                  {s.no_date ? "" : s.recurrence !== "none" ? recurrenceText(s) : relativeLabel(s.date)}
                  {s.start_time ? ` · ${s.start_time}` : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    )}
    {footer}
    {timeLog && <TimeLogSheet item={item} date={date} onClose={() => setTimeLog(false)} />}
    </div>
    </div>
  );
}
