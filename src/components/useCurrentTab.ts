"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { currentTab } from "@/lib/tabs";
import { useSettings } from "./providers/SettingsProvider";

/** The configured tab the current page belongs to (its name and preset goal filter). */
export function useCurrentTab() {
  const path = usePathname();
  const params = useSearchParams();
  const { settings } = useSettings();
  return currentTab(settings.tabs, path, params.get("tab"));
}
