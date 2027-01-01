"use client";

import { useEffect } from "react";

const BUILD = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";

/**
 * The app kept open on a phone keeps running the code it first loaded. When it comes back to the
 * screen and a newer version is live, it reloads itself (not while an editor is open).
 */
export function UpdateReloader() {
  useEffect(() => {
    if (BUILD === "dev") return;
    let busy = false;
    const check = async () => {
      if (document.visibilityState !== "visible" || busy) return;
      busy = true;
      try {
        const r = await fetch("/api/version", { cache: "no-store" });
        const { build } = (await r.json()) as { build?: string };
        if (build && build !== "dev" && build !== BUILD && !document.querySelector('[role="dialog"]')) {
          location.reload();
        }
      } catch {
        // offline: try next time
      } finally {
        busy = false;
      }
    };
    void check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, []);
  return null;
}
