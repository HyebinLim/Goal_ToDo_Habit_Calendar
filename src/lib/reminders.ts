import type { Occurrence } from "./types";
import { timeToMinutes } from "./date";
import { targetOf } from "./recurrence";

/** Reminders missed by up to this many minutes (app closed, server run late) still fire. */
export const GRACE_MINUTES = 15;

export interface DueReminder {
  key: string; // `${item_id}|${date}|${HH:MM}`; also the notification tag
  occ: Occurrence;
  title: string;
  body: string;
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
    if (occ.done && (item.reminder_times.length <= 1 || targetOf(item) > 1)) continue;
    item.reminder_times.forEach((time, i) => {
      const t = timeToMinutes(time);
      if (t === null || now < t || now - t > GRACE_MINUTES) return;
      const label = item.kind === "todo" ? "할 일" : "습관";
      const count =
        targetOf(item) > 1
          ? ` · ${occ.count}/${targetOf(item)}회`
          : item.reminder_times.length > 1
            ? ` (${i + 1}/${item.reminder_times.length})`
            : "";
      const body = item.start_time
        ? `${label} · ${item.start_time}${item.end_time ? `~${item.end_time}` : ""}${count}`
        : `${label} 알림${count}`;
      out.push({ key: `${item.id}|${date}|${time}`, occ, title: item.title, body });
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
