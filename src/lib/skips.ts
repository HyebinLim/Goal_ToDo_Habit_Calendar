"use client";

import { closeItemNotifications } from "./pwa";

import { useSyncExternalStore } from "react";

/**
 * Rounds skipped with ✕ on a several-times item, per `${item_id}|${date}`. Kept on this device
 * only: it just moves the time shown in lists on to the next reminder.
 */
const KEY = "gthc:skips";
const EVENT = "gthc:skips";

function read(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

let cache: Record<string, number> | null = null;

/** Skip the round at `time` (its place among the item's sorted reminder times). */
/** Returns true when that was the day's last time: nothing left to move on to. */
export function addSkip(itemId: string, date: string, times: string[], time: string | null | undefined): boolean {
  const sorted = [...new Set(times.map((t) => t.slice(0, 5)))].sort();
  const round = time ? sorted.indexOf(time.slice(0, 5)) : -1;
  if (round < 0) return false;
  const all = read();
  // Keep only the last few days.
  const cutoff = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
  for (const k of Object.keys(all)) if (k.split("|")[1] < cutoff) delete all[k];
  const key = `${itemId}|${date}`;
  all[key] = Math.max(all[key] ?? 0, round + 1);
  localStorage.setItem(KEY, JSON.stringify(all));
  cache = null;
  window.dispatchEvent(new Event(EVENT));
  void closeItemNotifications(itemId);
  return round >= sorted.length - 1;
}

function subscribe(cb: () => void) {
  const on = () => {
    cache = null;
    cb();
  };
  window.addEventListener(EVENT, on);
  window.addEventListener("storage", on);
  return () => {
    window.removeEventListener(EVENT, on);
    window.removeEventListener("storage", on);
  };
}

const EMPTY: Record<string, number> = {};

export function readSkips(): Record<string, number> {
  return typeof window === "undefined" ? {} : read();
}

export function useSkips(): Record<string, number> {
  return useSyncExternalStore(
    subscribe,
    () => (cache ??= read()),
    () => EMPTY,
  );
}
