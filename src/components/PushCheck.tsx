"use client";

import { useState } from "react";
import { btn, cx } from "./ui";

interface Report {
  configured?: { cronSecret: boolean; serviceKey: boolean; vapidPublic: boolean; vapidPrivate: boolean };
  dbError?: string | null;
  devices?: number;
  thisDevice?: boolean | null;
  lastCron?: string | null;
  lastSent?: string | null;
  error?: string;
}
type Line = { ok: boolean | null; text: string };

function ago(iso: string) {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return `${Math.max(s, 0)}초 전`;
  if (s < 5400) return `${Math.round(s / 60)}분 전`;
  if (s < 172800) return `${Math.round(s / 3600)}시간 전`;
  return `${Math.round(s / 86400)}일 전`;
}

async function deviceEndpoint() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    return (await reg?.pushManager.getSubscription())?.endpoint ?? null;
  } catch {
    return null;
  }
}

/** 설정 → 알림 점검: walks the chain that delivers reminders with the app closed. */
export function PushCheck() {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    const out: Line[] = [];
    out.push({
      ok: typeof Notification !== "undefined" && Notification.permission === "granted",
      text: "이 기기에서 알림 권한이 허용되지 않았어요",
    });
    const ep = await deviceEndpoint();
    out.push({ ok: Boolean(ep), text: "이 기기가 푸시에 등록되지 않았어요" });
    let r: Report = {};
    try {
      const res = await fetch(`/api/push/check${ep ? `?endpoint=${encodeURIComponent(ep)}` : ""}`, { redirect: "manual" });
      r = res.ok ? await res.json() : { error: `서버 응답 ${res.status || "로그인 필요"}` };
    } catch {
      r = { error: "서버에 연결하지 못했어요" };
    }
    if (r.error) out.push({ ok: false, text: r.error });
    const c = r.configured;
    if (c) {
      const missing = [
        !c.vapidPublic && "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
        !c.vapidPrivate && "VAPID_PRIVATE_KEY",
        !c.cronSecret && "CRON_SECRET",
        !c.serviceKey && "SUPABASE_SERVICE_ROLE_KEY",
      ].filter(Boolean);
      out.push({ ok: missing.length === 0, text: missing.length ? `Vercel 값 없음: ${missing.join(", ")}` : "" });
    }
    if (r.dbError) {
      // The rest can't be read without the database, so it would only repeat this.
      out.push({ ok: false, text: `데이터베이스: ${r.dbError}` });
    } else if (c?.serviceKey) {
      if (r.devices !== undefined && !(r.thisDevice ?? r.devices > 0)) {
        out.push({ ok: false, text: r.devices ? "서버에 이 기기가 등록되지 않았어요" : "서버에 등록된 기기가 없어요" });
      }
      const fresh = r.lastCron && Date.now() - new Date(r.lastCron).getTime() < 12 * 60_000;
      if (!fresh) {
        out.push({
          ok: false,
          text: r.lastCron ? `5분마다 확인 요청이 멈췄어요 (마지막 ${ago(r.lastCron)})` : "5분마다 확인 요청이 한 번도 오지 않았어요",
        });
      }
    }
    const bad = out.filter((l) => l.ok === false);
    if (!bad.length) {
      const extra = [r.lastCron && `마지막 확인 ${ago(r.lastCron)}`, r.lastSent && `마지막 알림 ${ago(r.lastSent)}`].filter(Boolean);
      setLines([{ ok: true, text: `모두 정상이에요${extra.length ? ` · ${extra.join(" · ")}` : ""}` }]);
      setBusy(false);
      return;
    }
    setLines(bad);
    setBusy(false);
  }

  async function sendTest() {
    setTest("10초 뒤에 보내요. 지금 앱을 완전히 닫아 주세요.");
    try {
      const res = await fetch("/api/push/check", { method: "POST", redirect: "manual" });
      const j = res.ok ? await res.json() : null;
      const results: { ok: boolean; status?: number }[] = j?.results ?? [];
      if (!res.ok) setTest(`보내지 못했어요 (서버 응답 ${res.status || "로그인 필요"})`);
      else if (!results.length) setTest("등록된 기기가 없어요");
      else {
        const fails = results.filter((x) => !x.ok);
        setTest(
          fails.length
            ? `${results.length}대 중 ${fails.length}대 실패 (${fails.map((f) => f.status ?? "?").join(", ")})`
            : `${results.length}대로 보냈어요`,
        );
      }
    } catch {
      setTest("보낸 결과를 받지 못했어요. 알림이 왔는지 확인해 주세요.");
    }
  }

  return (
    <div className="px-4 py-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm font-medium">알림 점검</div>
        <div className="flex gap-1.5">
          <button type="button" className={btn.outline} disabled={busy} onClick={run}>
            {busy ? "확인 중…" : "점검"}
          </button>
          <button type="button" className={btn.outline} onClick={sendTest}>
            테스트 푸시
          </button>
        </div>
      </div>
      {lines && (
        <ul className="mt-2 space-y-1 text-xs">
          {lines.map((l, i) => (
            <li key={i} className={cx(l.ok === false ? "text-red-500" : "text-muted")}>
              {l.ok === null ? "•" : l.ok ? "✅" : "❌"} {l.text}
            </li>
          ))}
        </ul>
      )}
      {test && <p className="mt-2 text-xs text-muted">{test}</p>}
    </div>
  );
}
