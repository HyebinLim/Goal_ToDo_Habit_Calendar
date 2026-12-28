import { createClient } from "@supabase/supabase-js";
import * as webpush from "web-push";
import { SUPABASE_URL } from "@/lib/supabase/config";
import { normalizeItem, normalizeOverride } from "@/lib/repo";
import { buildIndex, occurrencesOn, reminderButtons } from "@/lib/recurrence";
import { dueReminders, nowInZone, reminderTimesOf } from "@/lib/reminders";
import { checkinQuestions } from "@/lib/goalPlan";
import { dailySummary } from "@/lib/summary";
import { REVIEW_NAME, buildReviewSnapshot, periodKeyOf, renderReviewInsights, reviewLabel, reviewUrl, reviewsEndingOn } from "@/lib/review";
import { saveReview } from "@/lib/reviewStore";
import { autoFailOf, habitsToFail } from "@/lib/autoFail";

/** When the period reviews go out (local time). */
const REVIEW_AT = 21 * 60;
import { addDays, timeToMinutes } from "@/lib/date";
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

  // 하루 요약 times (a missing table just means nobody has one yet).
  const prefs = await sb.from("user_prefs").select("user_id,summary_time,ui");
  const summaryAt = new Map<string, string>();
  const autoFail = new Map<string, NonNullable<ReturnType<typeof autoFailOf>>>();
  for (const p of (prefs.data ?? []) as { user_id: string; summary_time: string | null; ui: unknown }[]) {
    if (p.summary_time) summaryAt.set(p.user_id, p.summary_time);
    const af = autoFailOf(p.ui);
    if (af) autoFail.set(p.user_id, af);
  }

  const byUser = new Map<string, Sub[]>();
  for (const s of (subs ?? []) as Sub[]) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);
  // Auto-fail runs for people without notifications too (their time zone from the calendar feed).
  const zoneOf = new Map<string, string>();
  const missing = [...autoFail.keys()].filter((u) => !byUser.has(u));
  if (missing.length) {
    const feeds = await sb.from("calendar_feeds").select("user_id,timezone").in("user_id", missing);
    for (const f of (feeds.data ?? []) as { user_id: string; timezone: string | null }[]) if (f.timezone) zoneOf.set(f.user_id, f.timezone);
  }

  let sent = 0;
  const users: [string, Sub[]][] = [...byUser, ...missing.map((u) => [u, []] as [string, Sub[]])];
  for (const [userId, list] of users) {
    const zone = list[0]?.timezone ?? zoneOf.get(userId) ?? "Asia/Seoul";
    const { date, minutes } = nowInZone(zone);
    // Only someone with notifications needs the rest of the run; others only for auto-fail just after midnight.
    if (!list.length && !(minutes >= 5 && minutes < 60)) continue;
    const [items, completions, overrides, goals] = await Promise.all([
      sb.from("items").select("*").eq("user_id", userId).limit(5000),
      // A year back covers "연에 N번" targets.
      sb.from("completions").select("item_id,date,status,count").eq("user_id", userId).gte("date", addDays(date, -366)).limit(20000),
      sb.from("overrides").select("*").eq("user_id", userId).limit(20000),
      sb.from("goals").select("*").eq("user_id", userId).limit(1000),
    ]);
    if (items.error || completions.error || overrides.error) continue;
    const all: AppData = {
      // 하루 요약 names goals and 목표 점검 reads their plans; a failed read just leaves them out.
      goals: ((goals.data ?? []) as AppData["goals"]).map((g) => ({ ...g, milestones: g.milestones ?? [] })),
      items: (items.data ?? []).map(normalizeItem),
      completions: (completions.data ?? []) as Completion[],
      overrides: ((overrides.data ?? []) as Override[]).map(normalizeOverride),
    };
    /** Sends to every device of this user; how many took it. */
    const send = async (payload: string) => {
      let ok = 0;
      for (const s of list) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
            TTL: 60 * 30,
            urgency: "high",
          });
          sent++;
          ok++;
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          // The browser dropped this subscription (app uninstalled, permission revoked).
          if (status === 404 || status === 410) await sb.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
        }
      }
      return ok;
    };

    // Evening 하루 요약: once per chosen time a day, within 15 minutes after it.
    // Keyed by the time too, so picking a new time today sends it again.
    const summaryTime = summaryAt.get(userId) ?? "";
    const at = timeToMinutes(summaryTime);
    if (at !== null && minutes >= at && minutes < at + 15) {
      try {
        const summary = dailySummary(all, date);
        const key = `summary|${userId}|${date}|${summaryTime}`;
        if (summary && !(await sb.from("reminder_pushes").insert({ key })).error) {
          const ok = await send(JSON.stringify({ ...summary, tag: `summary-${date}-${summaryTime}` }));
          // Nothing delivered: let the next run (still inside the window) try again.
          if (!ok) await sb.from("reminder_pushes").delete().eq("key", key);
        }
      } catch (e) {
        console.error("daily summary failed", e);
      }
    }

    // 목표 점검: milestones on their due day, and the month's results on its last day,
    // asked as questions ("지원 10곳 달성하셨나요?") at the 하루 요약 time (else 21:00).
    const checkAt = timeToMinutes(summaryTime) ?? 21 * 60;
    if (minutes >= checkAt && minutes < checkAt + 15) {
      try {
        const qs = checkinQuestions(all, buildIndex(all), date);
        const key = `goalcheck|${userId}|${date}`;
        if (qs.length && !(await sb.from("reminder_pushes").insert({ key })).error) {
          const body = qs.slice(0, 3).join("\n") + (qs.length > 3 ? `\n외 ${qs.length - 3}개` : "");
          const ok = await send(JSON.stringify({ title: "🎯 달성 기록", body, tag: `goalcheck-${date}`, url: "/goals?checkin=1" }));
          if (!ok) await sb.from("reminder_pushes").delete().eq("key", key);
        }
      } catch (e) {
        console.error("goal check-in failed", e);
      }
    }

    // 회고: weekly on Sundays, monthly / quarterly / yearly on the period's last day, at 21:00.
    // The review is saved (upserted per period) and a push opens it.
    if (minutes >= REVIEW_AT && minutes < REVIEW_AT + 15) {
      for (const type of reviewsEndingOn(date)) {
        try {
          const key = periodKeyOf(type, date);
          const claim = `review|${userId}|${type}|${key}`;
          if ((await sb.from("reminder_pushes").insert({ key: claim })).error) continue;
          const snapshot = buildReviewSnapshot(all, type, key, date);
          if (!snapshot) continue;
          const insights = renderReviewInsights(snapshot, date);
          await saveReview(sb, userId, snapshot, insights, { ended: false }); // a missing table just means no saved copy
          if (snapshot.empty) continue;
          const ok = await send(
            JSON.stringify({ title: `🗓 ${REVIEW_NAME[type]} 회고 · ${reviewLabel(type, key)}`, body: insights.headline, tag: claim, url: reviewUrl(type, key) }),
          );
          if (!ok) await sb.from("reminder_pushes").delete().eq("key", claim);
        } catch (e) {
          console.error("review failed", e);
        }
      }
    }

    // 00:05 onward: habits left undone on a finished day become 실패, with the app closed too.
    // Once a day per person; the app does the same whenever it's open.
    const af = autoFail.get(userId);
    if (af && minutes >= 5 && minutes < 60) {
      const claim = `autofail|${userId}|${date}`;
      if (!(await sb.from("reminder_pushes").insert({ key: claim })).error) {
        const rows = habitsToFail(all, af.since, date, af.weekStart).map((r) => ({ ...r, user_id: userId, status: "failed" }));
        for (let k = 0; k < rows.length; k += 500) {
          const { error: e } = await sb.from("completions").upsert(rows.slice(k, k + 500), { onConflict: "item_id,date" });
          if (e) {
            console.error("auto-fail failed", e.message);
            await sb.from("reminder_pushes").delete().eq("key", claim);
            break;
          }
        }
        for (const r of rows) all.completions.push({ item_id: r.item_id, date: r.date, status: "failed", count: r.count } as Completion);
      }
    }
    if (!list.length) continue;

    // Just after midnight: the periods that ended yesterday get their final saved copy, with the
    // whole last day in it. From then on that copy is the record and isn't replaced.
    if (minutes < 15) {
      const yesterday = addDays(date, -1);
      for (const type of reviewsEndingOn(yesterday)) {
        try {
          const key = periodKeyOf(type, yesterday);
          const claim = `reviewfinal|${userId}|${type}|${key}`;
          if ((await sb.from("reminder_pushes").insert({ key: claim })).error) continue;
          const snapshot = buildReviewSnapshot(all, type, key, date);
          if (snapshot) await saveReview(sb, userId, snapshot, renderReviewInsights(snapshot, date), { ended: true, finalize: true });
        } catch (e) {
          console.error("review finalize failed", e);
        }
      }
    }

    const data: AppData = { ...all, items: all.items.filter((i) => reminderTimesOf(i).length > 0) };
    if (!data.items.length) continue;
    // Sundays-first matches the app's default; only "주에 N번" items depend on it.
    const occs = occurrencesOn(data, buildIndex(data), date);

    // Handled since its reminder went out (here or on another device): take it off every
    // device's notification shade. Once per check-in count, and once when the day is done.
    const handled = occs.filter((o) => o.done || o.failed || o.count > 0);
    if (handled.length) {
      const sentKeys = handled.flatMap((o) => reminderTimesOf(o.item).map((t) => `${o.item.id}|${date}|${t}`));
      const { data: sentRows } = await sb.from("reminder_pushes").select("key").in("key", sentKeys);
      const sentFor = new Set((sentRows ?? []).map((r) => (r as { key: string }).key.split("|")[0]));
      for (const o of handled) {
        if (!sentFor.has(o.item.id)) continue;
        const state = o.done ? "done" : o.failed ? "failed" : `c${o.count}`;
        const { error: dup } = await sb.from("reminder_pushes").insert({ key: `dismiss|${o.item.id}|${date}|${state}` });
        if (!dup) await send(JSON.stringify({ dismiss: { itemId: o.item.id } }));
      }
    }

    const due = dueReminders(occs, date, minutes);
    for (const r of due) {
      // Right before sending: read the item again. Done, failed, moved or deleted since → not sent.
      const [fresh, done] = await Promise.all([
        sb.from("items").select("id,date,end_date").eq("id", r.occ.item.id).maybeSingle(),
        sb.from("completions").select("status,count").eq("item_id", r.occ.item.id).eq("date", r.occ.date).maybeSingle(),
      ]);
      if (!fresh.data) continue;
      if (done.data && (done.data.status === "failed" || (done.data.status === "done" && (done.data.count ?? r.occ.item.target_count ?? 1) >= (r.occ.item.target_count ?? 1) && !r.occ.item.target_period))) continue;
      const { data: moved } = await sb
        .from("overrides")
        .select("to_date")
        .eq("item_id", r.occ.item.id)
        .eq("from_date", r.occ.origin)
        .maybeSingle();
      if (moved && moved.to_date !== r.occ.date) continue;
      // Claim the reminder first so overlapping runs never send it twice.
      const { error: dup } = await sb.from("reminder_pushes").insert({ key: r.key });
      if (dup) continue;
      const payload = JSON.stringify({
        title: r.title,
        body: r.body,
        tag: r.tag,
        reminder: {
          itemId: r.occ.item.id,
          date: r.occ.date,
          origin: r.occ.origin,
          mode: "supabase",
          uid: userId,
          token: signAction(secret, userId, r.occ.item.id, r.occ.date),
          buttons: reminderButtons(r.occ.item, r.occ.count),
          last: r.last,
        },
      });
      await send(payload);
    }
  }

  // Forget sent reminders after a few days.
  await sb.from("reminder_pushes").delete().neq("key", "cron:heartbeat").lt("sent_at", new Date(Date.now() - 3 * 86400000).toISOString());
  return Response.json({ ok: true, sent });
}
