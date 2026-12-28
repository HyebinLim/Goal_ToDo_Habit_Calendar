import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { feedToAppData, type FeedRow } from "@/lib/feed";
import type { AppData, Occurrence } from "@/lib/types";

const KIND_COLOR = { todo: "#6366f1", habit: "#10b981" } as const;

/** The data behind a widget token (the calendar feed's secret), or an error response. */
export async function loadWidgetFeed(token: string): Promise<{ feed: FeedRow; app: AppData } | Response> {
  if (!/^[a-f0-9]{32,128}$/i.test(token)) return Response.json({ error: "not found" }, { status: 404 });
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.rpc("calendar_feed", { p_token: token });
  if (error) return Response.json({ error: "unavailable" }, { status: 500 });
  if (!data) return Response.json({ error: "not found" }, { status: 404 });
  const feed = data as FeedRow;
  return { feed, app: feedToAppData(feed) };
}

/** An occurrence's color in the widgets: its first goal's, else the kind's. */
export function widgetColor(feed: FeedRow) {
  const color = new Map(feed.goals.map((g) => [g.id, g.color]));
  return (o: Occurrence) => color.get(o.item.goal_ids[0] ?? "") ?? KIND_COLOR[o.item.kind];
}

export const NO_STORE = { headers: { "Cache-Control": "no-store" } };
