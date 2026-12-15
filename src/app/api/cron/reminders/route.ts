import { createClient } from "@supabase/supabase-js";
import * as webpush from "web-push";
import { SUPABASE_URL } from "@/lib/supabase/config";
import { normalizeItem, normalizeOverride } from "@/lib/repo";
import { buildIndex, checkInLabel, occurrencesOn, targetOf } from "@/lib/recurrence";
import { dueReminders, nowInZone, reminderTimesOf } from "@/lib/reminders";
import { addDays } from "@/lib/date";
import { signAction } from "@/lib/action-token";
import type { AppData, Completion, Override } from "@/lib/types";

interface Sub {
  endpoint: string;
  user_id: string;
  p256dh: string;
  auth: string;
  timezone: string;
}

/**
 * Sends due reminders as Web Push notifications, so they arrive with the app closed.
 * Called every minute by a scheduler (Supabase pg_cron) with `Authorization: Bearer CRON_SECRET`.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!secret || !serviceKey || !publicKey || !privateKey || !SUPABASE_URL) {
    return Response.json({ error: "push is not configured" }, { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  webpush.setVapidDetails("https://github.com/web-push-libs/web-push", publicKey, privateKey);

  const sb = createClient(SUPABASE_URL, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // Heartbeat for 설정 → 알림 점검: shows the scheduler is calling.
  await sb.from("reminder_pushes").upsert({ key: "cron:heartbeat", sent_at: new Date().toISOString() });
  const { data: subs, error } = await sb.from("push_subscriptions").select("*");
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const byUser = new Map<string, Sub[]>();
  for (const s of (subs ?? []) as Sub[]) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);

  let sent = 0;
  for (const [userId, list] of byUser) {
    const { date, minutes } = nowInZone(list[0].timezone);
    const [items, completions, overrides] = await Promise.all([
      sb.from("items").select("*").eq("user_id", userId).limit(5000),
      // A year back covers "연에 N번" targets.
      sb.from("completions").select("item_id,date,status,count").eq("user_id", userId).gte("date", addDays(date, -366)).limit(20000),
      sb.from("overrides").select("*").eq("user_id", userId).limit(20000),
    ]);
    if (items.error || completions.error || overrides.error) continue;
    const data: AppData = {
      goals: [],
      items: (items.data ?? []).map(normalizeItem).filter((i) => reminderTimesOf(i).length > 0),
      completions: (completions.data ?? []) as Completion[],
      overrides: ((overrides.data ?? []) as Override[]).map(normalizeOverride),
    };
    if (!data.items.length) continue;
    // Sundays-first matches the app's default; only "주에 N번" items depend on it.
    const due = dueReminders(occurrencesOn(data, buildIndex(data), date), date, minutes);
    for (const r of due) {
      // Claim the reminder first so overlapping runs never send it twice.
      const { error: dup } = await sb.from("reminder_pushes").insert({ key: r.key });
      if (dup) continue;
      const payload = JSON.stringify({
        title: r.title,
        body: r.body,
        tag: r.key,
        reminder: {
          itemId: r.occ.item.id,
          date: r.occ.date,
          origin: r.occ.origin,
          mode: "supabase",
          uid: userId,
          token: signAction(secret, userId, r.occ.item.id, r.occ.date),
          doneLabel: checkInLabel(r.occ.item, r.occ.count),
          failLabel: targetOf(r.occ.item) > 1 ? "❌ 이번 회 실패" : "❌ 실패",
        },
      });
      for (const s of list) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
            TTL: 60 * 30,
            urgency: "high",
          });
          sent++;
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          // The browser dropped this subscription (app uninstalled, permission revoked).
          if (status === 404 || status === 410) await sb.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
        }
      }
    }
  }

  // Forget sent reminders after a few days.
  await sb.from("reminder_pushes").delete().neq("key", "cron:heartbeat").lt("sent_at", new Date(Date.now() - 3 * 86400000).toISOString());
  return Response.json({ ok: true, sent });
}
