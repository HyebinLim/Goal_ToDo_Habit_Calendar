"use client";

import { useEffect } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { PREFS_CHANGED, applyPrefs, localPrefs, type UiPrefs } from "@/lib/prefsSync";
import { useData } from "./providers/DataProvider";

/**
 * Keeps the screen settings the same on every device of the account: the newer copy wins.
 * Pulled on start, when the app comes back to the foreground and every minute; pushed shortly
 * after a change here.
 */
export function PrefsSync() {
  const { user } = useData();
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !user || user.demo) return;
    let push: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    const save = async () => {
      const p = localPrefs();
      if (!p.updatedAt) {
        p.updatedAt = Date.now();
        localStorage.setItem("gthc:ui-updated", String(p.updatedAt));
      }
      await sb.from("user_prefs").upsert({ user_id: user.id, ui: p, updated_at: new Date().toISOString() });
    };
    const pull = async () => {
      if (busy) return;
      busy = true;
      try {
        const { data, error } = await sb.from("user_prefs").select("ui").maybeSingle();
        if (error) return; // e.g. the ui column isn't there yet: settings stay on this device
        const remote = (data?.ui ?? null) as UiPrefs | null;
        const local = localPrefs();
        if (remote && remote.updatedAt > local.updatedAt) applyPrefs(remote);
        else if (!remote || local.updatedAt > remote.updatedAt) await save();
      } finally {
        busy = false;
      }
    };
    const onChange = () => {
      clearTimeout(push);
      push = setTimeout(() => void save(), 800);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void pull();
    };
    void pull();
    const tick = setInterval(onVisible, 60_000);
    window.addEventListener(PREFS_CHANGED, onChange);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(push);
      clearInterval(tick);
      window.removeEventListener(PREFS_CHANGED, onChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user]);
  return null;
}
