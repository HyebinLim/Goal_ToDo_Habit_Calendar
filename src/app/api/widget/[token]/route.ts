import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { feedToAppData, type FeedRow } from "@/lib/feed";
import { buildIndex, occurrencesOn, targetOf } from "@/lib/recurrence";
import { nowInZone } from "@/lib/reminders";
import { WEEKDAYS_KO, formatTime, fromKey } from "@/lib/date";

const KIND_COLOR = { todo: "#6366f1", habit: "#10b981" } as const;
const SECTIONS = ["am", "pm", "eve", "allday"];

/**
 * Today's todos and habits for the Android home-screen widget: /api/widget/<token>
 * (the same secret token as the calendar feed). Plain JSON, no login.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/widget/[token]">) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 503 });
  const { token } = await ctx.params;
  if (!/^[a-f0-9]{32,128}$/i.test(token)) return Response.json({ error: "not found" }, { status: 404 });

  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.rpc("calendar_feed", { p_token: token });
  if (error) return Response.json({ error: "unavailable" }, { status: 500 });
  if (!data) return Response.json({ error: "not found" }, { status: 404 });

  const feed = data as FeedRow;
  const app = feedToAppData(feed);
  const { date } = nowInZone(feed.timezone || "Asia/Seoul");
  const index = buildIndex(app, 1);
  const color = new Map(feed.goals.map((g) => [g.id, g.color]));

  const occ = occurrencesOn(app, index, date);
  // Everything still to do today, 세부 할 일 included: a reminder in the phone's notification
  // shade for anything else (done, failed, moved away, deleted) is taken down by the app.
  const pending = [...new Set(occ.filter((o) => !o.done && !o.failed).map((o) => o.item.id))];
  const items = occ
    // 세부 할 일 stay in the app; the widget lists the top-level ones.
    .filter((o) => !o.item.parent_id)
    .map((o) => {
      const target = targetOf(o.item);
      const time = o.item.start_time ?? o.item.reminder_times[0] ?? null;
      return {
        id: o.item.id,
        // The day its check is kept on (a todo over several days: its first day).
        date: o.span?.start ?? o.date,
        title: o.item.title,
        kind: o.item.kind,
        time: time ? formatTime(time) : "",
        sortTime: time ?? "99:99",
        // 오전 (~12:00) · 오후 (12:00~18:00) · 저녁 (18:00~) · 종일 (no time), as in the app's today tab.
        section: !time ? "allday" : time < "12:00" ? "am" : time < "18:00" ? "pm" : "eve",
        done: o.done,
        failed: o.failed,
        progress: target > 1 && !o.done && !o.failed ? `${Math.min(o.count, target)}/${target}` : "",
        color: color.get(o.item.goal_ids[0] ?? "") ?? KIND_COLOR[o.item.kind],
      };
    })
    .sort(
      (a, b) =>
        SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) ||
        Number(a.done || a.failed) - Number(b.done || b.failed) ||
        a.sortTime.localeCompare(b.sortTime),
    );
  for (const i of items) delete (i as { sortTime?: string }).sortTime;

  const d = fromKey(date);
  return Response.json(
    {
      date,
      label: `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAYS_KO[d.getDay()]})`,
      // As the app's today tab counts: every item today, 세부 할 일 included (the list shows the top-level ones).
      done: occ.filter((o) => o.done).length,
      total: occ.length,
      items,
      pending,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
