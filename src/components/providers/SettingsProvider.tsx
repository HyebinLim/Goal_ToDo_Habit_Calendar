"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { DEFAULT_TABS, sanitizeTabs, type TabConfig } from "@/lib/tabs";
import { PREFS_APPLIED, markPrefsChanged } from "@/lib/prefsSync";

export type ThemeMode = "system" | "light" | "dark";
/** "goal" is an older saved value; it now means "priority". */
export type TodaySort = "time" | "priority" | "goal";
export type CalendarView = "day" | "week" | "month";
export type CalendarFilter = "all" | "todo" | "habit";
/** How calendar blocks are colored: by goal, or by Eisenhower priority. */
export type FontSize = "sm" | "md" | "lg";
export const FONT_PX: Record<FontSize, number> = { sm: 14.5, md: 16, lg: 17.5 };

export type CalendarColor = "goal" | "tab";

export interface Settings {
  theme: ThemeMode;
  todaySort: TodaySort;
  calendarView: CalendarView;
  calendarFilter: CalendarFilter;
  calendarColor: CalendarColor;
  weekStart: 0 | 1;
  notifications: boolean;
  showCompleted: boolean;
  tabs: TabConfig[];
  /** Calendar: show 02:00–05:00 (hidden by default). */
  showNight: boolean;
  /** Habits not done by midnight are marked 실패 (days from autoFailSince on). */
  autoFailHabits: boolean;
  autoFailSince: string | null;
  /** Calendar timeline zoom (hour height multiplier). */
  calendarZoom: number;
  /** 글자 크기 */
  fontSize: FontSize;
  /** The Android widgets' background, 0 (clear) – 100 (solid). */
  widgetOpacity: number;
}

const DEFAULTS: Settings = {
  theme: "system",
  todaySort: "time",
  calendarView: "week",
  calendarFilter: "all",
  calendarColor: "tab",
  weekStart: 0,
  notifications: true,
  showCompleted: true,
  tabs: DEFAULT_TABS,
  showNight: false,
  autoFailHabits: false,
  autoFailSince: null,
  calendarZoom: 1,
  fontSize: "md",
  widgetOpacity: 95,
};

const KEY = "gthc:settings";

interface Ctx {
  settings: Settings;
  loaded: boolean;
  update: (patch: Partial<Settings>) => void;
}

const SettingsContext = createContext<Ctx>({
  settings: DEFAULTS,
  loaded: false,
  update: () => {},
});

export function useSettings() {
  return useContext(SettingsContext);
}

export function applyTheme(theme: ThemeMode) {
  const dark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", dark ? "#0b0b0f" : "#ffffff");
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const hydrate = () => {
      let stored: Partial<Settings> = {};
      try {
        stored = JSON.parse(localStorage.getItem(KEY) ?? "{}");
      } catch {
        /* ignore */
      }
      setSettings({
        ...DEFAULTS,
        ...stored,
        tabs: sanitizeTabs(stored.tabs),
        calendarColor: stored.calendarColor === "goal" ? "goal" : "tab",
        fontSize: stored.fontSize === "sm" || stored.fontSize === "lg" ? stored.fontSize : "md",
      });
    };
    hydrate();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount
    setLoaded(true);
    // The account's settings arrived from another device.
    window.addEventListener(PREFS_APPLIED, hydrate);
    return () => window.removeEventListener(PREFS_APPLIED, hydrate);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    applyTheme(settings.theme);
    if (settings.theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [settings.theme, loaded]);

  // 글자 크기: the root font size, which every text size follows.
  useEffect(() => {
    if (!loaded) return;
    document.documentElement.style.setProperty("--app-font-size", `${FONT_PX[settings.fontSize]}px`);
  }, [settings.fontSize, loaded]);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
    markPrefsChanged();
  }, []);

  return (
    <SettingsContext.Provider value={{ settings, loaded, update }}>
      {children}
    </SettingsContext.Provider>
  );
}
