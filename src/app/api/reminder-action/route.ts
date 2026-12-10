import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Records "완료" (one check-in) / "실패" from a notification button. Called by the service
 * worker, so it works even when the app itself isn't open. The user's session
 * cookie identifies them; row-level security limits writes to their own items.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 404 });

  let body: { itemId?: unknown; date?: unknown; status?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const { itemId, date, status } = body;
  if (
    typeof itemId !== "string" ||
    !UUID.test(itemId) ||
    typeof date !== "string" ||
    !DATE.test(date) ||
    (status !== "done" && status !== "failed")
  ) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }

  const sb = await createSupabaseServerClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  // Items with a count target get one more check-in instead of a plain "done".
  let count: number | null = null;
  if (status === "done") {
    const [{ data: item }, { data: existing }] = await Promise.all([
      sb.from("items").select("target_count").eq("id", itemId).maybeSingle(),
      sb.from("completions").select("status,count").eq("item_id", itemId).eq("date", date).maybeSingle(),
    ]);
    if (!item) return Response.json({ error: "not found" }, { status: 404 });
    const target = item.target_count && item.target_count > 1 ? Number(item.target_count) : 1;
    if (target > 1) {
      const current =
        !existing || existing.status === "failed" ? 0 : existing.count == null ? target : Number(existing.count);
      count = Math.min(target, current + 1);
    }
  }

  const { error } = await sb
    .from("completions")
    .upsert({ item_id: itemId, date, user_id: user.id, status, count });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true, count });
}
