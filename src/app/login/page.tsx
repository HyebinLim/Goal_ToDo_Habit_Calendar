"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabase } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { DEMO_FLAG } from "@/components/providers/DataProvider";
import { btn } from "@/components/ui";

export default function LoginPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("error")) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read URL once on mount
      setError("로그인에 실패했어요. 다시 시도해 주세요.");
    }
  }, []);

  async function signInWithGoogle() {
    const sb = getSupabase();
    if (!sb) return;
    setLoading(true);
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      setError(error.message);
      setLoading(false);
    }
  }

  function startDemo() {
    localStorage.setItem(DEMO_FLAG, "1");
    router.replace("/");
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <div className="mb-10 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-192.png" alt="" width={72} height={72} className="mx-auto mb-5 rounded-2xl shadow-lg shadow-accent/20" />
          <h1 className="text-2xl font-bold tracking-tight">목표 · 할 일 · 습관</h1>
          <p className="mt-2 text-sm text-muted">
            목표를 세우고, 할 일과 습관으로 하루를 채워보세요.
            <br />
            휴대폰과 PC에서 실시간으로 동기화돼요.
          </p>
        </div>

        {isSupabaseConfigured ? (
          <button
            type="button"
            onClick={signInWithGoogle}
            disabled={loading}
            className="flex w-full items-center justify-center gap-3 rounded-2xl border border-line bg-surface py-3.5 text-sm font-semibold shadow-sm transition hover:bg-surface-2 disabled:opacity-60"
          >
            <GoogleLogo />
            {loading ? "이동 중…" : "Google 계정으로 계속하기"}
          </button>
        ) : (
          <div className="space-y-3">
            <div className="rounded-2xl bg-amber-50 p-4 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-100 dark:ring-amber-900">
              <b>Supabase가 아직 설정되지 않았어요.</b>
              <br />
              <code>.env.local</code>에 <code>NEXT_PUBLIC_SUPABASE_URL</code>과{" "}
              <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>를 넣으면 Google 로그인과 실시간 동기화가
              활성화돼요. 지금은 이 브라우저에만 저장되는 체험 모드로 사용할 수 있어요.
            </div>
            <button type="button" onClick={startDemo} className={`${btn.primary} w-full py-3.5`}>
              로컬 체험 모드로 시작
            </button>
          </div>
        )}

        {error && <p className="mt-4 text-center text-sm text-red-500">{error}</p>}
      </div>
    </main>
  );
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.6 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
