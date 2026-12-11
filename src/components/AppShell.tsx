"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { initPwa } from "@/lib/pwa";
import { useData } from "./providers/DataProvider";
import { useEditor } from "./providers/EditorProvider";
import { ReminderManager } from "./ReminderManager";
import { ReminderActions } from "./ReminderActions";
import { DesktopModeNotice } from "./DesktopModeNotice";
import { cx } from "./ui";
import {
  IconCalendar,
  IconGoal,
  IconHabit,
  IconPlus,
  IconSettings,
  IconToday,
  IconTodo,
} from "./icons";

const NAV = [
  { href: "/", label: "오늘", Icon: IconToday },
  { href: "/todos", label: "할 일", Icon: IconTodo },
  { href: "/habits", label: "습관", Icon: IconHabit },
  { href: "/goals", label: "목표", Icon: IconGoal },
  { href: "/calendar", label: "캘린더", Icon: IconCalendar },
];

function isActive(path: string, href: string) {
  return href === "/" ? path === "/" : path.startsWith(href);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { user, ready } = useData();
  const { openItem, openGoal } = useEditor();

  useEffect(() => initPwa(), []);

  const fabAction = () => {
    if (path.startsWith("/goals")) openGoal();
    else if (path.startsWith("/habits")) openItem({ defaults: { kind: "habit" } });
    else openItem({ defaults: { kind: "todo" } });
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
          <span className="text-[15px] font-bold tracking-tight">목표 · 할 일 · 습관</span>
        </Link>
        <button type="button" onClick={fabAction} className="mx-1 mb-4 flex items-center justify-center gap-1.5 rounded-xl bg-accent py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-90">
          <IconPlus width={18} height={18} />
          {path.startsWith("/goals") ? "새 목표" : "새로 만들기"}
        </button>
        <nav className="flex flex-col gap-0.5">
          {NAV.map(({ href, label, Icon }) => (
            <Link
              key={href}
              href={href}
              className={cx(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
                isActive(path, href) ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-fg",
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
              <div className="truncate text-[11px] text-muted">{user.email}</div>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile header */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line/60 bg-bg/85 px-4 py-2.5 backdrop-blur md:hidden">
          <Link href="/" className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-192.png" alt="" width={26} height={26} className="rounded-md" />
            <span className="text-sm font-bold">목표 · 할 일 · 습관</span>
          </Link>
          <Link
            href="/settings"
            aria-label="설정"
            className={cx("rounded-full p-2", isActive(path, "/settings") ? "text-accent" : "text-muted")}
          >
            <IconSettings width={22} height={22} />
          </Link>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-5 pb-28 md:px-8 md:pt-8 md:pb-10">
          <DesktopModeNotice />
          {ready ? children : <LoadingSkeleton />}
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
        <div className="grid grid-cols-5">
          {NAV.map(({ href, label, Icon }) => {
            const active = isActive(path, href);
            return (
              <Link
                key={href}
                href={href}
                className={cx(
                  "flex flex-col items-center gap-0.5 pt-2 pb-1.5 text-[11px] font-medium transition",
                  active ? "text-accent" : "text-muted",
                )}
              >
                <Icon width={22} height={22} strokeWidth={active ? 2.2 : 1.8} />
                {label}
              </Link>
            );
          })}
        </div>
      </nav>

      <ReminderManager />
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
