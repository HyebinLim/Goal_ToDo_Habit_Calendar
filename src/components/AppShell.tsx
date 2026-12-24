"use client";

import { GoalProgressToast } from "./GoalProgressToast";
import { filterGoalIds } from "./GoalFilter";
import { AutoFailHabits } from "./AutoFailHabits";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect } from "react";
import { initPwa } from "@/lib/pwa";
import { useData } from "./providers/DataProvider";
import { useEditor } from "./providers/EditorProvider";
import { ReminderManager } from "./ReminderManager";
import { ReminderActions } from "./ReminderActions";
import { DesktopModeNotice } from "./DesktopModeNotice";
import { cx } from "./ui";
import { useSettings } from "./providers/SettingsProvider";
import { useCurrentTab } from "./useCurrentTab";
import { tabHref, type TabKind } from "@/lib/tabs";
import {
  IconCalendar,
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
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-surface px-3 py-5 md:flex">
        <Link href="/" className="mb-6 flex items-center gap-2.5 px-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-192.png" alt="" width={30} height={30} className="rounded-lg" />
          <span className="text-[0.9375rem] font-bold tracking-tight">목표 · 할 일 · 습관</span>
        </Link>
        <button type="button" onClick={fabAction} className="mx-1 mb-4 flex items-center justify-center gap-1.5 rounded-xl bg-accent py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-90">
          <IconPlus width={18} height={18} />
          {path.startsWith("/goals") ? "새 목표" : "새로 만들기"}
        </button>
        <nav className="flex flex-col gap-0.5">
          {nav.map(({ key, href, label, Icon, active }) => (
            <Link
              key={key}
              href={href}
              className={cx(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
                active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-fg",
              )}
            >
              <Icon width={20} height={20} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="mt-auto">
          <Link
            href="/settings"
            className={cx(
              "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
              isActive(path, "/settings") ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-fg",
            )}
          >
            <IconSettings width={20} height={20} />
            설정
          </Link>
          <div className="mt-2 flex items-center gap-2.5 rounded-xl px-3 py-2">
            <Avatar name={user.name} url={user.avatarUrl} />
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold">{user.name}</div>
              <div className="truncate text-[0.6875rem] text-muted">{user.email}</div>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-28 md:px-8 md:pt-8 md:pb-10">
          <DesktopModeNotice />
          {/* A copy of a tab is a fresh page with its own filter. */}
          {ready ? <Fragment key={tab?.id ?? path}>{children}</Fragment> : <LoadingSkeleton />}
        </main>
      </div>

      {/* Mobile FAB */}
      {!path.startsWith("/settings") && (
        <button
          type="button"
          onClick={fabAction}
          aria-label="새로 만들기"
          className="fixed right-4 bottom-[calc(76px+env(safe-area-inset-bottom))] z-30 grid h-14 w-14 place-items-center rounded-2xl bg-accent text-white shadow-lg shadow-accent/30 transition active:scale-95 md:hidden"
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
      <AutoFailHabits />
      <GoalProgressToast />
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
