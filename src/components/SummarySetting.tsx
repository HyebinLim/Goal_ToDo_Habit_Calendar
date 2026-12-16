"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { TimeField } from "./TimeField";
import { useToast } from "./providers/ToastProvider";
import { Switch } from "./ui";

const DEFAULT_TIME = "21:30";

/** 설정 → 알림: when the server sends the evening 하루 요약 (stored in user_prefs). */
export function SummarySetting() {
  const toast = useToast();
  const [time, setTime] = useState<string | null>(null);
  const [lastTime, setLastTime] = useState(DEFAULT_TIME);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    void sb
      .from("user_prefs")
      .select("summary_time")
      .maybeSingle()
      .then(({ data }) => {
        const t = (data as { summary_time: string | null } | null)?.summary_time ?? null;
        setTime(t);
        if (t) setLastTime(t);
        setLoaded(true);
      });
  }, []);

  async function save(next: string | null) {
    const prev = time;
    setTime(next);
    if (next) setLastTime(next);
    const sb = getSupabase();
    const { error } = sb
      ? await sb.from("user_prefs").upsert({ summary_time: next, updated_at: new Date().toISOString() })
      : { error: null };
    if (error) {
      setTime(prev);
      toast({ kind: "error", title: "저장하지 못했어요", body: error.message });
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3.5">
      <div className="min-w-0 truncate text-sm font-medium whitespace-nowrap">하루 요약 알림</div>
      <div className="flex shrink-0 items-center gap-2">
        {time && (
          <TimeField
            value={time}
            onChange={(v) => void save(v)}
            label="하루 요약 시간"
            compact
            className="w-[5.5rem] rounded-xl border border-line bg-surface focus-within:border-accent"
          />
        )}
        <Switch
          checked={Boolean(time)}
          onChange={(v) => loaded && void save(v ? lastTime : null)}
          label="하루 요약 알림"
        />
      </div>
    </div>
  );
}
