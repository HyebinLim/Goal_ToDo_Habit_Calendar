/** Bottom-nav / sidebar tabs the user picks in 설정. 설정 itself is always shown. */
export type TabKind = "today" | "calendar" | "todos" | "habits" | "goals";

export interface TabConfig {
  id: string;
  kind: TabKind;
  label: string;
  /** 할 일 / 습관 tabs: preset goal filter ("all" | goal id | "none"). */
  goal: string;
}

export const TAB_KINDS: Record<TabKind, { path: string; label: string }> = {
  today: { path: "/", label: "오늘" },
  calendar: { path: "/calendar", label: "캘린더" },
  todos: { path: "/todos", label: "할 일" },
  habits: { path: "/habits", label: "습관" },
  goals: { path: "/goals", label: "목표" },
};

export const TAB_ORDER: TabKind[] = ["today", "calendar", "todos", "habits", "goals"];
/** Not counting 설정. */
export const MAX_TABS = 6;

export const DEFAULT_TABS: TabConfig[] = TAB_ORDER.map((kind) => ({
  id: kind,
  kind,
  label: TAB_KINDS[kind].label,
  goal: "all",
}));

export const hasGoalFilter = (kind: TabKind) => kind === "todos" || kind === "habits";
/** Only 할 일 and 습관 can appear more than once (each copy with its own goal filter). */
export const canRepeat = hasGoalFilter;

/** The first tab of a kind keeps the plain path; extra copies add ?tab=<id>. */
export function tabHref(tab: TabConfig, tabs: TabConfig[]): string {
  const first = tabs.find((t) => t.kind === tab.kind);
  const path = TAB_KINDS[tab.kind].path;
  return first?.id === tab.id ? path : `${path}?tab=${encodeURIComponent(tab.id)}`;
}

/** Which configured tab the current URL shows, if any. */
export function currentTab(tabs: TabConfig[], pathname: string, tabParam: string | null): TabConfig | undefined {
  const kind = TAB_ORDER.find((k) =>
    k === "today" ? pathname === "/" : pathname.startsWith(TAB_KINDS[k].path),
  );
  if (!kind) return undefined;
  if (tabParam) {
    const t = tabs.find((x) => x.id === tabParam && x.kind === kind);
    if (t) return t;
  }
  return tabs.find((t) => t.kind === kind);
}

/** Keeps a stored list usable: known kinds only, unique ids, 1..MAX_TABS entries. */
export function sanitizeTabs(value: unknown): TabConfig[] {
  if (!Array.isArray(value)) return DEFAULT_TABS;
  const seen = new Set<string>();
  const out: TabConfig[] = [];
  for (const v of value) {
    if (!v || typeof v !== "object") continue;
    const t = v as Partial<TabConfig>;
    if (!t.kind || !(t.kind in TAB_KINDS) || typeof t.id !== "string" || seen.has(t.id)) continue;
    if (!canRepeat(t.kind) && out.some((x) => x.kind === t.kind)) continue;
    seen.add(t.id);
    out.push({
      id: t.id,
      kind: t.kind,
      label: typeof t.label === "string" && t.label.trim() ? t.label.slice(0, 12) : TAB_KINDS[t.kind].label,
      goal: typeof t.goal === "string" && hasGoalFilter(t.kind) ? t.goal : "all",
    });
    if (out.length === MAX_TABS) break;
  }
  return out.length ? out : DEFAULT_TABS;
}
