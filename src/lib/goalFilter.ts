/** Goal filters of 할 일 / 습관 tabs: "all", a goal id, "none", "any", or "not:<ids>" (the unchecked ones). */
export const EXCLUDE = "not:";
/** Pseudo goal id for items without a goal. */
export const NONE = "none";

/** The checked ids (goal ids and "none") a filter value stands for. */
export function filterSelection(filter: string, ids: string[]): string[] {
  if (filter === "all") return ids;
  if (filter === NONE) return [NONE];
  if (filter === ANY) return ids.filter((i) => i !== NONE);
  if (filter.startsWith(EXCLUDE)) {
    const ex = new Set(filter.slice(EXCLUDE.length).split(","));
    return ids.filter((i) => !ex.has(i));
  }
  return ids.includes(filter) ? [filter] : ids;
}

/** Stores a selection: "all", one goal id, "none", or the unchecked ones (so new goals show up). */
export function encodeSelection(sel: string[], ids: string[]): string {
  const on = ids.filter((i) => sel.includes(i));
  if (on.length === ids.length) return "all";
  if (on.length === 1) return on[0];
  return EXCLUDE + ids.filter((i) => !on.includes(i)).join(",");
}
/** Every item linked to at least one goal (목표 없음 제외). */
export const ANY = "any";

/** Goals a new item made under this filter starts with: only a single chosen goal. */
export function filterGoalIds(filter: string): string[] {
  return filter === "all" || filter === "none" || filter === ANY || filter.startsWith(EXCLUDE) ? [] : [filter];
}

export function matchesGoal(goalIds: readonly string[], filter: string) {
  if (filter === "all") return true;
  if (filter === "none") return goalIds.length === 0;
  if (filter === ANY) return goalIds.length > 0;
  if (filter.startsWith(EXCLUDE)) {
    const ex = new Set(filter.slice(EXCLUDE.length).split(","));
    return goalIds.length === 0 ? !ex.has(NONE) : goalIds.some((g) => !ex.has(g));
  }
  return goalIds.includes(filter);
}
