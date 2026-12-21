"use client";

import { useData } from "./providers/DataProvider";
import { GoalDot, cx } from "./ui";

/** Horizontal chip row: "전체", each goal, "목표 없음". value: "all" | goal id | "none" */
export function GoalFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data } = useData();
  const goals = data.goals.filter((g) => !g.archived);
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
  if (goals.length === 0) return null;
  return (
    <div className="no-scrollbar -mx-4 mb-5 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
      {value === ANY && chip(ANY, "목표 없음 제외")}
      {value.startsWith(EXCLUDE) &&
        (() => {
          const g = goals.find((x) => x.id === value.slice(EXCLUDE.length));
          return g ? chip(value, `${g.title} 제외`) : null;
        })()}
      {chip("all", "전체")}
      {goals.map((g) => chip(g.id, g.title, g.color))}
      {chip("none", "목표 없음", "var(--line)")}
    </div>
  );
}

/** "not:<goal id>": every item except the ones linked to that goal. */
export const EXCLUDE = "not:";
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
  if (filter.startsWith(EXCLUDE)) return !goalIds.includes(filter.slice(EXCLUDE.length));
  return goalIds.includes(filter);
}
