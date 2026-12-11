import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

/** Saves (POST) or removes (DELETE) this browser's push subscription for the signed-in user. */
export async function POST(request: Request) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 404 });
  let body: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown }; timezone?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const { endpoint, keys, timezone } = body;
  if (
    typeof endpoint !== "string" ||
    !endpoint.startsWith("https://") ||
    endpoint.length > 2000 ||
    typeof keys?.p256dh !== "string" ||
    typeof keys?.auth !== "string"
  ) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  let tz = typeof timezone === "string" ? timezone : "Asia/Seoul";
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
  } catch {
    tz = "Asia/Seoul";
  }

  const sb = await createSupabaseServerClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  const { error } = await sb.from("push_subscriptions").upsert({
    endpoint,
    user_id: user.id,
    p256dh: keys.p256dh,
    auth: keys.auth,
    timezone: tz,
    updated_at: new Date().toISOString(),
  });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 404 });
  let endpoint: unknown;
  try {
    ({ endpoint } = await request.json());
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  if (typeof endpoint !== "string") return Response.json({ error: "bad request" }, { status: 400 });
  const sb = await createSupabaseServerClient();
  await sb.from("push_subscriptions").delete().eq("endpoint", endpoint);
  return Response.json({ ok: true });
}
