import { createClient } from "@supabase/supabase-js";
import * as webpush from "web-push";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/config";

export const maxDuration = 30;

const HEARTBEAT = "cron:heartbeat";

function env() {
  return {
    secret: process.env.CRON_SECRET,
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY,
    publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    privateKey: process.env.VAPID_PRIVATE_KEY,
  };
}

async function signedInUser() {
  const sb = await createSupabaseServerClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  return user;
}

/**
 * 알림 점검: what the server sees for the signed-in user — which settings are in place,
 * whether this device is registered, and when the every-minute scheduler last called.
 * Reports only yes/no and times, never a secret.
 */
export async function GET(request: Request) {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 404 });
  const user = await signedInUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const e = env();
  const configured = {
    cronSecret: Boolean(e.secret),
    serviceKey: Boolean(e.serviceKey),
    vapidPublic: Boolean(e.publicKey),
    vapidPrivate: Boolean(e.privateKey),
  };
  if (!e.serviceKey) return Response.json({ configured });

  const endpoint = new URL(request.url).searchParams.get("endpoint");
  const admin = createClient(SUPABASE_URL!, e.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const [subs, beat, last] = await Promise.all([
    admin.from("push_subscriptions").select("endpoint,updated_at").eq("user_id", user.id),
    admin.from("reminder_pushes").select("sent_at").eq("key", HEARTBEAT).maybeSingle(),
    admin.from("reminder_pushes").select("sent_at").neq("key", HEARTBEAT).order("sent_at", { ascending: false }).limit(1),
  ]);
  return Response.json({
    configured,
    dbError: subs.error?.message ?? null,
    devices: subs.data?.length ?? 0,
    thisDevice: endpoint ? Boolean(subs.data?.some((s) => s.endpoint === endpoint)) : null,
    lastCron: beat.data?.sent_at ?? null,
    lastSent: last.data?.[0]?.sent_at ?? null,
  });
}

/** Sends a test push to the signed-in user's devices after a short wait, so the app can be closed first. */
export async function POST() {
  if (!isSupabaseConfigured) return Response.json({ error: "not configured" }, { status: 404 });
  const user = await signedInUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const e = env();
  if (!e.serviceKey || !e.publicKey || !e.privateKey) return Response.json({ error: "push is not configured" }, { status: 503 });
  webpush.setVapidDetails("https://github.com/web-push-libs/web-push", e.publicKey, e.privateKey);
  const admin = createClient(SUPABASE_URL!, e.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: subs, error } = await admin.from("push_subscriptions").select("*").eq("user_id", user.id);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  await new Promise((r) => setTimeout(r, 10_000));
  const payload = JSON.stringify({ title: "테스트 알림", body: "앱이 꺼져 있어도 알림이 와요", tag: "push-test" });
  const results: { ok: boolean; status?: number }[] = [];
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
        TTL: 600,
        urgency: "high",
      });
      results.push({ ok: true });
    } catch (err) {
      results.push({ ok: false, status: (err as { statusCode?: number }).statusCode });
    }
  }
  return Response.json({ results });
}
