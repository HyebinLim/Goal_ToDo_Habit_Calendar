import type { Item, Occurrence } from "./types";
import { timeToMinutes } from "./date";
import { formatProgress, isPeriodTarget, isTimeTarget, targetOf } from "./recurrence";

/** Reminders missed by up to this many minutes (app closed, server run late) still fire. */
export const GRACE_MINUTES = 15;

/**
 * The OS notification's tag: one per item and day (`todo-<id>-<date>` / `habit-<id>-<date>`),
 * so the day's later reminder replaces the earlier one and it can be found to close it.
 */
export function reminderTag(kind: string, itemId: string, date: string): string {
  return `${kind === "habit" ? "habit" : "todo"}-${itemId}-${date}`;
}

export interface DueReminder {
  key: string; // `${item_id}|${date}|${HH:MM}`: marks this reminder as sent
  /** The notification tag (reminderTag). */
  tag: string;
  occ: Occurrence;
  title: string;
  body: string;
  /** The day's last reminder time: a skip (❌) then gives up the day. */
  last: boolean;
}

/**
 * When an item rings: its own reminder times, or its start time when none are set.
 * Each time rings once (a reminder at the start time doesn't ring twice).
 */
export function reminderTimesOf(item: Pick<Item, "reminder_times" | "start_time">): string[] {
  const own = item.reminder_times.map((t) => t.slice(0, 5));
  const list = own.length ? own : item.start_time ? [item.start_time.slice(0, 5)] : [];
  return [...new Set(list)];
}

/**
 * Reminders of the given day's occurrences that are due at `now` (minutes since midnight).
 * Once the day is complete (or failed) reminders stop, except items with several reminders
 * and no count target, which keep nudging at each time.
 */
export function dueReminders(occurrences: Occurrence[], date: string, now: number): DueReminder[] {
  const out: DueReminder[] = [];
  for (const occ of occurrences) {
    const { item } = occ;
    if (occ.failed) continue;
    const times = reminderTimesOf(item);
    // Done for the day (all its check-ins made): the remaining reminders aren't needed.
    if (occ.done) continue;
    times.forEach((time, i) => {
      const t = timeToMinutes(time);
      if (t === null || now < t || now - t > GRACE_MINUTES) return;
      const label = item.kind === "todo" ? "할 일" : "습관";
      const count =
        targetOf(item) > 1
          ? ` · ${formatProgress(item, occ.count, targetOf(item))}`
          : times.length > 1
            ? ` (${i + 1}/${times.length})`
            : "";
      const body = item.start_time
        ? `${label} · ${item.start_time.slice(0, 5)}${item.end_time ? `~${item.end_time.slice(0, 5)}` : ""}${count}`
        : `${label} 알림${count}`;
      out.push({ key: `${item.id}|${date}|${time}`, tag: reminderTag(item.kind, item.id, date), occ, title: item.title, body, last: i === times.length - 1 });
    });
  }
  return out;
}

/** Today's date and the minutes since midnight in a time zone. */
export function nowInZone(timeZone: string, at = new Date()): { date: string; minutes: number } {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(at)
        .map((p) => [p.type, p.value]),
    );
    return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
  } catch {
    return nowInZone("UTC", at);
  }
}

/**
 * The time an occurrence is "at" in lists: its start time, else its next reminder.
 * With several reminders, check-ins done or skipped so far, and times already past today, move it
 * on ("하루 2번", 1 done → the 2nd time);
 * otherwise, on today, it is the next reminder not yet past.
 */
export function listTimeOf(
  occ: Pick<Occurrence, "item" | "count" | "date">,
  today: string,
  nowMin: number,
  /** Rounds skipped so far: the index of the first round not skipped. */
  skipped = 0,
): string | null {
  const { item } = occ;
  if (item.start_time) return item.start_time.slice(0, 5);
  const times = [...new Set(item.reminder_times.map((t) => t.slice(0, 5)))].sort();
  if (times.length <= 1) return times[0] ?? null;
  if (targetOf(item) > 1 && !isTimeTarget(item) && !isPeriodTarget(item)) {
    // Rounds checked move it on, and so do times already past today and rounds skipped (✕).
    const past = occ.date === today ? times.filter((t) => (timeToMinutes(t) ?? 0) < nowMin).length : 0;
    return times[Math.min(Math.max(occ.count, past, skipped), times.length - 1)];
  }
  if (occ.date !== today) return times[0];
  return times.find((t) => (timeToMinutes(t) ?? 0) >= nowMin) ?? times[times.length - 1];
}
