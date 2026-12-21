"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { useData } from "./providers/DataProvider";
import { useSettings } from "./providers/SettingsProvider";
import { useToast } from "./providers/ToastProvider";
import { btn, cx, inputCls } from "./ui";

function newToken() {
  return (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
}

/** Settings section: a secret read-only JSON address another AI can open without logging in. */
export function AiFeedCard() {
  const { user } = useData();
  const { settings } = useSettings();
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
    sb.from("ai_feeds")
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
    return <div className="px-4 py-3.5 text-xs text-muted">Google 로그인(Supabase 연결) 상태에서 사용할 수 있어요.</div>;
  }

  const url = token ? `${window.location.origin}/api/ai/${token}${settings.weekStart === 1 ? "?week=mon" : ""}` : "";

  async function create() {
    if (!sb || !user) return;
    if (token && !window.confirm("새 주소를 만들까요?\n지금 주소는 더 이상 열리지 않아요.")) return;
    setBusy(true);
    const t = newToken();
    const { error } = await sb.from("ai_feeds").upsert({
      user_id: user.id,
      token: t,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Seoul",
    });
    setBusy(false);
    if (error) {
      setSetupError(true);
      toast({ kind: "error", title: "주소를 만들지 못했어요", body: error.message });
      return;
    }
    setSetupError(false);
    setToken(t);
  }

  async function revoke() {
    if (!sb || !user) return;
    if (!window.confirm("AI 읽기 주소를 끌까요?\n이 주소로는 더 이상 데이터를 볼 수 없어요.")) return;
    setBusy(true);
    const { error } = await sb.from("ai_feeds").delete().eq("user_id", user.id);
    setBusy(false);
    if (error) {
      toast({ kind: "error", title: "끄지 못했어요", body: error.message });
      return;
    }
    setToken(null);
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
      <p className="text-xs leading-relaxed text-muted">
        로그인 없이 목표 · 할 일 · 습관 · 최근 30일 기록을 읽을 수 있는 주소예요. 읽기만 가능하고, 주소를 아는
        사람은 누구나 볼 수 있어요.
      </p>
      {loading ? (
        <div className="h-10 animate-pulse rounded-xl bg-surface-2" />
      ) : setupError && !token ? (
        <div className="rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-100 dark:ring-amber-900">
          데이터베이스 준비가 필요해요. Supabase SQL Editor에서 최신 <code>supabase/schema.sql</code>을 실행한 뒤
          새로고침해 주세요.
          <button type="button" className={cx(btn.outline, "mt-2 w-full")} onClick={create} disabled={busy}>
            다시 시도
          </button>
        </div>
      ) : !token ? (
        <button type="button" className={cx(btn.primary, "w-full")} onClick={create} disabled={busy}>
          AI 읽기 주소 만들기
        </button>
      ) : (
        <>
          <div className="flex gap-2">
            <input readOnly value={url} className={cx(inputCls, "min-w-0 font-mono text-[11px]")} onFocus={(e) => e.target.select()} />
            <button type="button" className={btn.outline} onClick={copy}>
              복사
            </button>
          </div>
          <div className="flex justify-end gap-1">
            <a href={url} target="_blank" rel="noreferrer" className={cx(btn.ghost, "mr-auto text-xs")}>
              열어 보기
            </a>
            <button type="button" className={cx(btn.ghost, "text-xs")} onClick={create} disabled={busy}>
              주소 새로 만들기
            </button>
            <button type="button" className={cx(btn.danger, "text-xs")} onClick={revoke} disabled={busy}>
              끄기
            </button>
          </div>
        </>
      )}
    </div>
  );
}
