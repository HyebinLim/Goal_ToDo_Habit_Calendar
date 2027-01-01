"use client";

import { useState, useSyncExternalStore } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { useData } from "./providers/DataProvider";
import { useSettings } from "./providers/SettingsProvider";
import { useToast } from "./providers/ToastProvider";
import { btn, cx } from "./ui";

/** The Android app's package; its widget takes the token through this link. */
export const ANDROID_PACKAGE = "com.goaltodohabit.app";

function newToken() {
  return (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
}

/** On Android, signed in with Google: the widget card applies. */
export function useWidgetAvailable() {
  const { user } = useData();
  const android = useSyncExternalStore(
    () => () => {},
    () => /Android/i.test(navigator.userAgent),
    () => false,
  );
  return Boolean(user && !user.demo && getSupabase() && android);
}

/** Settings: hand the widget of the installed Android app its secret address (one tap). */
export function WidgetCard() {
  const { user } = useData();
  const { settings, update } = useSettings();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const sb = getSupabase();
  if (!useWidgetAvailable()) return null;

  async function connect() {
    if (!sb || !user) return;
    setBusy(true);
    // The widget reads the same secret address as the calendar feed; made here if there's none.
    const { data } = await sb.from("calendar_feeds").select("token").maybeSingle();
    let token = (data?.token as string | undefined) ?? null;
    if (!token) {
      token = newToken();
      const { error } = await sb.from("calendar_feeds").upsert({
        user_id: user.id,
        token,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Seoul",
      });
      if (error) {
        setBusy(false);
        toast({ kind: "error", title: "연결하지 못했어요", body: error.message });
        return;
      }
    }
    setBusy(false);
    const origin = window.location.origin;
    window.location.href =
      `intent://setup?token=${token}&weekStart=${settings.weekStart}&origin=${encodeURIComponent(origin)}` +
      `#Intent;scheme=gthcwidget;package=${ANDROID_PACKAGE};end`;
  }

  return (
    <div className="space-y-2 px-4 py-4">
      <button type="button" className={cx(btn.primary, "w-full")} onClick={connect} disabled={busy}>
        {busy ? "연결 중…" : "홈 화면 위젯 연결"}
      </button>
      <p className="text-[0.6875rem] leading-relaxed text-muted">설치한 Android 앱에서 눌러 주세요 · 그다음 홈 화면에 위젯을 추가하세요</p>
      <label className="flex items-center gap-3 pt-2 text-sm">
        <span className="shrink-0 font-medium">배경 불투명도</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={settings.widgetOpacity}
          onChange={(e) => update({ widgetOpacity: Number(e.target.value) })}
          className="min-w-0 flex-1 accent-[var(--accent)]"
        />
        <span className="w-10 shrink-0 text-right text-xs text-muted tabular-nums">{settings.widgetOpacity}%</span>
      </label>
    </div>
  );
}
