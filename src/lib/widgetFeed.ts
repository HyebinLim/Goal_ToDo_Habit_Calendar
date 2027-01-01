import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { feedToAppData, type FeedRow } from "@/lib/feed";
import type { AppData, Item, Occurrence } from "@/lib/types";
import { makeSections } from "@/lib/sections";
import { DEFAULT_TABS, sanitizeTabs } from "@/lib/tabs";
import { addDays } from "@/lib/date";
// Grey for an item outside every tab / without a goal (the app's light grey, as hex for Android).
const NO_COLOR = "#b4b7be";

const KIND_COLOR = { todo: "#6366f1", habit: "#10b981" } as const;

export interface WidgetLoad {
  feed: FeedRow;
  app: AppData;
  prefs: WidgetPrefs;
  userId: string | null;
}

const TOKEN = /^[a-f0-9]{32,128}$/i;
const notFound = () => Response.json({ error: "not found" }, { status: 404 });
const unavailable = () => Response.json({ error: "unavailable" }, { status: 500 });

/**
 * Everything a widget needs for a token, in one go: the user's items, goals, moves, the check-ins
 * since `since` (a widget only looks at a few weeks, not the whole year the calendar feed sends),
 * and the app settings the widgets follow. With the server's own key that is one lookup and then
 * one round of queries side by side; without it, the calendar feed (all of it).
 *
 * A refresh asks for several widgets at once: the same token within a moment shares one load.
 */
export function loadWidget(token: string, since: string): Promise<WidgetLoad | Response> {
  if (!TOKEN.test(token)) return Promise.resolve(notFound());
  const key = `${token}|${since}`;
  const hit = recent.get(key);
  if (hit && Date.now() - hit.at < SHARE_MS) return hit.promise;
  const promise = load(token, since);
  recent.set(key, { at: Date.now(), promise });
  // Forget old ones (and failures at once).
  for (const [k, v] of recent) if (Date.now() - v.at > SHARE_MS) recent.delete(k);
  void promise.then((r) => {
    if (r instanceof Response) recent.delete(key);
  });
  return promise;
}

const SHARE_MS = 2000;
const recent = new Map<string, { at: number; promise: Promise<WidgetLoad | Response> }>();

/** After a write (a widget's circle): the next load reads it. */
export function forgetWidget(token: string) {
  for (const k of recent.keys()) if (k.startsWith(`${token}|`)) recent.delete(k);
}

async function load(token: string, since: string): Promise<WidgetLoad | Response> {
  const sb = serviceClient();
  if (!sb) {
    const loaded = await loadWidgetFeed(token);
    if (loaded instanceof Response) return loaded;
    return { ...loaded, prefs: { ...DEFAULT_PREFS }, userId: null };
  }
  const { data: f, error: fe } = await sb.from("calendar_feeds").select("user_id,timezone").eq("token", token).maybeSingle();
  if (fe) return unavailable();
  if (!f) return notFound();
  const user = f.user_id as string;
  const [goals, items, completions, overrides, ui] = await Promise.all([
    sb.from("goals").select("id,title,color").eq("user_id", user),
    sb.from("items").select("*").eq("user_id", user),
    sb.from("completions").select("item_id,date,status,count").eq("user_id", user).gte("date", since),
    sb.from("overrides").select("item_id,from_date,to_date,start_time,end_time").eq("user_id", user),
    sb.from("user_prefs").select("ui").eq("user_id", user).maybeSingle(),
  ]);
  if (goals.error || items.error || completions.error || overrides.error) return unavailable();
  // "N times a year": that year's earlier check-ins too, for those items only.
  const yearStart = `${since.slice(0, 4)}-01-01`;
  const yearly = (items.data ?? []).filter((i) => i.target_period === "year").map((i) => i.id as string);
  if (yearly.length && yearStart < since) {
    const more = await sb
      .from("completions")
      .select("item_id,date,status,count")
      .eq("user_id", user)
      .in("item_id", yearly)
      .gte("date", yearStart)
      .lt("date", since);
    if (more.error) return unavailable();
    completions.data = [...(more.data ?? []), ...(completions.data ?? [])];
  }
  const feed: FeedRow = {
    timezone: (f.timezone as string) || "Asia/Seoul",
    goals: goals.data ?? [],
    items: (items.data ?? []) as FeedRow["items"],
    completions: (completions.data ?? []) as FeedRow["completions"],
    overrides: (overrides.data ?? []) as FeedRow["overrides"],
  };
  return { feed, app: feedToAppData(feed), prefs: readPrefs(ui.data?.ui), userId: user };
}

/**
 * The first day whose check-ins a widget needs: a few weeks before the earliest day it shows
 * (weeks and months in progress count from their start). `from`, if given, is a day it shows
 * (a month or week it was moved to); today is taken a day early, whatever the user's time zone.
 */
export function widgetSince(from?: string | null): string {
  // This month's grid (from a week before the 1st), so every widget on this month or week, today's
  // list included, asks for the same days and a refresh of them all shares one load.
  const today = addDays(new Date().toISOString().slice(0, 10), -1);
  const base = addDays(`${today.slice(0, 7)}-01`, -7);
  const first = from && from < base ? from : base;
  return addDays(first, -42);
}

/** The data behind a widget token (the calendar feed's secret), or an error response. */
export async function loadWidgetFeed(token: string): Promise<{ feed: FeedRow; app: AppData } | Response> {
  if (!TOKEN.test(token)) return notFound();
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.rpc("calendar_feed", { p_token: token });
  if (error) return unavailable();
  if (!data) return notFound();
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

const DEFAULT_PREFS: WidgetPrefs = { showNight: false, calendarColor: "tab", tabs: DEFAULT_TABS };

/** The app settings the widgets follow (새벽 시간 보기, 탭별 / 목표별, 탭 구성), from user_prefs.ui. */
function readPrefs(ui: unknown): WidgetPrefs {
  const out = { ...DEFAULT_PREFS };
  try {
    const raw = (ui as { values?: Record<string, string> } | null)?.values?.["gthc:settings"];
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
  const sections = makeSections(prefs.tabs, feed.goals.map((g) => g.id));
  const byId = new Map(app.items.map((i) => [i.id, i]));
  const goalIds = (item: Item) => (item.goal_ids.length ? item.goal_ids : (byId.get(item.parent_id ?? "")?.goal_ids ?? []));
  return (o: Occurrence) =>
    mode === "goal"
      ? (goalIds(o.item).map((g) => goals.get(g)?.color).find(Boolean) ?? NO_COLOR)
      : (sections.of({ kind: o.item.kind, goal_ids: goalIds(o.item) })?.color ?? NO_COLOR);
}

/**
 * What a calendar widget's chip shows: ?tab=<id> (one 할 일 / 습관 tab of 탭 구성, each item counted
 * in the tab that colors it in 탭별), ?tab=all for everything; older widgets send ?kind=todo|habit.
 * With no ?tab, the calendar widgets (useDefault) start on tabChoices' default; the 오늘 widget on everything.
 */
export function kindFilter(
  request: Request,
  feed: FeedRow,
  app: AppData,
  prefs: WidgetPrefs,
  useDefault = false,
): (o: Occurrence) => boolean {
  const params = new URL(request.url).searchParams;
  const k = params.get("kind");
  if (k === "todo" || k === "habit") return (o) => o.item.kind === k;
  const tab = params.get("tab") ?? (useDefault ? tabChoices(prefs).defaultTab : null);
  if (!tab || tab === "all") return () => true;
  const sections = makeSections(prefs.tabs, feed.goals.map((g) => g.id));
  if (!sections.list.some((x) => x.tab.id === tab)) return () => true;
  const byId = new Map(app.items.map((i) => [i.id, i]));
  return (o) => {
    const goal_ids = o.item.goal_ids.length ? o.item.goal_ids : (byId.get(o.item.parent_id ?? "")?.goal_ids ?? []);
    return sections.of({ kind: o.item.kind, goal_ids })?.tab.id === tab;
  };
}

/**
 * The chip's choices: 전체, then each 할 일 / 습관 tab. Starts on the tab named 일정 when there is
 * one, else 전체.
 */
export function tabChoices(prefs: WidgetPrefs): { tabs: { id: string; label: string }[]; defaultTab: string } {
  const tabs = [
    { id: "all", label: "전체" },
    ...prefs.tabs.filter((t) => t.kind === "todos" || t.kind === "habits").map((t) => ({ id: t.id, label: t.label })),
  ];
  return { tabs, defaultTab: tabs.find((t) => t.label.replace(/\s/g, "") === "일정")?.id ?? "all" };
}

/** ?color=tab|goal from a widget's own toggle, else the app's setting. */
export function colorMode(request: Request, prefs: WidgetPrefs): "tab" | "goal" {
  const c = new URL(request.url).searchParams.get("color");
  return c === "goal" || c === "tab" ? c : prefs.calendarColor;
}
