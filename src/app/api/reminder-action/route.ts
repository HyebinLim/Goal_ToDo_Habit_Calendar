import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/config";
import { verifyAction } from "@/lib/action-token";
import { normalizeItem } from "@/lib/repo";
import { dayCap, defaultStep, isPeriodTarget, targetOf } from "@/lib/recurrence";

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

  let body: { itemId?: unknown; date?: unknown; status?: unknown; uid?: unknown; token?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const { itemId, date, status, uid, token } = body;
  if (
    typeof itemId !== "string" ||
    !UUID.test(itemId) ||
    typeof date !== "string" ||
    !DATE.test(date) ||
    (status !== "done" && status !== "failed")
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
  // Period targets ("주에 3번"): every check-in counts on the day it happens.
  const period = isPeriodTarget(it);
  const target = targetOf(it);
  const counted = target > 1 || period;

  if (status === "failed" && counted) return Response.json({ ok: true, skipped: true });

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
