"use client";

import { useRef, useState } from "react";

const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE = 8;

/**
 * 사용자 정의 순서: press and hold a row (≈0.45s), drag it up or down within its group, let go.
 * Rows carry data-drag-id and data-drag-group; `onDrop` gets the group's ids in the new order.
 */
export function useListDrag(onDrop: (ids: string[]) => void) {
  const [drag, setDrag] = useState<{ id: string; dy: number; before: string | null; after: string | null } | null>(null);
  const justDragged = useRef(false);

  function start(e: React.PointerEvent<HTMLElement>, id: string, group: string) {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const sy0 = window.scrollY;
    let held = false;
    let ended = false;
    let lastY = y0;
    let all: string[] = [];
    let others: { id: string; top: number; bottom: number }[] = [];
    let insertAt = -1;

    const timer = window.setTimeout(() => {
      held = true;
      navigator.vibrate?.(15);
      const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-drag-id]")).filter((n) => n.dataset.dragGroup === group);
      all = nodes.map((n) => n.dataset.dragId!);
      others = nodes
        .filter((n) => n.dataset.dragId !== id)
        .map((n) => {
          const r = n.getBoundingClientRect();
          return { id: n.dataset.dragId!, top: r.top + window.scrollY, bottom: r.bottom + window.scrollY };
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
      setDrag({
        id,
        dy: lastY - y0 + (window.scrollY - sy0),
        before: others[insertAt]?.id ?? null,
        after: insertAt === others.length ? (others[others.length - 1]?.id ?? null) : null,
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
      if (ids.join() !== all.join()) onDrop(ids);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  }

  const line = "var(--accent)";
  /** Props for a draggable row wrapper. */
  const props = (id: string, group: string) => ({
    "data-drag-id": id,
    "data-drag-group": group,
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
      ...(drag?.id === id ? { transform: `translateY(${drag.dy}px)` } : {}),
      ...(drag && drag.id !== id && drag.before === id ? { boxShadow: `0 -5px 0 -3px ${line}` } : {}),
      ...(drag && drag.id !== id && drag.after === id ? { boxShadow: `0 5px 0 -3px ${line}` } : {}),
      borderRadius: 16,
    } as React.CSSProperties,
  });
  return { props, dragging: drag !== null };
}
