"use client";

import { addSkip, readSkips } from "@/lib/skips";
import { listTimeOf } from "@/lib/reminders";
import { useCallback, useEffect, useState } from "react";
import type { CompletionStatus, Item } from "@/lib/types";
import { addDays, formatKoreanDate, relativeLabel, todayKey } from "@/lib/date";
import { checkInLabel, checkInToast, countOf, isPeriodTarget, nextOccurrence, quickPostponeTarget, targetOf } from "@/lib/recurrence";
import { useData } from "./providers/DataProvider";
import { useToast } from "./providers/ToastProvider";
import { Modal, btn, cx, inputCls } from "./ui";

/** Which occurrence a reminder was about. */
export interface ReminderRef {
  itemId: string;
  date: string;
  origin: string;
  /** Opened from a calendar block (titled 일정 instead of 알림). */
  fromCalendar?: boolean;
}

type Request = ReminderRef & { action: "open" | "postpone" | "done" | "fail" };

const OPEN_EVENT = "gthc:open-reminder";

/** Open the 완료 / 실패 / 연기 sheet for an occurrence (used by in-app reminder toasts). */
/** ✕ on a several-times item: skip the round it is at now. */
/** Returns true at the day's last time (then the day is given up). Not for "주에 N번" items. */
function skipRound(item: Item, date: string, count: number): boolean {
  if (isPeriodTarget(item)) return false;
  const now = new Date();
  const time = listTimeOf(
    { item, date, count },
    todayKey(),
    now.getHours() * 60 + now.getMinutes(),
    readSkips()[`${item.id}|${date}`] ?? 0,
  );
  return addSkip(item.id, date, item.reminder_times, time);
}

export function openReminderSheet(ref: ReminderRef) {
  window.dispatchEvent(new CustomEvent<Request>(OPEN_EVENT, { detail: { ...ref, action: "open" } }));
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function parse(raw: unknown): Request | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const action = r.action;
  if (action !== "open" && action !== "postpone" && action !== "done" && action !== "fail") return null;
  if (typeof r.itemId !== "string" || typeof r.date !== "string" || !DATE.test(r.date)) return null;
  const origin = typeof r.origin === "string" && DATE.test(r.origin) ? r.origin : r.date;
  return { action, itemId: r.itemId, date: r.date, origin, fromCalendar: r.fromCalendar === true };
}

/**
 * Handles what a reminder notification asks for:
 *  - messages from the service worker (notification buttons / taps),
 *  - `/?ra=…&item=…&date=…` when a tap had to open the app,
 *  - the 연기 button on in-app reminder toasts.
 * 완료 / 실패 are applied directly; otherwise a sheet lets the user complete,
 * fail, or pick a date to postpone to.
 */
export function ReminderActions() {
  const { ready, data, index, setStatus, checkIn, failDay, postpone, reload, occurrencesOn } = useData();
  const toast = useToast();
  const [queue, setQueue] = useState<Request[]>([]);
  const [sheet, setSheet] = useState<ReminderRef | null>(null);

  const enqueue = useCallback((r: Request | null) => {
    if (r) setQueue((q) => [...q, r]);
  }, []);

  // Service worker messages + in-app requests.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const msg = e.data as { type?: string } | null;
      if (msg?.type === "gthc-sync") void reload();
      else if (msg?.type === "gthc-reminder") enqueue(parse(msg));
    };
    const onOpen = (e: Event) => enqueue(parse((e as CustomEvent<Request>).detail));
    navigator.serviceWorker?.addEventListener("message", onMessage);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      navigator.serviceWorker?.removeEventListener("message", onMessage);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [enqueue, reload]);

  // Opened from a notification while the app was closed.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (!p.has("ra")) return;
    const r = parse({ action: p.get("ra"), itemId: p.get("item"), date: p.get("date"), origin: p.get("origin") });
    window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the launch URL
    enqueue(r);
  }, [enqueue]);

  // Process requests once data is loaded.
  useEffect(() => {
    if (!ready || queue.length === 0) return;
    const [next, ...rest] = queue;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- draining a queue of external events
    setQueue(rest);
    const item = data.items.find((i) => i.id === next.itemId);
    if (!item) {
      toast({ kind: "error", title: "항목을 찾지 못했어요", body: "삭제되었을 수 있어요." });
      return;
    }
    if (next.action === "done") {
      void checkIn(item.id, next.date);
      toast({ kind: "info", title: checkInToast(item), body: item.title });
      return;
    }
    if (next.action === "fail") {
      // Several check-ins needed: a miss only skips this time, the day stays open.
      if (targetOf(item) > 1) {
        if (skipRound(item, next.date, countOf(index, item, next.date))) {
          void failDay(item.id, next.date);
          toast({ kind: "info", title: "실패로 기록했어요", body: item.title });
        } else toast({ kind: "info", title: "이번 회는 실패로 넘겼어요", body: item.title });
        return;
      }
      void setStatus(item.id, next.date, "failed");
      toast({ kind: "info", title: "실패로 기록했어요", body: item.title });
      return;
    }
    if (next.action === "postpone") {
      // A todo's 미루기 button: the next scheduled day, or tomorrow.
      const to = quickPostponeTarget(item, index, next.date);
      void postpone({ item, date: next.date, origin: next.origin }, to);
      toast({
        kind: "info",
        title: item.recurrence === "none" ? `${relativeLabel(to)}로 미뤘어요` : "다음 일정으로 미뤘어요",
        body: item.title,
      });
      return;
    }
    setSheet({ itemId: next.itemId, date: next.date, origin: next.origin, fromCalendar: next.fromCalendar });
  }, [ready, queue, data.items, index, postpone, setStatus, checkIn, failDay, toast]);

  const item = sheet ? data.items.find((i) => i.id === sheet.itemId) : undefined;
  const occ =
    sheet && item
      ? occurrencesOn(sheet.date).find((o) => o.item.id === item.id && o.origin === sheet.origin) ??
        occurrencesOn(sheet.date).find((o) => o.item.id === item.id)
      : undefined;
  const recorded: CompletionStatus | null = occ?.done ? "done" : occ?.failed ? "failed" : null;
  return (
    <Modal open={Boolean(sheet && item)} onClose={() => setSheet(null)} title={sheet?.fromCalendar ? "일정" : "알림"} centered>
      {sheet && item && (
        <ReminderSheet
          key={`${sheet.itemId}|${sheet.date}`}
          title={item.title}
          time={compactTimeRange(occ?.item.start_time ?? item.start_time, occ?.item.end_time ?? item.end_time)}
          sheet={sheet}
          nextDate={item.recurrence === "none" ? null : nextOccurrence(item, index, addDays(sheet.date, 1))}
          isHabit={item.kind === "habit"}
          recorded={recorded}
          failLabel={targetOf(item) > 1 ? "❌ 이번 회 실패" : "❌ 실패"}
          doneLabel={checkInLabel(item, countOf(index, item, sheet.date))}
          onStatus={async (status) => {
            setSheet(null);
            if (status === null) {
              await setStatus(item.id, sheet.date, null);
              toast({ kind: "info", title: recorded === "failed" ? "실패를 취소했어요" : "완료를 취소했어요", body: item.title });
              return;
            }
            let counted = targetOf(item) > 1;
            if (status === "done") await checkIn(item.id, sheet.date);
            else if (!counted) await setStatus(item.id, sheet.date, status);
            else if (skipRound(item, sheet.date, countOf(index, item, sheet.date))) {
              // Last time of the day: nothing left to skip to.
              await failDay(item.id, sheet.date);
              counted = false;
            }
            toast({
              kind: "info",
              title:
                status === "failed"
                  ? counted
                    ? "이번 회는 실패로 넘겼어요"
                    : "실패로 기록했어요"
                  : counted
                    ? checkInToast(item)
                    : "완료로 기록했어요",
              body: item.title,
            });
          }}
          onPostpone={async (to) => {
            setSheet(null);
            await postpone({ item, date: sheet.date, origin: sheet.origin }, to);
            const next = item.recurrence !== "none" && to === nextOccurrence(item, index, addDays(sheet.date, 1));
            const verb = to < sheet.date ? "당겼어요" : "미뤘어요";
            toast({ kind: "info", title: `${next ? "다음 일정으로" : `${relativeLabel(to)}로`} ${verb}`, body: item.title });
          }}
        />
      )}
    </Modal>
  );
}

/** "오후 7:15 – 8:15", or "오전 11:30 – 오후 12:30" across noon. */
function compactTimeRange(start: string | null, end: string | null): string | null {
  if (!start) return null;
  const parts = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return { ampm: h < 12 ? "오전" : "오후", hm: `${h % 12 === 0 ? 12 : h % 12}:${String(m || 0).padStart(2, "0")}` };
  };
  const s = parts(start);
  if (!end) return `${s.ampm} ${s.hm}`;
  const e = parts(end);
  return `${s.ampm} ${s.hm} – ${e.ampm === s.ampm ? "" : `${e.ampm} `}${e.hm}`;
}

function ReminderSheet({
  title,
  time,
  doneLabel,
  failLabel,
  sheet,
  nextDate,
  onStatus,
  onPostpone,
  isHabit,
  recorded,
}: {
  title: string;
  time: string | null;
  doneLabel: string;
  failLabel: string;
  sheet: ReminderRef;
  nextDate: string | null;
  onStatus: (s: CompletionStatus | null) => void;
  onPostpone: (to: string) => void;
  isHabit: boolean;
  /** Already completed / failed: the only action is to undo it. */
  recorded: CompletionStatus | null;
}) {
  const today = todayKey();
  const base = sheet.date > today ? sheet.date : today;
  const [custom, setCustom] = useState(addDays(base, 1));
  const [pickDate, setPickDate] = useState(false);
  const chip = "justify-center px-2 whitespace-nowrap";
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 truncate text-base font-semibold">{title}</div>
        {time && (
          <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted tabular-nums">
            {time}
          </span>
        )}
      </div>

      {recorded ? (
        <button type="button" className={cx(btn.outline, "w-full")} onClick={() => onStatus(null)}>
          ↩ {recorded === "failed" ? "실패 취소" : "완료 취소"}
        </button>
      ) : (
      <>
      <div className={cx("grid gap-2", isHabit && "grid-cols-2")}>
        <button type="button" className={btn.primary} onClick={() => onStatus("done")}>
          {doneLabel}
        </button>
        {isHabit && (
        <button
          type="button"
          className={cx(btn.outline, "text-red-500")}
          onClick={() => onStatus("failed")}
        >
          {failLabel}
        </button>
        )}
      </div>

      {!isHabit && (
      <div className="space-y-2.5 rounded-2xl bg-surface-2/60 p-3.5">
        <div className="text-sm font-medium">📅 미루기</div>
        <div className={cx("grid gap-1.5", sheet.date !== today ? "grid-cols-3" : "grid-cols-2")}>
          {sheet.date !== today && (
            <button type="button" className={cx(btn.outline, chip)} onClick={() => onPostpone(today)}>
              오늘
            </button>
          )}
          {/* A one-off todo's "next" is the following day. */}
          <button type="button" className={cx(btn.outline, chip)} onClick={() => onPostpone(nextDate ?? addDays(base, 1))}>
            다음 일정
          </button>
          <button
            type="button"
            aria-expanded={pickDate}
            className={cx(btn.outline, chip, pickDate && "border-accent bg-accent-soft text-accent")}
            onClick={() => setPickDate((v) => !v)}
          >
            날짜 선택
          </button>
        </div>
        {nextDate && <p className="text-xs text-muted">다음 일정: {formatKoreanDate(nextDate)}</p>}
        {pickDate && (
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="옮길 날짜"
              className={cx(inputCls, "min-w-0 flex-1 py-1.5")}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
            />
            <button
              type="button"
              className={cx(btn.primary, "shrink-0 whitespace-nowrap")}
              disabled={!DATE.test(custom) || custom === sheet.date}
              onClick={() => onPostpone(custom)}
            >
              이동
            </button>
          </div>
        )}
      </div>
      )}
      </>
      )}
    </div>
  );
}
