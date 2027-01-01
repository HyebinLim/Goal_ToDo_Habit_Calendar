import { isSupabaseConfigured } from "@/lib/supabase/config";
import { NO_STORE, calendarColor, colorMode, loadWidget, widgetSince } from "@/lib/widgetFeed";
import { buildIndex, occurrencesOn } from "@/lib/recurrence";
import { nowInZone } from "@/lib/reminders";
import { addDays, startOfWeek } from "@/lib/date";
import { holidayName } from "@/lib/holidays";

/**
 * The month calendar widget: /api/widget/<token>/month?month=YYYY-MM&weekStart=0|1
 * Six weeks of days, each with how many todos and habits it has and how many are handled.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/widget/[token]/month">) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 503 });
  const { token } = await ctx.params;
  const params = new URL(request.url).searchParams;
  // The first day shown: the week asked for, or the grid of the month asked for (it starts before the 1st).
  const asked = params.get("week") ?? (params.get("month") ? `${params.get("month")}-01` : null);
  const loaded = await loadWidget(token, widgetSince(asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? addDays(asked, -7) : null));
  if (loaded instanceof Response) return loaded;
  const { feed, app, prefs } = loaded;

  const { date: today } = nowInZone(feed.timezone || "Asia/Seoul");
  const month = /^\d{4}-\d{2}$/.test(params.get("month") ?? "") ? params.get("month")! : today.slice(0, 7);
  const weekStart = params.get("weekStart") === "0" ? 0 : 1;
  const index = buildIndex(app, weekStart);
  const mode = colorMode(request, prefs);
  const colorOf = calendarColor(feed, app, prefs, mode);

  // ?week=YYYY-MM-DD: just the 7 days of that week (the one-week calendar widget).
  const week = /^\d{4}-\d{2}-\d{2}$/.test(params.get("week") ?? "") ? params.get("week")! : null;
  const first = startOfWeek(week ?? `${month}-01`, weekStart);
  const days = Array.from({ length: week ? 7 : 42 }, (_, n) => {
    const date = addDays(first, n);
    const occ = occurrencesOn(app, index, date).filter((o) => !o.item.parent_id);
    return {
      date,
      day: Number(date.slice(8)),
      inMonth: week ? true : date.startsWith(month),
      today: date === today,
      holiday: holidayName(date) ?? "",
      total: occ.length,
      handled: occ.filter((o) => o.done || o.failed).length,
      // Titles for the cell, open ones first, each by time.
      items: occ
        .map((o) => ({
          title: o.item.title,
          done: o.done || o.failed,
          color: colorOf(o),
          sort: o.item.start_time ?? o.item.reminder_times[0] ?? "99:99",
        }))
        .sort((a, b) => Number(a.done) - Number(b.done) || a.sort.localeCompare(b.sort))
        .map(({ title, done, color }) => ({ title, done, color })),
    };
  });
  const [y, m] = month.split("-").map(Number);
  return Response.json({ month, label: `${y}년 ${m}월`, today, weekStart, color: mode, days, opacity: prefs.opacity }, NO_STORE);
}
