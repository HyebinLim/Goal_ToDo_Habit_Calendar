import type { Item } from "./types";

/**
 * Puts each 세부 할 일 right below its parent when both are in the same list (keeping list order
 * otherwise). Children whose parent isn't in the list stay where they are.
 */
export function nestUnderParents<T extends { item: Item }>(list: T[]): { entry: T; nested: boolean }[] {
  const present = new Set(list.map((e) => e.item.id));
  const kids = new Map<string, T[]>();
  for (const e of list) {
    const p = e.item.parent_id;
    if (p && present.has(p)) kids.set(p, [...(kids.get(p) ?? []), e]);
  }
  const out: { entry: T; nested: boolean }[] = [];
  for (const e of list) {
    if (e.item.parent_id && present.has(e.item.parent_id)) continue;
    out.push({ entry: e, nested: false });
    for (const k of kids.get(e.item.id) ?? []) out.push({ entry: k, nested: true });
  }
  return out;
}
