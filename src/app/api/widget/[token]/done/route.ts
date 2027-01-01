import { isSupabaseConfigured } from "@/lib/supabase/config";
import { NO_STORE, forgetWidget, serviceClient, widgetUser } from "@/lib/widgetFeed";
import { normalizeItem } from "@/lib/repo";
import { dayCap, defaultStep, isPeriodTarget, targetOf } from "@/lib/recurrence";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The circle on a widget row: POST /api/widget/<token>/done {itemId, date}.
 * Like a tap on the app's circle: not done → done (items needing several check-ins: one more);
 * done → back to not done.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/widget/[token]/done">) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 503 });
  const sb = serviceClient();
  if (!sb) return Response.json({ error: "not configured" }, { status: 503 });
  const { token } = await ctx.params;
  const userId = await widgetUser(sb, token);
  if (!userId) return Response.json({ error: "not found" }, { status: 404 });

  let body: { itemId?: unknown; date?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const { itemId, date } = body;
  forgetWidget(token);
  if (typeof itemId !== "string" || !UUID.test(itemId) || typeof date !== "string" || !DATE.test(date)) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }

  const [{ data: item }, { data: existing }] = await Promise.all([
    sb.from("items").select("*").eq("id", itemId).eq("user_id", userId).maybeSingle(),
    sb.from("completions").select("status,count").eq("item_id", itemId).eq("date", date).eq("user_id", userId).maybeSingle(),
  ]);
  if (!item) return Response.json({ error: "not found" }, { status: 404 });
  const it = normalizeItem(item);
  const period = isPeriodTarget(it);
  const target = targetOf(it);
  const counted = target > 1 || period;

  const clear = async () => {
    const { error } = await sb.from("completions").delete().eq("item_id", itemId).eq("date", date).eq("user_id", userId);
    return error ? Response.json({ error: error.message }, { status: 500 }) : Response.json({ ok: true, done: false }, NO_STORE);
  };
  const isDone = existing && existing.status === "done";
  if (!counted) {
    if (isDone) return clear();
    const { error } = await sb.from("completions").upsert({ item_id: itemId, date, user_id: userId, status: "done", count: null });
    return error ? Response.json({ error: error.message }, { status: 500 }) : Response.json({ ok: true, done: true }, NO_STORE);
  }
  // Several check-ins: one more each tap; once the day is full, the next tap starts it over.
  const current =
    !existing || existing.status === "failed"
      ? 0
      : existing.count == null
        ? period
          ? defaultStep(it)
          : target
        : Number(existing.count);
  if (current >= dayCap(it)) return clear();
  const count = Math.min(dayCap(it), current + defaultStep(it));
  const { error } = await sb.from("completions").upsert({ item_id: itemId, date, user_id: userId, status: "done", count });
  return error ? Response.json({ error: error.message }, { status: 500 }) : Response.json({ ok: true, done: true, count }, NO_STORE);
}
