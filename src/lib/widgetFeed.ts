import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { feedToAppData, type FeedRow } from "@/lib/feed";
import type { AppData, Item, Occurrence } from "@/lib/types";
import { makeSections } from "@/lib/sections";
import { DEFAULT_TABS, sanitizeTabs } from "@/lib/tabs";
// Grey for an item outside every tab / without a goal (the app's light grey, as hex for Android).
const NO_COLOR = "#b4b7be";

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

/** A database client that can write on the user's behalf (the server's own key), or null. */
export function serviceClient(): SupabaseClient | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  if (!key || !SUPABASE_URL) return null;
  return createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** The owner of a widget token, or null. */
export async function widgetUser(sb: SupabaseClient, token: string): Promise<string | null> {
  if (!/^[a-f0-9]{32,128}$/i.test(token)) return null;
  const { data } = await sb.from("calendar_feeds").select("user_id").eq("token", token).maybeSingle();
  return (data?.user_id as string | undefined) ?? null;
}

export interface WidgetPrefs {
  showNight: boolean;
  calendarColor: "tab" | "goal";
  tabs: ReturnType<typeof sanitizeTabs>;
}

/** The app settings the calendar widgets follow (새벽 시간 보기, 탭별 / 목표별, 탭 구성). */
export async function widgetPrefs(token: string): Promise<WidgetPrefs> {
  const out: WidgetPrefs = { showNight: false, calendarColor: "tab", tabs: DEFAULT_TABS };
  const sb = serviceClient();
  if (!sb) return out;
  const user = await widgetUser(sb, token);
  if (!user) return out;
  const { data } = await sb.from("user_prefs").select("ui").eq("user_id", user).maybeSingle();
  try {
    const raw = (data?.ui as { values?: Record<string, string> } | null)?.values?.["gthc:settings"];
    const s = raw ? JSON.parse(raw) : null;
    if (s) {
      out.showNight = s.showNight === true;
      out.calendarColor = s.calendarColor === "goal" ? "goal" : "tab";
      if (s.tabs) out.tabs = sanitizeTabs(s.tabs);
    }
  } catch {
    // defaults
  }
  return out;
}

/** An occurrence's color in the calendar widgets, as the app's calendar paints it (탭별 or 목표별). */
export function calendarColor(feed: FeedRow, app: AppData, prefs: WidgetPrefs, mode: "tab" | "goal") {
  const goals = new Map(feed.goals.map((g) => [g.id, g]));
  const sections = makeSections(prefs.tabs, app.goals.filter((g) => !g.archived).map((g) => g.id));
  const byId = new Map(app.items.map((i) => [i.id, i]));
  const goalIds = (item: Item) => (item.goal_ids.length ? item.goal_ids : (byId.get(item.parent_id ?? "")?.goal_ids ?? []));
  return (o: Occurrence) =>
    mode === "goal"
      ? (goalIds(o.item).map((g) => goals.get(g)?.color).find(Boolean) ?? NO_COLOR)
      : (sections.of({ kind: o.item.kind, goal_ids: goalIds(o.item) })?.color ?? NO_COLOR);
}

/** ?color=tab|goal from a widget's own toggle, else the app's setting. */
export function colorMode(request: Request, prefs: WidgetPrefs): "tab" | "goal" {
  const c = new URL(request.url).searchParams.get("color");
  return c === "goal" || c === "tab" ? c : prefs.calendarColor;
}
