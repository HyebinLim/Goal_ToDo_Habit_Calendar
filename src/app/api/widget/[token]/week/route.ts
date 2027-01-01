import { isSupabaseConfigured } from "@/lib/supabase/config";
import { NO_STORE, loadWidget, widgetColor, widgetSince } from "@/lib/widgetFeed";
import { buildIndex, occurrencesOn } from "@/lib/recurrence";
import { nowInZone } from "@/lib/reminders";
import { WEEKDAYS_KO, addDays, dayOfWeek, formatTime, fromKey } from "@/lib/date";
import { holidayName } from "@/lib/holidays";

/** The week widget: /api/widget/<token>/week — today and the next 6 days, each day's items by time. */
export async function GET(_request: Request, ctx: RouteContext<"/api/widget/[token]/week">) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 503 });
  const { token } = await ctx.params;
  const loaded = await loadWidget(token, widgetSince());
  if (loaded instanceof Response) return loaded;
  const { feed, app, prefs } = loaded;

  const { date: today } = nowInZone(feed.timezone || "Asia/Seoul");
  const index = buildIndex(app, 1);
  const colorOf = widgetColor(feed);
  const days = Array.from({ length: 7 }, (_, n) => {
    const date = addDays(today, n);
    const d = fromKey(date);
    const items = occurrencesOn(app, index, date)
      .filter((o) => !o.item.parent_id)
      .map((o) => {
        const time = o.item.start_time ?? o.item.reminder_times[0] ?? null;
        return {
          id: o.item.id,
          day: o.span?.start ?? o.date,
          title: o.item.title,
          kind: o.item.kind,
          time: time ? formatTime(time) : "",
          sort: time ?? "99:99",
          done: o.done,
          failed: o.failed,
          color: colorOf(o),
        };
      })
      .sort((a, b) => Number(a.done || a.failed) - Number(b.done || b.failed) || a.sort.localeCompare(b.sort));
    for (const i of items) delete (i as { sort?: string }).sort;
    const dow = dayOfWeek(date);
    return {
      date,
      label: `${n === 0 ? "오늘 · " : n === 1 ? "내일 · " : ""}${d.getMonth() + 1}/${d.getDate()}(${WEEKDAYS_KO[dow]})`,
      red: dow === 0 || Boolean(holidayName(date)),
      items,
    };
  });
  return Response.json({ today, days, opacity: prefs.opacity }, NO_STORE);
}
