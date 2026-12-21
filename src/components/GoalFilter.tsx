"use client";

import { useData } from "./providers/DataProvider";
import { GoalDot, cx } from "./ui";

/** Horizontal chip row: "전체", each goal, "목표 없음". value: "all" | goal id | "none" */
export function GoalFilter({ value, onChange, scope = "all" }: { value: string; onChange: (v: string) => void; scope?: string }) {
  const { data } = useData();
  const active = data.goals.filter((g) => !g.archived);
  // Only the goals this tab was set up with in 설정 → 탭 구성.
  const allowed = new Set(filterSelection(scope, [...active.map((g) => g.id), NONE]));
  const goals = active.filter((g) => allowed.has(g.id));
  const chip = (key: string, label: string, color?: string) => (
    <button
      key={key}
      type="button"
      onClick={() => onChange(key)}
      className={cx(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition",
        value === key ? "bg-fg text-bg ring-fg" : "bg-surface text-muted ring-line hover:text-fg",
      )}
    >
      {color && <GoalDot color={color} size={7} />}
      {label}
    </button>
  );
  if (goals.length + (allowed.has(NONE) ? 1 : 0) < 2) return null;
  return (
    <div className="no-scrollbar -mx-4 mb-5 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
      {chip(scope, "전체")}
      {goals.map((g) => chip(g.id, g.title, g.color))}
      {allowed.has(NONE) && chip(NONE, "목표 없음", "var(--line)")}
    </div>
  );
}

/** "not:<id>,<id>…": every item except those of the listed goals ("none" = items without a goal). */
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
