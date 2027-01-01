"use client";

import { useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { useData } from "./providers/DataProvider";
import { useSettings } from "./providers/SettingsProvider";
import { useToast } from "./providers/ToastProvider";
import { btn, cx } from "./ui";

/** The Android app's package; its widgets take the token through this link. */
export const ANDROID_PACKAGE = "com.goaltodohabit.app";

function newToken() {
  return (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
}

/**
 * Hands the installed Android app's widgets their secret address (one tap). Opened from a widget
 * that isn't connected yet (/connect-widget).
 */
export function ConnectWidget() {
  const { user } = useData();
  const { settings } = useSettings();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const sb = getSupabase();

  async function connect() {
    if (!sb || !user) return;
    setBusy(true);
    // The widgets read the same secret address as the calendar feed; made here if there's none.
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

  if (!user || user.demo || !sb) {
    return <p className="text-sm text-muted">Google로 로그인한 뒤 연결할 수 있어요.</p>;
  }
  return (
    <button type="button" className={cx(btn.primary, "w-full")} onClick={connect} disabled={busy}>
      {busy ? "연결 중…" : "위젯 연결하기"}
    </button>
  );
}
