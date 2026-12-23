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

/**
 * Folding on top of nestUnderParents: a parent with 세부 할 일 in the list gets `kids` (open state
 * and a toggle), and the rows of a folded parent are left out.
 */
export function foldNested<T extends { item: Item }>(
  rows: { entry: T; nested: boolean }[],
  isCollapsed: (parentId: string) => boolean,
  toggle: (parentId: string) => void,
): { entry: T; nested: boolean; kids?: { open: boolean; onToggle: () => void } }[] {
  const parents = new Set(rows.filter((r) => r.nested).map((r) => r.entry.item.parent_id!));
  return rows
    .filter((r) => !(r.nested && isCollapsed(r.entry.item.parent_id!)))
    .map((r) =>
      !r.nested && parents.has(r.entry.item.id)
        ? { ...r, kids: { open: !isCollapsed(r.entry.item.id), onToggle: () => toggle(r.entry.item.id) } }
        : r,
    );
}
