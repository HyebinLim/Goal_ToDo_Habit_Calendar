import { isSupabaseConfigured } from "@/lib/supabase/config";
import { NO_STORE, loadWidgetFeed, widgetColor } from "@/lib/widgetFeed";
import { buildIndex, occurrencesOn } from "@/lib/recurrence";
import { nowInZone } from "@/lib/reminders";
import { addDays, dayOfWeek, startOfWeek, timeToMinutes } from "@/lib/date";
import { holidayName } from "@/lib/holidays";

/**
 * The week timeline widget: /api/widget/<token>/timeline?week=YYYY-MM-DD&weekStart=0|1
 * The 7 days of that week as in the app's week calendar: timed blocks (minutes from midnight)
 * and the day's all-day bars (todos over several days).
 */
export async function GET(request: Request, ctx: RouteContext<"/api/widget/[token]/timeline">) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 503 });
  const { token } = await ctx.params;
  const loaded = await loadWidgetFeed(token);
  if (loaded instanceof Response) return loaded;
  const { feed, app } = loaded;

  const params = new URL(request.url).searchParams;
  const { date: today, minutes: now } = nowInZone(feed.timezone || "Asia/Seoul");
  const weekStart = params.get("weekStart") === "0" ? 0 : 1;
  const week = /^\d{4}-\d{2}-\d{2}$/.test(params.get("week") ?? "") ? params.get("week")! : today;
  const first = startOfWeek(week, weekStart);
  const index = buildIndex(app, weekStart);
  const colorOf = widgetColor(feed);

  const days = Array.from({ length: 7 }, (_, n) => {
    const date = addDays(first, n);
    const occ = occurrencesOn(app, index, date).filter((o) => !o.item.parent_id);
    const blocks = occ
      .filter((o) => !o.span && o.item.start_time)
      .map((o) => {
        const start = timeToMinutes(o.item.start_time)!;
        const end = timeToMinutes(o.item.end_time);
        return {
          title: o.item.title,
          start,
          end: end !== null && end > start ? end : Math.min(24 * 60, start + 30),
          color: colorOf(o),
          done: o.done || o.failed,
        };
      })
      .sort((a, b) => a.start - b.start || b.end - a.end);
    const allDay = occ
      .filter((o) => o.span)
      .map((o) => ({ title: o.item.title, color: colorOf(o), done: o.done || o.failed, start: o.span!.start === date }));
    return {
      date,
      day: Number(date.slice(8)),
      dow: dayOfWeek(date),
      today: date === today,
      holiday: holidayName(date) ?? "",
      blocks,
      allDay,
    };
  });
  return Response.json({ today, now, days }, NO_STORE);
}
