"use client";

import { useRef, useState } from "react";

const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE = 8;
/** Dragging this far right (px) puts the row under the one above it as a 세부 할 일. */
const NEST_PX = 36;

/** What a drop does: the group's ids in their new order, and the row's parent after it. */
export interface ListDrop {
  ids: string[];
  id: string;
  parent: string | null;
}

/**
 * 사용자 정의 순서: press and hold a row (≈0.45s), drag it up or down within its group, let go.
 * Rows carry data-drag-id and data-drag-group; `onDrop` gets the group's ids in the new order.
 */
export function useListDrag(onDrop: (drop: ListDrop) => void) {
  const [drag, setDrag] = useState<{ id: string; dy: number; dx: number; before: string | null; after: string | null; nest: boolean } | null>(null);
  const justDragged = useRef(false);

  function start(e: React.PointerEvent<HTMLElement>, id: string, group: string) {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const sy0 = window.scrollY;
    let held = false;
    let ended = false;
    let lastY = y0;
    let lastX = x0;
    let all: string[] = [];
    let others: { id: string; top: number; bottom: number; parent: string | null }[] = [];
    let insertAt = -1;
    let target: { parent: string | null } = { parent: null };
    const me = e.currentTarget.dataset;
    const myParent = me.dragParent || null;
    const nestable = me.dragNest === "1";

    const timer = window.setTimeout(() => {
      held = true;
      navigator.vibrate?.(15);
      const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-drag-id]")).filter((n) => n.dataset.dragGroup === group);
      all = nodes.map((n) => n.dataset.dragId!);
      // Its own 세부 할 일 move with it: they are not places to drop.
      others = nodes
        .filter((n) => n.dataset.dragId !== id && n.dataset.dragParent !== id)
        .map((n) => {
          const r = n.getBoundingClientRect();
          return { id: n.dataset.dragId!, top: r.top + window.scrollY, bottom: r.bottom + window.scrollY, parent: n.dataset.dragParent || null };
        });
      place();
    }, LONG_PRESS_MS);
    const noScroll = (ev: TouchEvent) => {
      if (held) ev.preventDefault();
    };
    window.addEventListener("touchmove", noScroll, { passive: false });

    const place = () => {
      const py = lastY + window.scrollY;
      insertAt = others.findIndex((o) => py < (o.top + o.bottom) / 2);
      if (insertAt === -1) insertAt = others.length;
      // Between two 세부 할 일 of a todo: one of them. Otherwise a todo of its own, unless dragged
      // to the right under a row (then a 세부 할 일 of that row's todo).
      const above = others[insertAt - 1];
      const below = others[insertAt];
      if (nestable && below?.parent) target = { parent: below.parent };
      else if (nestable && above && lastX - x0 > NEST_PX) target = { parent: above.parent ?? above.id };
      else target = { parent: null };
      setDrag({
        id,
        dy: lastY - y0 + (window.scrollY - sy0),
        dx: target.parent ? Math.min(NEST_PX, Math.max(0, lastX - x0)) : 0,
        before: below?.id ?? null,
        after: insertAt === others.length ? (above?.id ?? null) : null,
        nest: Boolean(target.parent),
      });
    };
    let raf = 0;
    const autoScroll = () => {
      raf = 0;
      if (ended || !held) return;
      const edge = 80;
      const h = window.innerHeight;
      const v = lastY < edge ? -Math.ceil((edge - lastY) / 4) : h - lastY < edge ? Math.ceil((edge - (h - lastY)) / 4) : 0;
      if (!v) return;
      const before = window.scrollY;
      window.scrollBy(0, v);
      if (window.scrollY !== before) place();
      raf = requestAnimationFrame(autoScroll);
    };
    const onMove = (ev: PointerEvent) => {
      if (ended) return;
      lastY = ev.clientY;
      lastX = ev.clientX;
      if (!held) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > MOVE_TOLERANCE) finish(false);
        return;
      }
      place();
      if (!raf) raf = requestAnimationFrame(autoScroll);
    };
    const finish = (commit: boolean) => {
      if (ended) return;
      ended = true;
      window.clearTimeout(timer);
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("touchmove", noScroll);
      setDrag(null);
      if (!held) return;
      // The tap that ends a drag must not open the row.
      justDragged.current = true;
      window.setTimeout(() => (justDragged.current = false), 400);
      if (!commit || insertAt < 0) return;
      const ids = others.map((o) => o.id);
      ids.splice(insertAt, 0, id);
      if (ids.join() !== all.join() || target.parent !== myParent) onDrop({ ids, id, parent: target.parent });
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  }

  const line = "var(--accent)";
  /** Props for a draggable row wrapper. */
  /** `parent`: its todo when the row is a 세부 할 일; `nest`: it may become one (or move between todos). */
  const props = (id: string, group: string, opts: { parent?: string | null; nest?: boolean } = {}) => ({
    "data-drag-id": id,
    "data-drag-group": group,
    "data-drag-parent": opts.parent ?? "",
    "data-drag-nest": opts.nest ? "1" : "0",
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => start(e, id, group),
    onClickCapture: (e: React.MouseEvent) => {
      if (!justDragged.current) return;
      e.preventDefault();
      e.stopPropagation();
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    className:
      drag?.id === id ? "relative z-20 rounded-2xl shadow-xl transition-shadow select-none" : "select-none",
    style: {
      ...(drag?.id === id ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : {}),
      // The landing line; indented when the row lands as a 세부 할 일.
      ...(drag && drag.id !== id && drag.before === id ? { boxShadow: `${drag.nest ? 24 : 0}px -5px 0 -3px ${line}` } : {}),
      ...(drag && drag.id !== id && drag.after === id ? { boxShadow: `${drag.nest ? 24 : 0}px 5px 0 -3px ${line}` } : {}),
      borderRadius: 16,
    } as React.CSSProperties,
  });
  return { props, dragging: drag !== null };
}
