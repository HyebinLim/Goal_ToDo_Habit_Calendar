"use client";

import { GoalProgressToast } from "./GoalProgressToast";
import { PrefsSync } from "./PrefsSync";
import { filterGoalIds } from "./GoalFilter";
import { AutoFailHabits } from "./AutoFailHabits";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { initPwa } from "@/lib/pwa";
import { useData } from "./providers/DataProvider";
import { useEditor } from "./providers/EditorProvider";
import { ReminderManager } from "./ReminderManager";
import { UpdateReloader } from "./UpdateReloader";
import { ReminderActions } from "./ReminderActions";
import { DesktopModeNotice } from "./DesktopModeNotice";
import { cx } from "./ui";
import { useSettings } from "./providers/SettingsProvider";
import { useCurrentTab } from "./useCurrentTab";
import { tabHref, type TabKind } from "@/lib/tabs";
import { useStoredChoice } from "@/lib/useCollapsed";
import {
  IconCalendar,
  IconChevronLeft,
  IconChevronRight,
  IconGoal,
  IconHabit,
  IconPlus,
  IconSettings,
  IconToday,
  IconTodo,
} from "./icons";

const ICONS: Record<TabKind, typeof IconToday> = {
  today: IconToday,
  calendar: IconCalendar,
  todos: IconTodo,
  habits: IconHabit,
  goals: IconGoal,
};

function isActive(path: string, href: string) {
  return href === "/" ? path === "/" : path.startsWith(href);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { user, ready } = useData();
  const { openItem, openGoal } = useEditor();
  const { settings } = useSettings();
  const tab = useCurrentTab();
  // PC sidebar: full, or folded to an icon rail (kept on this device).
  const [side, setSide] = useStoredChoice<"open" | "folded">("sidebar", "open", ["open", "folded"]);
  const folded = side === "folded";
  // The + button steps aside while scrolling down (so buttons under it can be tapped) and
  // comes back on scrolling up or at the top.
  const [fabHidden, setFabHidden] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 8) return;
      setFabHidden(y > last && y > 80);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const onSettings = path.startsWith("/settings");
  // The tabs chosen in 설정 (copies of a kind get their own name and goal filter).
  const nav = settings.tabs.map((t) => ({
    key: t.id,
    href: tabHref(t, settings.tabs),
    label: t.label,
    Icon: ICONS[t.kind],
    active: !onSettings && tab?.id === t.id,
  }));

  useEffect(() => initPwa(), []);

  // The 오늘 widget's 할 일 추가 / 습관 추가: /?new=todo|habit&date=YYYY-MM-DD opens a new one.
  useEffect(() => {
    if (!user || !ready) return;
    const q = new URLSearchParams(window.location.search);
    const kind = q.get("new");
    if (kind !== "todo" && kind !== "habit") return;
    const date = q.get("date");
    q.delete("new");
    q.delete("date");
    window.history.replaceState(null, "", window.location.pathname + (q.size ? `?${q}` : ""));
    openItem({ defaults: { kind, ...(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { date } : {}) } });
  }, [user, ready, openItem]);

  const fabAction = () => {
    const goal = tab ? filterGoalIds(tab.goal) : [];
    if (path.startsWith("/goals")) openGoal();
    else if (path.startsWith("/habits")) openItem({ defaults: { kind: "habit", goal_ids: goal } });
    else openItem({ defaults: { kind: "todo", goal_ids: path.startsWith("/todos") ? goal : [] } });
  };

  if (!user) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh">
      {/* Desktop sidebar (folds to icons) */}
      <aside
        className={cx(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface py-5 transition-[width] md:flex",
          folded ? "w-[68px] px-2" : "w-60 px-3",
        )}
      >
        <div className={cx("mb-6 flex items-center", folded ? "flex-col gap-3" : "gap-1 pr-0")}>
          <Link href="/" className={cx("flex min-w-0 flex-1 items-center gap-2.5", folded ? "justify-center" : "px-3")} title="오늘">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-192.png" alt="" width={30} height={30} className="shrink-0 rounded-lg" />
            {!folded && <span className="truncate text-[0.9375rem] font-bold tracking-tight">목표 · 할 일 · 습관</span>}
          </Link>
          <button
            type="button"
            onClick={() => setSide(folded ? "open" : "folded")}
            aria-label={folded ? "메뉴 펼치기" : "메뉴 접기"}
            title={folded ? "메뉴 펼치기" : "메뉴 접기"}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg"
          >
            {folded ? <IconChevronRight width={18} height={18} /> : <IconChevronLeft width={18} height={18} />}
          </button>
        </div>
        <button
          type="button"
          onClick={fabAction}
          title={folded ? (path.startsWith("/goals") ? "새 목표" : "새로 만들기") : undefined}
          className={cx(
            "mb-4 flex items-center justify-center gap-1.5 rounded-xl bg-accent py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-90",
            folded ? "mx-auto w-11" : "mx-1",
          )}
        >
          <IconPlus width={18} height={18} />
          {!folded && (path.startsWith("/goals") ? "새 목표" : "새로 만들기")}
        </button>
        <nav className="flex flex-col gap-0.5">
          {nav.map(({ key, href, label, Icon, active }) => (
            <Link
              key={key}
              href={href}
              title={folded ? label : undefined}
              className={cx(
                "flex items-center gap-3 rounded-xl py-2.5 text-sm font-medium transition",
                folded ? "justify-center px-0" : "px-3",
                active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-fg",
              )}
            >
              <Icon width={20} height={20} className="shrink-0" />
              {!folded && label}
            </Link>
          ))}
        </nav>
        <div className="mt-auto">
          <Link
            href="/settings"
            title={folded ? "설정" : undefined}
            className={cx(
              "flex items-center gap-3 rounded-xl py-2.5 text-sm font-medium transition",
              folded ? "justify-center px-0" : "px-3",
              isActive(path, "/settings") ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-fg",
            )}
          >
            <IconSettings width={20} height={20} className="shrink-0" />
            {!folded && "설정"}
          </Link>
          <div className={cx("mt-2 flex items-center gap-2.5 rounded-xl py-2", folded ? "justify-center" : "px-3")} title={folded ? user.name : undefined}>
            <Avatar name={user.name} url={user.avatarUrl} />
            {!folded && (
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold">{user.name}</div>
                <div className="truncate text-[0.6875rem] text-muted">{user.email}</div>
              </div>
            )}
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(152px+env(safe-area-inset-bottom))] md:px-8 md:pt-8 md:pb-10">
          <DesktopModeNotice />
          {/* A copy of a tab is a fresh page with its own filter. */}
          {ready ? <Fragment key={tab?.id ?? path}>{children}</Fragment> : <LoadingSkeleton />}
        </main>
      </div>

      {/* Mobile FAB (not on settings or the reviews, which add nothing) */}
      {!path.startsWith("/settings") && !path.startsWith("/reviews") && (
        <button
          type="button"
          onClick={fabAction}
          aria-label="새로 만들기"
          className={`fixed right-4 bottom-[calc(76px+env(safe-area-inset-bottom))] z-30 grid h-14 w-14 place-items-center rounded-2xl bg-accent text-white shadow-lg shadow-accent/30 transition duration-200 active:scale-95 md:hidden ${
            fabHidden ? "pointer-events-none translate-y-6 scale-75 opacity-0" : ""
          }`}
        >
          <IconPlus width={26} height={26} />
        </button>
      )}

      {/* Mobile bottom nav */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur md:hidden">
        <div className="grid" style={{ gridTemplateColumns: `repeat(${nav.length}, minmax(0, 1fr))` }}>
          {nav.map(({ key, href, label, Icon, active }) => {
            return (
              <Link
                key={key}
                href={href}
                className={cx(
                  "flex min-w-0 flex-col items-center gap-0.5 px-0.5 pt-2 pb-1.5 text-[0.6875rem] font-medium transition",
                  active ? "text-accent" : "text-muted",
                )}
              >
                <Icon width={22} height={22} strokeWidth={active ? 2.2 : 1.8} />
                <span className="w-full truncate text-center">{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <ReminderManager />
      <UpdateReloader />
      <AutoFailHabits />
      <GoalProgressToast />
      <PrefsSync />
      <ReminderActions />
    </div>
  );
}

export function Avatar({ name, url, size = 32 }: { name: string; url: string | null; size?: number }) {
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt="" width={size} height={size} referrerPolicy="no-referrer" className="shrink-0 rounded-full" />
    );
  }
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent"
      style={{ width: size, height: size }}
    >
      {name.slice(0, 1)}
    </span>
  );
}

function LoadingSkeleton() {
  return (
    <div className="space-y-3">
      <div className="h-8 w-40 animate-pulse rounded-lg bg-surface-2" />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-16 animate-pulse rounded-2xl bg-surface-2" />
      ))}
    </div>
  );
}
