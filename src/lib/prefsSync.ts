/**
 * Screen settings saved to the account (user_prefs.ui), so every device looks the same: the
 * settings object plus the per-list choices (sort orders, folded sections, the sidebar).
 */
export const PREFS_CHANGED = "gthc:prefs-changed";
export const PREFS_APPLIED = "gthc:prefs-applied";
const STAMP = "gthc:ui-updated";
const KEYS = (k: string) => k === "gthc:settings" || k.startsWith("gthc:choice:") || k.startsWith("gthc:collapsed:");

export interface UiPrefs {
  updatedAt: number;
  values: Record<string, string>;
}

/** Call after a local change to any synced setting. */
export function markPrefsChanged() {
  try {
    localStorage.setItem(STAMP, String(Date.now()));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(PREFS_CHANGED));
}

export function localPrefs(): UiPrefs {
  const values: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && KEYS(k)) values[k] = localStorage.getItem(k) ?? "";
  }
  return { updatedAt: Number(localStorage.getItem(STAMP) ?? 0), values };
}

/** Puts the account's settings on this device and tells the screens to read them again. */
export function applyPrefs(p: UiPrefs) {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k && KEYS(k) && !(k in p.values)) localStorage.removeItem(k);
  }
  for (const [k, v] of Object.entries(p.values)) if (KEYS(k)) localStorage.setItem(k, v);
  localStorage.setItem(STAMP, String(p.updatedAt));
  window.dispatchEvent(new Event(PREFS_APPLIED));
}
