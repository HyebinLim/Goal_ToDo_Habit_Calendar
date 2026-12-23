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
