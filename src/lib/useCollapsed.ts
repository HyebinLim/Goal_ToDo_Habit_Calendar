"use client";

import { useCallback, useEffect, useState } from "react";

/** Keys the user folded in one place (a list's sections, or parent todos), kept on this device. */
export function useCollapsed(scope: string) {
  const storageKey = `gthc:collapsed:${scope}`;
  const [keys, setKeys] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this device's storage
      if (raw) setKeys(new Set(JSON.parse(raw) as string[]));
    } catch {
      /* ignore */
    }
  }, [storageKey]);
  const toggle = useCallback(
    (key: string) =>
      setKeys((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        try {
          localStorage.setItem(storageKey, JSON.stringify([...next]));
        } catch {
          /* ignore */
        }
        return next;
      }),
    [storageKey],
  );
  return { isCollapsed: (key: string) => keys.has(key), toggle };
}

/** A choice kept on this device (e.g. a tab's sort order); `allowed` guards against stale values. */
export function useStoredChoice<T extends string>(storageKey: string, fallback: T, allowed: readonly T[]) {
  const key = `gthc:choice:${storageKey}`;
  const [value, setValue] = useState<T>(fallback);
  useEffect(() => {
    try {
      const v = localStorage.getItem(key) as T | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this device's storage
      if (v && allowed.includes(v)) setValue(v);
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = (v: T) => {
    setValue(v);
    try {
      localStorage.setItem(key, v);
    } catch {
      /* ignore */
    }
  };
  return [value, set] as const;
}
