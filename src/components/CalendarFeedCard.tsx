"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { useData } from "./providers/DataProvider";
import { useToast } from "./providers/ToastProvider";
import { btn, cx, inputCls } from "./ui";

function newToken() {
  return (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
}

/** Settings section: create / copy / revoke the Google Calendar subscription URL. */

export function CalendarFeedCard() {
  const { user } = useData();
  const toast = useToast();
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [setupError, setSetupError] = useState(false);
  const sb = getSupabase();

  useEffect(() => {
    if (!sb || !user || user.demo) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing to load in demo mode
      setLoading(false);
      return;
    }
    sb.from("calendar_feeds")
      .select("token")
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) setSetupError(true);
        setToken((data?.token as string | undefined) ?? null);
        setLoading(false);
      });
  }, [sb, user]);

  if (!user) return null;

  if (user.demo || !sb) {
    return (
      <div className="px-4 py-3.5 text-xs text-muted">
        Google 로그인 후 사용할 수 있어요.
      </div>
    );
  }

  const url = token ? `${window.location.origin}/api/calendar/${token}.ics` : "";
  const googleAddUrl = token
    ? `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(url.replace(/^https?:/, "webcal:"))}`
    : "";

  async function create() {
    if (!sb || !user) return;
    setBusy(true);
    const t = newToken();
    const { error } = await sb.from("calendar_feeds").upsert({
      user_id: user.id,
      token: t,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Seoul",
    });
    setBusy(false);
    if (error) {
      setSetupError(true);
      toast({ kind: "error", title: "구독 주소를 만들지 못했어요", body: error.message });
      return;
    }
    setSetupError(false);
    setToken(t);
    toast({ kind: "info", title: "구독 주소를 만들었어요" });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast({ kind: "info", title: "주소를 복사했어요" });
    } catch {
      toast({ kind: "error", title: "복사하지 못했어요", body: "주소를 길게 눌러 직접 복사해 주세요." });
    }
  }

  return (
    <div className="space-y-3 px-4 py-4">
      {loading ? (
        <div className="h-10 animate-pulse rounded-xl bg-surface-2" />
      ) : setupError && !token ? (
        <div className="rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-100 dark:ring-amber-900">
          Supabase에서 최신 <code>schema.sql</code>을 실행한 뒤 새로고침하세요.
          <button type="button" className={cx(btn.outline, "mt-2 w-full")} onClick={create} disabled={busy}>
            다시 시도
          </button>
        </div>
      ) : !token ? (
        <button type="button" className={cx(btn.primary, "w-full")} onClick={create} disabled={busy}>
          구독 주소 만들기
        </button>
      ) : (
        <>
          <div className="flex gap-2">
            <input readOnly value={url} className={cx(inputCls, "min-w-0 font-mono text-[0.6875rem]")} onFocus={(e) => e.target.select()} />
            <button type="button" className={btn.outline} onClick={copy}>
              복사
            </button>
          </div>
          <a href={googleAddUrl} target="_blank" rel="noreferrer" className={cx(btn.primary, "w-full")}>
            Google 캘린더에 추가
          </a>
          <p className="text-[0.6875rem] leading-relaxed text-muted">
            PC에서 추가해야 해요 · 반영까지 몇 시간 걸릴 수 있어요
          </p>
        </>
      )}
    </div>
  );
}
