"use client";

import { useData } from "./providers/DataProvider";
import { GoalDot, cx } from "./ui";
import { NONE, filterSelection } from "@/lib/goalFilter";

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

export { ANY, EXCLUDE, NONE, encodeSelection, filterGoalIds, filterSelection, matchesGoal } from "@/lib/goalFilter";
