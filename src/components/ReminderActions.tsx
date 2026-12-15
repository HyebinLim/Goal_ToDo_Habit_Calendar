"use client";

import { useCallback, useEffect, useState } from "react";
import type { CompletionStatus } from "@/lib/types";
import { addDays, formatKoreanDate, relativeLabel, todayKey } from "@/lib/date";
import { checkInLabel, checkInToast, countOf, nextOccurrence, quickPostponeTarget, targetOf } from "@/lib/recurrence";
import { useData } from "./providers/DataProvider";
import { useEditor } from "./providers/EditorProvider";
import { useToast } from "./providers/ToastProvider";
import { Modal, btn, cx, inputCls } from "./ui";

/** Which occurrence a reminder was about. */
export interface ReminderRef {
  itemId: string;
  date: string;
  origin: string;
  /** Opened from a calendar block: shows 편집 and lets a record be undone. */
  fromCalendar?: boolean;
}

type Request = ReminderRef & { action: "open" | "postpone" | "done" | "fail" };

const OPEN_EVENT = "gthc:open-reminder";

/** Open the 완료 / 실패 / 연기 sheet for an occurrence (used by in-app reminder toasts). */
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
  const { ready, data, index, setStatus, checkIn, postpone, reload, occurrencesOn } = useData();
  const { openItem } = useEditor();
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
        toast({ kind: "info", title: "이번 회는 실패로 넘겼어요", body: item.title });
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
  }, [ready, queue, data.items, index, postpone, setStatus, checkIn, toast]);

  const item = sheet ? data.items.find((i) => i.id === sheet.itemId) : undefined;
  const occ =
    sheet?.fromCalendar && item
      ? occurrencesOn(sheet.date).find((o) => o.item.id === item.id && o.origin === sheet.origin)
      : undefined;
  const recorded = occ ? occ.done || occ.failed || occ.count > 0 : false;
  return (
    <Modal open={Boolean(sheet && item)} onClose={() => setSheet(null)} title={sheet?.fromCalendar ? "일정" : "알림"}>
      {sheet && item && (
        <ReminderSheet
          key={`${sheet.itemId}|${sheet.date}`}
          title={item.title}
          sheet={sheet}
          nextDate={item.recurrence === "none" ? null : nextOccurrence(item, index, addDays(sheet.date, 1))}
          failLabel={targetOf(item) > 1 ? "❌ 이번 회 실패" : "❌ 실패"}
          doneLabel={checkInLabel(item, countOf(index, item, sheet.date))}
          onStatus={async (status) => {
            setSheet(null);
            const counted = targetOf(item) > 1;
            if (status === "done") await checkIn(item.id, sheet.date);
            else if (!counted) await setStatus(item.id, sheet.date, status);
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
          onEdit={
            sheet.fromCalendar
              ? () => {
                  setSheet(null);
                  openItem({ item, occurrence: { date: sheet.date, origin: sheet.origin } });
                }
              : undefined
          }
          onClear={
            recorded
              ? async () => {
                  setSheet(null);
                  await setStatus(item.id, sheet.date, null);
                  toast({ kind: "info", title: "기록을 지웠어요", body: item.title });
                }
              : undefined
          }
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

function ReminderSheet({
  title,
  doneLabel,
  failLabel,
  sheet,
  nextDate,
  onStatus,
  onPostpone,
  onEdit,
  onClear,
}: {
  title: string;
  doneLabel: string;
  failLabel: string;
  sheet: ReminderRef;
  nextDate: string | null;
  onStatus: (s: CompletionStatus) => void;
  onPostpone: (to: string) => void;
  onEdit?: () => void;
  onClear?: () => void;
}) {
  const today = todayKey();
  const base = sheet.date > today ? sheet.date : today;
  const [custom, setCustom] = useState(addDays(base, 1));
  const [pickDate, setPickDate] = useState(false);
  const chip = "justify-center px-2 whitespace-nowrap";
  return (
    <div className="space-y-4">
      <div>
        <div className="text-base font-semibold">{title}</div>
        <div className="mt-0.5 text-xs text-muted">{formatKoreanDate(sheet.date)}</div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={btn.primary} onClick={() => onStatus("done")}>
          {doneLabel}
        </button>
        <button
          type="button"
          className={cx(btn.outline, "text-red-500")}
          onClick={() => onStatus("failed")}
        >
          {failLabel}
        </button>
      </div>

      <div className="space-y-2.5 rounded-2xl bg-surface-2/60 p-3.5">
        <div className="text-sm font-medium">📅 미루기</div>
        <div className="grid grid-cols-3 gap-1.5">
          <button type="button" className={cx(btn.outline, chip)} onClick={() => onPostpone(addDays(base, 1))}>
            내일
          </button>
          {nextDate !== null && (
            <button type="button" className={cx(btn.outline, chip)} onClick={() => onPostpone(nextDate)}>
              다음 일정
            </button>
          )}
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

      {(onEdit || onClear) && (
        <div className="flex gap-2">
          {onClear && (
            <button type="button" className={cx(btn.ghost, "flex-1")} onClick={onClear}>
              기록 지우기
            </button>
          )}
          {onEdit && (
            <button type="button" className={cx(btn.outline, "flex-1")} onClick={onEdit}>
              ✏️ 편집
            </button>
          )}
        </div>
      )}
    </div>
  );
}
