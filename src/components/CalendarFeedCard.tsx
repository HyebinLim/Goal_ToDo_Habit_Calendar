"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { useData } from "./providers/DataProvider";
import { useToast } from "./providers/ToastProvider";
import { btn, cx, inputCls } from "./ui";

function newToken() {
  return (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
}

/** Settings section: create / copy / revoke the Google Calendar subscription URL. */
type Check = { ok: boolean; text: string };

export function CalendarFeedCard() {
  const { user } = useData();
  const toast = useToast();
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [setupError, setSetupError] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<Check | null>(null);
  const isMobile = useSyncExternalStore(
    () => () => {},
    () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent),
    () => false,
  );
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
    toast({ kind: "info", title: token ? "새 주소를 만들었어요" : "구독 주소를 만들었어요" });
  }

  async function revoke() {
    if (!sb || !user) return;
    if (!window.confirm("구독 주소를 삭제할까요?\n이 주소를 구독 중인 구글 캘린더에는 더 이상 일정이 표시되지 않아요.")) return;
    setBusy(true);
    const { error } = await sb.from("calendar_feeds").delete().eq("user_id", user.id);
    setBusy(false);
    if (error) {
      toast({ kind: "error", title: "삭제하지 못했어요", body: error.message });
      return;
    }
    setToken(null);
    toast({ kind: "info", title: "구독 주소를 삭제했어요" });
  }

  async function check() {
    setChecking(true);
    setCheckResult(null);
    let result: Check;
    try {
      // No cookies: this is how Google's servers will see the address.
      const res = await fetch(url, { credentials: "omit", cache: "no-store", redirect: "manual" });
      const body = res.type === "opaqueredirect" ? "" : await res.text();
      if (res.ok && body.startsWith("BEGIN:VCALENDAR")) {
        const n = body.split("BEGIN:VEVENT").length - 1;
        result = {
          ok: true,
          text: `정상이에요 (일정 ${n}개). 안 보이면 아래 1·2번을 확인하세요.`,
        };
      } else if (res.type === "opaqueredirect" || res.status === 401 || res.status === 403 || (!res.ok && /vercel/i.test(body.slice(0, 2000)))) {
        result = {
          ok: false,
          text: "Vercel 접근 보호가 막고 있어요. Vercel → Settings → Deployment Protection을 끄세요.",
        };
      } else if (res.status === 404) {
        result = { ok: false, text: "만료된 주소예요. 주소 새로 만들기를 누르세요." };
      } else {
        result = {
          ok: false,
          text: `서버 오류(${res.status}). 최신 SQL을 실행했는지 확인하세요.`,
        };
      }
    } catch {
      result = { ok: false, text: "연결하지 못했어요. 인터넷을 확인하세요." };
    }
    setCheckResult(result);
    setChecking(false);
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
      <p className="text-xs text-muted">시간을 정한 할 일·습관을 구글 캘린더에서 볼 수 있어요.</p>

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
          {isMobile && (
            <p className="rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-100 dark:ring-amber-900">
              휴대폰에선 추가가 안 돼요. <b>복사</b>해서 PC에서 추가하세요.
            </p>
          )}
          <button type="button" className={cx(btn.outline, "w-full")} onClick={check} disabled={checking}>
            {checking ? "확인 중…" : "연결 확인"}
          </button>
          {checkResult && (
            <p
              className={cx(
                "rounded-xl p-3 text-xs leading-relaxed ring-1",
                checkResult.ok
                  ? "bg-emerald-50 text-emerald-900 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-100 dark:ring-emerald-900"
                  : "bg-red-50 text-red-800 ring-red-200 dark:bg-red-950/40 dark:text-red-100 dark:ring-red-900",
              )}
            >
              {checkResult.ok ? "✅ " : "⚠️ "}
              {checkResult.text}
            </p>
          )}
          <div className="flex justify-end gap-1">
            <button type="button" className={cx(btn.ghost, "text-xs")} onClick={create} disabled={busy}>
              주소 새로 만들기
            </button>
            <button type="button" className={cx(btn.danger, "text-xs")} onClick={revoke} disabled={busy}>
              연동 끄기
            </button>
          </div>
          <ol className="list-decimal space-y-1 rounded-xl bg-surface-2/60 py-3 pr-3 pl-8 text-xs leading-relaxed text-muted">
            <li>
              PC에서 <b>Google 캘린더에 추가</b> (또는 다른 캘린더 + → URL로 추가)
            </li>
            <li>휴대폰 구글 캘린더 앱 → 설정 → 이 캘린더 <b>동기화</b> 켜기</li>
            <li>홈 화면에 구글 캘린더 <b>위젯</b> 추가 (선택)</li>
          </ol>
          <p className="text-[0.6875rem] leading-relaxed text-muted">
            반영까지 몇 시간 걸릴 수 있어요 · 주소는 공유하지 마세요
          </p>
        </>
      )}
    </div>
  );
}
