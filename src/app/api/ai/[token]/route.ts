import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { normalizeGoal, normalizeItem, normalizeOverride } from "@/lib/repo";
import { nowInZone } from "@/lib/reminders";
import { buildAiFeed } from "@/lib/aiFeed";
import type { AppData, Override } from "@/lib/types";

interface FeedRow {
  timezone: string;
  goals: Record<string, unknown>[];
  items: Record<string, unknown>[];
  completions: AppData["completions"];
  overrides: Override[];
}

/**
 * Read-only JSON for another AI: /api/ai/<token>
 * ?days=N  how many past days of history (default 30, up to 365)
 * ?week=mon  weeks start on Monday (default Sunday)
 */
export async function GET(request: Request, ctx: RouteContext<"/api/ai/[token]">) {
  if (!isSupabaseConfigured) return Response.json({ error: "Supabase is not configured" }, { status: 503 });

  const { token: raw } = await ctx.params;
  const token = raw.replace(/\.json$/i, "");
  if (!/^[a-f0-9]{32,128}$/i.test(token)) return Response.json({ error: "Not found" }, { status: 404 });

  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await sb.rpc("ai_feed", { p_token: token });
  if (error) return Response.json({ error: "Feed unavailable" }, { status: 500 });
  if (!data) return Response.json({ error: "Not found" }, { status: 404 });

  const feed = data as FeedRow;
  const appData: AppData = {
    goals: feed.goals.map(normalizeGoal),
    items: feed.items.map(normalizeItem),
    completions: feed.completions,
    overrides: feed.overrides.map(normalizeOverride),
  };
  const url = new URL(request.url);
  const days = Math.min(365, Math.max(0, Number(url.searchParams.get("days") ?? 30) || 0));
  const weekStart: 0 | 1 = url.searchParams.get("week") === "mon" ? 1 : 0;
  const timeZone = feed.timezone || "Asia/Seoul";
  const body = buildAiFeed(appData, { today: nowInZone(timeZone).date, timeZone, weekStart, days });

  return new Response(JSON.stringify(body, null, 1), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
