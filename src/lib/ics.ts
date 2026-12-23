import type { AppData, Item } from "./types";
import { addDays, dayOfWeek, fromKey, minutesToTime, timeToMinutes } from "./date";
import { buildIndex, nthOfMonth, recurrenceText, ruleOccurs, activeOverrides, spanEnd } from "./recurrence";
import { holidayDates } from "./holidays";

/**
 * How far back ✅ marks are written. Recurring items themselves are sent as
 * repeat rules (RRULE), so they appear for their whole lifetime with no range
 * limit; only the per-day "done" exceptions are bounded to keep the feed small.
 */
export const DONE_HISTORY_DAYS = 365;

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

/** UTC instant for a wall-clock date/time in `timeZone`. */
function zonedToUtc(dateKey: string, hhmm: string, timeZone: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm, 59);
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
      })
        .formatToParts(new Date(guess))
        .map((p) => [p.type, p.value]),
    );
    const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return new Date(guess - (asLocal - guess));
  } catch {
    return new Date(guess);
  }
}

function escapeText(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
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
const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/** RRULE matching `ruleOccurs` in recurrence.ts (null for one-off items). */
function rrule(item: Item, timeZone: string): string | null {
  let rule: string;
  switch (item.recurrence) {
    case "none":
      return null;
    case "daily":
      rule = "FREQ=DAILY";
      break;
    case "weekdays":
      rule = "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR";
      break;
    case "custom":
      if (item.recur_days.length === 0) return null;
      rule = `FREQ=WEEKLY;BYDAY=${[...item.recur_days].sort().map((d) => BYDAY[d]).join(",")}`;
      break;
    case "weekly":
      rule = `FREQ=WEEKLY;BYDAY=${BYDAY[dayOfWeek(item.date)]}`;
      break;
    case "interval":
      rule = `FREQ=DAILY;INTERVAL=${Math.max(1, item.recur_interval ?? 1)}`;
      break;
    case "weeks": {
      const days = item.recur_days.length ? [...item.recur_days].sort() : [dayOfWeek(item.date)];
      rule = `FREQ=WEEKLY;INTERVAL=${Math.max(1, item.recur_interval ?? 1)};BYDAY=${days.map((d) => BYDAY[d]).join(",")};WKST=MO`;
      break;
    }
    case "monthly":
    case "months": {
      const day = fromKey(item.date).getDate();
      const every = item.recurrence === "months" ? `;INTERVAL=${Math.max(1, item.recur_interval ?? 1)}` : "";
      const mode = item.recurrence === "months" ? (item.recur_month_mode ?? "day") : "day";
      if (mode !== "day") {
        const pos = mode === "nth" ? nthOfMonth(item.date) : -1;
        rule = `FREQ=MONTHLY${every};BYDAY=${pos}${BYDAY[dayOfWeek(item.date)]}`;
        break;
      }
      // Day 29–31: fall back to the month's last day in shorter months (as the app does).
      rule =
        day <= 28
          ? `FREQ=MONTHLY${every};BYMONTHDAY=${day}`
          : `FREQ=MONTHLY${every};BYMONTHDAY=${Array.from({ length: day - 27 }, (_, i) => 28 + i).join(",")};BYSETPOS=-1`;
      break;
    }
  }
  if (item.end_date) {
    // Timed events need UNTIL in UTC; all-day events use a plain date.
    rule += item.start_time
      ? `;UNTIL=${utcStamp(zonedToUtc(item.end_date, "23:59", timeZone))}`
      : `;UNTIL=${compactDate(item.end_date)}`;
  }
  return rule;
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
  data = { ...data, overrides: activeOverrides(data) };
  const today = todayInZone(timeZone);
  const historyStart = addDays(today, -DONE_HISTORY_DAYS);
  const stamp = utcStamp(new Date());
  // `${item_id}|${date}` -> 'done' | 'failed', judged like the app: a day short of its
  // daily target stays open, and a "주에 N번" item shows ✅ only once that period's target is met.
  const idx = buildIndex(data);
  const status = {
    get: (key: string): "done" | "failed" | undefined =>
      idx.failed.has(key) ? "failed" : idx.done.has(key) ? "done" : undefined,
  };
  const out: string[] = [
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

  for (const item of data.items) {
    const uid = `${item.id}@goal-todo-habit`;
    // A todo over several days: one event from its first day to its last (all day without a time).
    const lastDay = spanEnd(item);
    if (lastDay) {
      const s = timeToMinutes(item.start_time);
      const e = timeToMinutes(item.end_time);
      const st = status.get(`${item.id}|${item.date}`);
      out.push(
        "BEGIN:VEVENT",
        `UID:${uid}`,
        `DTSTAMP:${stamp}`,
        s === null
          ? `DTSTART;VALUE=DATE:${compactDate(item.date)}`
          : `DTSTART;TZID=${timeZone}:${compactDate(item.date)}T${compactTime(minutesToTime(s))}`,
        s === null
          ? `DTEND;VALUE=DATE:${compactDate(addDays(lastDay, 1))}`
          : `DTEND;TZID=${timeZone}:${compactDate(lastDay)}T${compactTime(minutesToTime(e ?? 24 * 60 - 1))}`,
        `SUMMARY:${escapeText((st === "done" ? "✅ " : st === "failed" ? "❌ " : "") + item.title)}`,
        `DESCRIPTION:${escapeText(["할 일", item.note ?? "", `${appUrl}/`].filter(Boolean).join("\n"))}`,
        "CATEGORIES:할 일",
        "TRANSP:TRANSPARENT",
        "END:VEVENT",
      );
      continue;
    }
    const start = timeToMinutes(item.start_time);
    // Like the app's calendar: only items with a time span (start time) are shown.
    if (start === null || item.no_date) continue;
    const timed = true;
    const end = timed ? (timeToMinutes(item.end_time) ?? Math.min(start + 30, 24 * 60 - 1)) : 0;

    const when = (date: string, prop: "DTSTART" | "DTEND" | "RECURRENCE-ID" | "EXDATE", own?: { start: number; end: number }) => {
      if (timed) {
        const t = prop === "DTEND" ? (own?.end ?? end) : (own?.start ?? start);
        return `${prop};TZID=${timeZone}:${compactDate(date)}T${compactTime(minutesToTime(t))}`;
      }
      return `${prop};VALUE=DATE:${compactDate(prop === "DTEND" ? addDays(date, 1) : date)}`;
    };

    const title = (st: string | undefined) =>
      escapeText((st === "done" ? "✅ " : st === "failed" ? "❌ " : item.kind === "habit" ? "🔁 " : "") + item.title);

    const parts = [item.kind === "todo" ? "할 일" : "습관"];
    const goalNames = item.goal_ids.map((g) => goalTitles.get(g)).filter(Boolean);
    if (goalNames.length) parts.push(`목표: ${goalNames.join(", ")}`);
    if (item.recurrence !== "none") parts.push(`반복: ${recurrenceText(item)}`);
    const description = escapeText([parts.join(" · "), item.note ?? "", `${appUrl}/`].filter(Boolean).join("\n"));

    const event = (lines: string[]) => {
      out.push(
        "BEGIN:VEVENT",
        `UID:${uid}`,
        `DTSTAMP:${stamp}`,
        ...lines,
        `DESCRIPTION:${description}`,
        `CATEGORIES:${item.kind === "todo" ? "할 일" : "습관"}`,
        "TRANSP:TRANSPARENT", // don't mark the time as "busy"
        "END:VEVENT",
      );
    };

    const rule = rrule(item, timeZone);
    if (!rule) {
      event([when(item.date, "DTSTART"), when(item.date, "DTEND"), `SUMMARY:${title(status.get(`${item.id}|${item.date}`))}`]);
      continue;
    }

    // Several occurrences moved onto the same day show as one there, as in the app:
    // the day's own occurrence stays (if it wasn't moved away), otherwise the first one moved in.
    // The others are simply dropped from the series.
    const mine = data.overrides.filter((o) => o.item_id === item.id && ruleOccurs(item, o.from_date));
    const movedAway = new Set(mine.filter((o) => o.to_date !== o.from_date).map((o) => o.from_date));
    const byDay = new Map<string, typeof mine>();
    for (const o of mine) byDay.set(o.to_date, [...(byDay.get(o.to_date) ?? []), o]);
    const dropped = new Set<string>();
    for (const [day, list] of byDay) {
      const ownStays = ruleOccurs(item, day) && !movedAway.has(day);
      const keeper = ownStays ? list.find((o) => o.from_date === day) : (list.find((o) => o.start_time) ?? list[0]);
      for (const o of list) if (o !== keeper) dropped.add(o.from_date);
    }
    const merged = (o: { from_date: string }) => dropped.has(o.from_date);

    // The series starts on its first real occurrence that is still there: calendar apps
    // always show DTSTART itself, even on a day the rule wouldn't produce (e.g. a Tuesday
    // start for a Mon/Wed/Fri habit), and Google Calendar also ignores an EXDATE on it.
    let first: string | null = null;
    for (let d = item.date, i = 0; i < 800; i++, d = addDays(d, 1)) {
      if (ruleOccurs(item, d) && !dropped.has(d)) {
        first = d;
        break;
      }
    }
    if (!first) continue;
    // 공휴일 제외: the RRULE knows nothing of holidays, so each one it would hit is left out.
    const holidayGaps = item.skip_holidays
      ? holidayDates().filter((d) => d > first && ruleOccurs({ ...item, skip_holidays: false }, d) && !dropped.has(d))
      : [];
    const exdates = [...dropped, ...holidayGaps].filter((d) => d > first).map((d) => when(d, "EXDATE"));
    event([when(first, "DTSTART"), when(first, "DTEND"), `RRULE:${rule}`, ...exdates, `SUMMARY:${title(undefined)}`]);

    // The time an occurrence had before a "from this day on" time change, if any.
    const spanOf = (d: string) => {
      const h = item.time_history.find((x) => d < x.until);
      const hs = h ? timeToMinutes(h.start_time) : null;
      return hs === null ? undefined : { start: hs, end: timeToMinutes(h!.end_time) ?? Math.min(hs + 30, 24 * 60 - 1) };
    };

    // Postponed occurrences: move that one instance to its new date.
    const moved = new Set<string>();
    for (const o of mine) {
      moved.add(o.from_date);
      if (merged(o)) continue;
      // This occurrence's own time, if it was moved to another hour.
      const os = timeToMinutes(o.start_time ?? null);
      const own =
        os === null ? spanOf(o.to_date) : { start: os, end: timeToMinutes(o.end_time ?? null) ?? Math.min(os + 30, 24 * 60 - 1) };
      event([
        when(o.from_date, "RECURRENCE-ID"),
        when(o.to_date, "DTSTART", own),
        when(o.to_date, "DTEND", own),
        `SUMMARY:${title(status.get(`${item.id}|${o.to_date}`))}`,
      ]);
    }

    // Recent occurrences that differ from the series: ✅ / ❌ title, or the time they had
    // before a "from this day on" time change.
    const lastHistory = item.time_history.length ? item.time_history[item.time_history.length - 1].until : null;
    for (let d = historyStart > first ? historyStart : first; lastHistory && d < lastHistory || d <= today; d = addDays(d, 1)) {
      if (moved.has(d) || dropped.has(d) || !ruleOccurs(item, d)) continue;
      const st = status.get(`${item.id}|${d}`);
      const own = spanOf(d);
      if (!st && !own) continue;
      event([when(d, "RECURRENCE-ID"), when(d, "DTSTART", own), when(d, "DTEND", own), `SUMMARY:${title(st)}`]);
    }
  }

  out.push("END:VCALENDAR");
  return out.map(fold).join("\r\n") + "\r\n";
}
