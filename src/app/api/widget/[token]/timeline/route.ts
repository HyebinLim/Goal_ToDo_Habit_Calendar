import { isSupabaseConfigured } from "@/lib/supabase/config";
import { NO_STORE, calendarColor, colorMode, kindFilter, loadWidget, tabChoices, widgetSince } from "@/lib/widgetFeed";
import { buildIndex, occurrencesOn } from "@/lib/recurrence";
import { nowInZone } from "@/lib/reminders";
import { addDays, dayOfWeek, startOfWeek, timeToMinutes } from "@/lib/date";
import { holidayName } from "@/lib/holidays";

const DAY_START = 2 * 60;

/**
 * The week timeline widget: /api/widget/<token>/timeline?week=YYYY-MM-DD&weekStart=0|1
 * The 7 days of that week as in the app's week calendar: timed blocks (minutes from midnight)
 * and the day's all-day bars (todos over several days), and how many of its items have no time.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/widget/[token]/timeline">) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 503 });
  const { token } = await ctx.params;
  const params = new URL(request.url).searchParams;
  const asked = params.get("week");
  const loaded = await loadWidget(token, widgetSince(asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? addDays(asked, -7) : null));
  if (loaded instanceof Response) return loaded;
  const { feed, app, prefs } = loaded;

  const { date: today, minutes: now } = nowInZone(feed.timezone || "Asia/Seoul");
  const weekStart = params.get("weekStart") === "0" ? 0 : 1;
  const week = /^\d{4}-\d{2}-\d{2}$/.test(params.get("week") ?? "") ? params.get("week")! : today;
  const first = startOfWeek(week, weekStart);
  const index = buildIndex(app, weekStart);
  const mode = colorMode(request, prefs);
  const colorOf = calendarColor(feed, app, prefs, mode);
  const kind = kindFilter(request, feed, app, prefs, true);
  // As the app's week view: a day runs 02:00 → 02:00 the next morning, the small hours
  // (02:00–05:00) shown only with 새벽 시간 보기. Minutes are counted from midnight (up to 26:00).
  const from = prefs.showNight ? DAY_START : DAY_START + 3 * 60;
  const to = 24 * 60 + DAY_START;
  const timed = (date: string, shift: number) =>
    occurrencesOn(app, index, date)
      .filter((o) => !o.item.parent_id && !o.span && o.item.start_time && kind(o))
      // Habits shorter than 30 minutes stay off the timeline.
      .filter((o) => {
        if (o.item.kind !== "habit") return true;
        const start = timeToMinutes(o.item.start_time)!;
        const end = timeToMinutes(o.item.end_time);
        return end === null || end <= start || end - start >= 30;
      })
      .map((o) => {
        const start = timeToMinutes(o.item.start_time)!;
        const end = timeToMinutes(o.item.end_time);
        return {
          title: o.item.title,
          start: start + shift,
          end: (end !== null && end > start ? end : Math.min(24 * 60, start + 30)) + shift,
          color: colorOf(o),
          done: o.done || o.failed,
        };
      });
  const nowDay = now < DAY_START ? addDays(today, -1) : today;

  const days = Array.from({ length: 7 }, (_, n) => {
    const date = addDays(first, n);
    const occ = occurrencesOn(app, index, date).filter((o) => !o.item.parent_id && kind(o));
    // This day's from 02:00, then the next day's before 02:00 (after midnight, as in the app).
    const blocks = [
      ...timed(date, 0).filter((b) => b.start >= DAY_START),
      ...timed(addDays(date, 1), 24 * 60).filter((b) => b.start < to),
    ]
      .map((b) => ({ ...b, end: Math.min(b.end, to) }))
      .filter((b) => b.end > from)
      .map((b) => ({ ...b, start: Math.max(b.start, from) }))
      .sort((a, b) => a.start - b.start || b.end - a.end);
    const allDay = occ
      .filter((o) => o.span)
      .map((o) => ({ title: o.item.title, color: colorOf(o), done: o.done || o.failed, start: o.span!.start === date }));
    return {
      date,
      // Items with no start time (not drawn on the timeline): shown as a count.
      untimed: occ.filter((o) => !o.span && !o.item.start_time).length,
      day: Number(date.slice(8)),
      dow: dayOfWeek(date),
      today: date === today,
      nowHere: date === nowDay,
      holiday: holidayName(date) ?? "",
      blocks,
      allDay,
    };
  });
  // The time now on the same scale (after midnight → 24:00+, on the day before's column).
  return Response.json({ today, now: now < DAY_START ? now + 24 * 60 : now, from, to, color: mode, days, ...tabChoices(prefs) }, NO_STORE);
}
