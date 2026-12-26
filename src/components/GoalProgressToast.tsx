"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SwipeAway } from "./SwipeAway";

interface GoalProgress {
  goalId: string;
  title: string;
  from: number;
  to: number;
  /** Other goals the item is linked to. */
  more: number;
}

/**
 * After a check on an item linked to a goal: "목표명  42% → 45% (+3%p)" for 1.8s, just above the
 * bottom tab bar. A newer check replaces it. Tapping opens the goal's review.
 */
export function GoalProgressToast() {
  const router = useRouter();
  const [toast, setToast] = useState<(GoalProgress & { key: number }) | null>(null);
  const timer = useRef(0);
  const seq = useRef(0);

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<GoalProgress>).detail;
      window.clearTimeout(timer.current);
      setToast({ ...d, key: ++seq.current });
      timer.current = window.setTimeout(() => setToast(null), 1800);
    };
    window.addEventListener("gthc:goal-progress", on);
    return () => {
      window.removeEventListener("gthc:goal-progress", on);
      window.clearTimeout(timer.current);
    };
  }, []);

  if (!toast) return null;
  const from = Math.round(toast.from * 100);
  const to = Math.round(toast.to * 100);
  const d = to - from;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[90] flex justify-start px-3 pr-[84px] md:bottom-6 md:justify-center md:pr-3">
      <SwipeAway key={toast.key} onDismiss={() => setToast(null)} className="pointer-events-auto max-w-full min-w-0">
      <button
        type="button"
        onClick={() => {
          setToast(null);
          router.push(`/goals?goal=${encodeURIComponent(toast.goalId)}`);
        }}
        className="pop-in flex max-w-full min-w-0 items-center gap-2 rounded-full bg-fg/90 px-4 py-2.5 text-[0.8125rem] font-semibold text-bg shadow-lg backdrop-blur"
      >
        <span className="min-w-0 truncate">
          {toast.title}
          {toast.more > 0 && <span className="font-medium opacity-70"> 외 {toast.more}개</span>}
        </span>
        <span className="shrink-0 tabular-nums">
          {from}% → {to}%
          <span className={d > 0 ? "text-emerald-300 dark:text-emerald-600" : "opacity-70"}> ({d >= 0 ? "+" : "−"}{Math.abs(d)}%p)</span>
        </span>
      </button>
      </SwipeAway>
    </div>
  );
}
