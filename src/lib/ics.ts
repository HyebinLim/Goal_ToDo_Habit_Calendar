import type { AppData, Item } from "./types";
import { addDays, minutesToTime, timeToMinutes } from "./date";
import { buildIndex, occurrencesOn, recurrenceText } from "./recurrence";

/** Days of history / future included in the feed. */
export const FEED_PAST_DAYS = 30;
export const FEED_FUTURE_DAYS = 120;

/** "YYYY-MM-DD" for "now" in an IANA time zone (server runs in UTC). */
export function todayInZone(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function escapeText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Fold lines longer than 75 octets (RFC 5545 §3.1) without splitting UTF-8 characters. */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let cur = "";
  let curBytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation lines start with a space
    if (curBytes + b > limit) {
      parts.push(cur);
      cur = "";
      curBytes = 0;
    }
    cur += ch;
    curBytes += b;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}

const compactDate = (key: string) => key.replace(/-/g, "");
const compactTime = (hhmm: string) => `${hhmm.replace(":", "")}00`;

function utcStamp(d = new Date()): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export interface FeedOptions {
  timeZone: string;
  appUrl: string;
  calendarName?: string;
}

export function buildIcs(
  data: AppData,
  goalTitles: Map<string, string>,
  { timeZone, appUrl, calendarName = "목표 · 할 일 · 습관" }: FeedOptions,
): string {
  const index = buildIndex(data);
  const today = todayInZone(timeZone);
  const stamp = utcStamp();
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//goal-todo-habit//KO",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(calendarName)}`,
    `X-WR-TIMEZONE:${timeZone}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];

  const describe = (item: Item) => {
    const parts = [item.kind === "todo" ? "할 일" : "습관"];
    if (item.goal_id && goalTitles.has(item.goal_id)) parts.push(`목표: ${goalTitles.get(item.goal_id)}`);
    if (item.recurrence !== "none") parts.push(`반복: ${recurrenceText(item)}`);
    return [parts.join(" · "), item.note ?? "", `${appUrl}/`].filter(Boolean).join("\n");
  };

  for (let i = -FEED_PAST_DAYS; i <= FEED_FUTURE_DAYS; i++) {
    const date = addDays(today, i);
    for (const occ of occurrencesOn(data, index, date)) {
      const { item } = occ;
      const prefix = occ.done ? "✅ " : item.kind === "habit" ? "🔁 " : "";
      lines.push("BEGIN:VEVENT");
      // Keyed by the rule date, so a postponed occurrence moves instead of duplicating.
      lines.push(`UID:${item.id}-${compactDate(occ.origin)}@goal-todo-habit`);
      lines.push(`DTSTAMP:${stamp}`);
      const start = timeToMinutes(item.start_time);
      if (start !== null) {
        const endMin = timeToMinutes(item.end_time) ?? Math.min(start + 30, 24 * 60 - 1);
        lines.push(`DTSTART;TZID=${timeZone}:${compactDate(date)}T${compactTime(minutesToTime(start))}`);
        lines.push(`DTEND;TZID=${timeZone}:${compactDate(date)}T${compactTime(minutesToTime(endMin))}`);
      } else {
        lines.push(`DTSTART;VALUE=DATE:${compactDate(date)}`);
        lines.push(`DTEND;VALUE=DATE:${compactDate(addDays(date, 1))}`);
      }
      lines.push(`SUMMARY:${escapeText(prefix + item.title)}`);
      lines.push(`DESCRIPTION:${escapeText(describe(item))}`);
      lines.push(`CATEGORIES:${item.kind === "todo" ? "할 일" : "습관"}`);
      lines.push("TRANSP:TRANSPARENT"); // don't mark the time as "busy"
      lines.push("END:VEVENT");
    }
  }

  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
