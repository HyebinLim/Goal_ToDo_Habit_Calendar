import { normalizeOverride, toTimeHistory, withGoals, withReminders } from "@/lib/repo";
import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { buildIcs } from "@/lib/ics";
import { normTime } from "@/lib/date";
import type { AppData, Item } from "@/lib/types";

interface FeedRow {
  timezone: string;
  goals: { id: string; title: string; color: string }[];
  items: Item[];
  completions: AppData["completions"];
  overrides: AppData["overrides"];
}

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
  const appData: AppData = {
    goals: [],
    items: feed.items.map((i) => ({
      ...i,
      recur_days: (i.recur_days ?? []).map(Number),
      recur_interval: i.recur_interval == null ? null : Number(i.recur_interval),
      target_count: i.target_count == null ? null : Number(i.target_count),
      target_period: i.target_period && i.target_period !== "day" ? i.target_period : null,
      target_unit: i.target_unit === "hour" || i.target_unit === "minute" ? i.target_unit : null,
      no_date: Boolean(i.no_date),
      parent_id: (i.parent_id as string | null) ?? null,
      time_history: toTimeHistory(i.time_history),
      priority: null,
      recur_month_mode: i.recur_month_mode ?? null,
      start_time: normTime(i.start_time),
      end_time: normTime(i.end_time),
      ...withReminders(i.reminder_times, i.reminder_time),
      ...withGoals(i.goal_ids, i.goal_id),
    })),
    completions: feed.completions,
    overrides: feed.overrides.map(normalizeOverride),
  };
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
