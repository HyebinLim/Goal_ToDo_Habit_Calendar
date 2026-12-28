import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { buildIcs } from "@/lib/ics";
import { feedToAppData, type FeedRow } from "@/lib/feed";

/** Public iCal feed: /api/calendar/<token>.ics — subscribed to by Google Calendar. */
export async function GET(request: Request, ctx: RouteContext<"/api/calendar/[token]">) {
  if (!isSupabaseConfigured) return new Response("Supabase is not configured", { status: 503 });

  const { token: raw } = await ctx.params;
  const token = raw.replace(/\.ics$/i, "");
  if (!/^[a-f0-9]{32,128}$/i.test(token)) return new Response("Not found", { status: 404 });

  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await sb.rpc("calendar_feed", { p_token: token });
  if (error) return new Response("Feed unavailable", { status: 500 });
  if (!data) return new Response("Not found", { status: 404 });

  const feed = data as FeedRow;
  const appData = feedToAppData(feed);
  const goalTitles = new Map(feed.goals.map((g) => [g.id, g.title]));
  const ics = buildIcs(appData, goalTitles, {
    timeZone: feed.timezone || "Asia/Seoul",
    appUrl: new URL(request.url).origin,
  });

  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="goal-todo-habit.ics"',
      "Cache-Control": "no-store",
    },
  });
}
