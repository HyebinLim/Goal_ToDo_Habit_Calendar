import { isSupabaseConfigured } from "@/lib/supabase/config";
import { NO_STORE, calendarColor, colorMode, kindFilter, loadWidget, widgetColor, widgetSince } from "@/lib/widgetFeed";
import { buildIndex, occurrencesOn, targetOf } from "@/lib/recurrence";
import { listTimeOf, nowInZone } from "@/lib/reminders";
import { WEEKDAYS_KO, addDays, dayOfWeek, fromKey, startOfWeek, timeToMinutes } from "@/lib/date";
import { holidayName } from "@/lib/holidays";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The 오늘 widget (and the 월간 widget's day list): /api/widget/<token>/agenda?day=YYYY-MM-DD&weekStart=0|1
 * [&kind=todo|habit][&color=tab|goal]. The week around `day` (each day with up to three dots in
 * its items' colors) and `day`'s todos and habits, each with the time shown for it, in the 오늘
 * tab's sections (오전 · 오후 · 저녁 · 종일). Also what is still to do today, for the notification shade.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/widget/[token]/agenda">) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 503 });
  const { token } = await ctx.params;
  const params = new URL(request.url).searchParams;
  const asked = params.get("day");
  const weekStart = params.get("weekStart") === "0" ? 0 : 1;
  const loaded = await loadWidget(token, widgetSince(asked && DATE.test(asked) ? addDays(asked, -7) : null));
  if (loaded instanceof Response) return loaded;
  const { feed, app, prefs } = loaded;

  const { date: today, minutes: nowMin } = nowInZone(feed.timezone || "Asia/Seoul");
  const day = asked && DATE.test(asked) ? asked : today;
  const index = buildIndex(app, weekStart);
  const colorOf = params.has("color") ? calendarColor(feed, app, prefs, colorMode(request, prefs)) : widgetColor(feed);
  const kind = kindFilter(request, feed, app, prefs);

  const first = startOfWeek(day, weekStart);
  const week = Array.from({ length: 7 }, (_, n) => {
    const date = addDays(first, n);
    const occ = occurrencesOn(app, index, date).filter((o) => !o.item.parent_id && kind(o));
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

  // 오전 (~12:00) · 오후 (12:00~18:00) · 저녁 (18:00~) by the time shown on the row; no time → 종일.
  const SECTIONS = ["am", "pm", "eve", "allday"];
  const items = occurrencesOn(app, index, day)
    .filter((o) => !o.item.parent_id && kind(o))
    .map((o) => {
      const time = listTimeOf(o, today, nowMin) ?? "";
      const m = time ? (timeToMinutes(time) ?? 0) : null;
      const section = m === null ? "allday" : m < 720 ? "am" : m < 1080 ? "pm" : "eve";
      return {
        id: o.item.id,
        date: o.span?.start ?? o.date,
        title: o.item.title,
        time,
        section,
        color: colorOf(o),
        done: o.done,
        failed: o.failed,
        counted: targetOf(o.item) > 1,
      };
    })
    .sort(
      (a, b) =>
        SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) ||
        Number(a.done || a.failed) - Number(b.done || b.failed) ||
        a.time.localeCompare(b.time),
    );
  // Which section holds the present moment (on today only).
  const nowSection = day !== today ? "" : nowMin < 720 ? "am" : nowMin < 1080 ? "pm" : "eve";

  const d = fromKey(day);
  return Response.json(
    {
      today,
      day,
      label: `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS_KO[d.getDay()]})`,
      week,
      items,
      nowSection,
      pending,
    },
    NO_STORE,
  );
}
