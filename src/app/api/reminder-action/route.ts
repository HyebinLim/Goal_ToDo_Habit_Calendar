import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/config";
import { verifyAction } from "@/lib/action-token";
import { normalizeItem, normalizeOverride } from "@/lib/repo";
import { buildIndex, dayCap, defaultStep, isPeriodTarget, quickPostponeTarget, spanEnd, targetOf } from "@/lib/recurrence";
import { addDays, diffDays } from "@/lib/date";
import type { Override } from "@/lib/types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Records "완료" (one check-in) / "실패" from a notification button. Called by the service
 * worker, so it works even when the app itself isn't open.
 * - Server-sent notifications carry a signed token (user + item + date): no login cookie needed.
 * - Otherwise the session cookie identifies the user and row-level security limits writes.
 * Items needing several check-ins: 실패 only skips this one time; the day stays open.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 404 });

  let body: { itemId?: unknown; date?: unknown; origin?: unknown; status?: unknown; uid?: unknown; token?: unknown; last?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const { itemId, date, status, uid, token } = body;
  const origin = typeof body.origin === "string" && DATE.test(body.origin) ? body.origin : date;
  if (
    typeof itemId !== "string" ||
    !UUID.test(itemId) ||
    typeof date !== "string" ||
    !DATE.test(date) ||
    (status !== "done" && status !== "failed" && status !== "postpone")
  ) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }

  let sb: SupabaseClient;
  let userId: string;
  const secret = process.env.CRON_SECRET;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  if (
    typeof uid === "string" &&
    UUID.test(uid) &&
    typeof token === "string" &&
    secret &&
    serviceKey &&
    verifyAction(secret, uid, itemId, date, token)
  ) {
    sb = createClient(SUPABASE_URL, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    userId = uid;
  } else {
    sb = await createSupabaseServerClient();
    const {
      data: { user },
    } = await sb.auth.getUser();
    if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
    userId = user.id;
  }

  const [{ data: item }, { data: existing }] = await Promise.all([
    sb.from("items").select("*").eq("id", itemId).eq("user_id", userId).maybeSingle(),
    sb.from("completions").select("status,count").eq("item_id", itemId).eq("date", date).eq("user_id", userId).maybeSingle(),
  ]);
  if (!item) return Response.json({ error: "not found" }, { status: 404 });
  const it = normalizeItem(item);

  if (status === "postpone") {
    if (it.recurrence === "none") {
      const to = addDays(date, 1);
      const last = spanEnd(it);
      const { error } = await sb
        .from("items")
        .update({ date: to, no_date: false, ...(last ? { end_date: addDays(to, diffDays(last, it.date)) } : {}) })
        .eq("id", itemId)
        .eq("user_id", userId);
      if (error) return Response.json({ error: error.message }, { status: 500 });
      return Response.json({ ok: true, to });
    }
    const { data: rows } = await sb.from("overrides").select("*").eq("item_id", itemId).eq("user_id", userId);
    const overrides = ((rows ?? []) as Override[]).map(normalizeOverride);
    const to = quickPostponeTarget(it, buildIndex({ goals: [], items: [it], completions: [], overrides }), date as string);
    // Occurrences moved onto this day earlier merged with it: they go along.
    const moved = [
      { item_id: itemId, from_date: origin, to_date: to, user_id: userId },
      ...overrides
        .filter((o) => o.to_date === date && o.from_date !== origin)
        .map((o) => ({ item_id: itemId, from_date: o.from_date, to_date: to, user_id: userId })),
    ];
    const { error } = await sb.from("overrides").upsert(moved);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json({ ok: true, to });
  }
  // Period targets ("주에 3번"): every check-in counts on the day it happens.
  const period = isPeriodTarget(it);
  const target = targetOf(it);
  const counted = target > 1 || period;

  if (status === "failed" && counted) {
    // ❌ skips one round; at the day's last reminder time it gives up the day ("1/2 실패").
    if (body.last !== true || period) return Response.json({ ok: true, skipped: true });
    const kept = existing && existing.status !== "failed" && existing.count != null ? Number(existing.count) : null;
    const { error } = await sb
      .from("completions")
      .upsert({ item_id: itemId, date, user_id: userId, status: "failed", count: kept && kept > 0 ? kept : null });
    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json({ ok: true });
  }

  let count: number | null = null;
  if (status === "done" && counted) {
    const current =
      !existing || existing.status === "failed"
        ? 0
        : existing.count == null
          ? period
            ? defaultStep(it)
            : target
          : Number(existing.count);
    // One tap: +1 check-in, or one step of time (1시간 / 30분).
    count = Math.min(dayCap(it), current + defaultStep(it));
  }

  const { error } = await sb
    .from("completions")
    .upsert({ item_id: itemId, date, user_id: userId, status, count });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true, count });
}
