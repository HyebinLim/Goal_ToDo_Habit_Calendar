import type { Item } from "./types";
import type { TabConfig } from "./tabs";
import { NONE, filterSelection, matchesGoal } from "./goalFilter";

export const SECTION_COLORS = ["#6366f1", "#f59e0b", "#10b981", "#ec4899", "#06b6d4", "#8b5cf6"];

/**
 * 탭별: each 할 일 / 습관 tab with its own color; an item belongs to the narrowest tab of its kind
 * whose goal filter matches it.
 */
export function makeSections(tabs: TabConfig[], goalIds: string[]) {
  const ids = [...goalIds, NONE];
  const list = tabs
    .filter((t) => t.kind === "todos" || t.kind === "habits")
    .map((t, i) => ({ tab: t, color: SECTION_COLORS[i % SECTION_COLORS.length], size: filterSelection(t.goal, ids).length }));
  const of = (item: Pick<Item, "kind" | "goal_ids">) => {
    let best: (typeof list)[number] | undefined;
    for (const s of list) {
      if ((s.tab.kind === "todos") !== (item.kind === "todo")) continue;
      if (!matchesGoal(item.goal_ids, s.tab.goal)) continue;
      if (!best || s.size < best.size) best = s;
    }
    return best;
  };
  return { list, of };
}
