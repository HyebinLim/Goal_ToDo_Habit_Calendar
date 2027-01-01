import { isSupabaseConfigured } from "@/lib/supabase/config";
import { NO_STORE, loadWidget, widgetColor, widgetSince } from "@/lib/widgetFeed";
import { buildIndex, occurrencesOn, targetOf } from "@/lib/recurrence";
import { nowInZone } from "@/lib/reminders";
import { WEEKDAYS_KO, addDays, dayOfWeek, formatTime, formatTimeRange, fromKey, startOfWeek } from "@/lib/date";
import { holidayName } from "@/lib/holidays";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The 오늘 widget: /api/widget/<token>/agenda?day=YYYY-MM-DD&weekStart=0|1
 * The week around `day` (each day with up to three dots in its items' colors) and `day`'s
 * todos and habits, each with its time and goal. Also what is still to do today, for the
 * notification shade.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/widget/[token]/agenda">) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 503 });
  const { token } = await ctx.params;
  const params = new URL(request.url).searchParams;
  const asked = params.get("day");
  const weekStart = params.get("weekStart") === "0" ? 0 : 1;
  const loaded = await loadWidget(token, widgetSince(asked && DATE.test(asked) ? addDays(asked, -7) : null));
  if (loaded instanceof Response) return loaded;
  const { feed, app } = loaded;

  const { date: today } = nowInZone(feed.timezone || "Asia/Seoul");
  const day = asked && DATE.test(asked) ? asked : today;
  const index = buildIndex(app, weekStart);
  const colorOf = widgetColor(feed);
  const goalTitle = new Map(feed.goals.map((g) => [g.id, g.title]));

  const first = startOfWeek(day, weekStart);
  const week = Array.from({ length: 7 }, (_, n) => {
    const date = addDays(first, n);
    const occ = occurrencesOn(app, index, date).filter((o) => !o.item.parent_id);
    const open = occ.filter((o) => !o.done && !o.failed);
    return {
      date,
      day: Number(date.slice(8)),
      dow: dayOfWeek(date),
      month: Number(date.slice(5, 7)),
      today: date === today,
      red: dayOfWeek(date) === 0 || Boolean(holidayName(date)),
      // Up to three dots: the colors of what is still open (grey once everything is handled).
      dots: [...new Set(open.map(colorOf))].slice(0, 3),
      handled: occ.length > 0 && open.length === 0,
    };
  });

  const occToday = occurrencesOn(app, index, today);
  const pending = [...new Set(occToday.filter((o) => !o.done && !o.failed).map((o) => o.item.id))];

  const items = occurrencesOn(app, index, day)
    .filter((o) => !o.item.parent_id)
    .map((o) => {
      const target = targetOf(o.item);
      const start = o.item.start_time ?? null;
      const time = start ? formatTimeRange(start, o.item.end_time) : o.item.reminder_times[0] ? formatTime(o.item.reminder_times[0]) : "";
      const goals = o.item.goal_ids.map((g) => goalTitle.get(g)).filter(Boolean) as string[];
      const sub = [
        time,
        target > 1 && !o.done && !o.failed ? `${Math.min(o.count, target)}/${target}회` : "",
        goals[0] ? goals[0] + (goals.length > 1 ? ` 외 ${goals.length - 1}` : "") : o.item.kind === "habit" ? "습관" : "",
      ].filter(Boolean);
      return {
        id: o.item.id,
        date: o.span?.start ?? o.date,
        title: o.item.title,
        sub: sub.join(" · "),
        color: colorOf(o),
        done: o.done,
        failed: o.failed,
        counted: target > 1,
        sort: start ?? o.item.reminder_times[0] ?? "99:99",
      };
    })
    .sort((a, b) => Number(a.done || a.failed) - Number(b.done || b.failed) || a.sort.localeCompare(b.sort));
  for (const i of items) delete (i as { sort?: string }).sort;

  const d = fromKey(day);
  return Response.json(
    {
      today,
      day,
      label: `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS_KO[d.getDay()]})`,
      week,
      items,
      pending,
    },
    NO_STORE,
  );
}
