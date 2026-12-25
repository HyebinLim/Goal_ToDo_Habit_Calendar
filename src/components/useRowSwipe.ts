"use client";

import { useRef, useState } from "react";

/** How far (px) a row has to be pulled before letting go runs its action. */
export const SWIPE_ACTION_PX = 90;

/**
 * Swipe on a list row (finger, or mouse drag on a PC): the row follows the finger sideways; let go past
 * SWIPE_ACTION_PX and onLeft / onRight runs. Vertical drags stay page scrolls.
 */
export function useRowSwipe(onLeft: () => void, onRight: () => void) {
  const [dx, setDx] = useState(0);
  const g = useRef<{ id: number; x: number; y: number; on: boolean } | null>(null);
  const moved = useRef(false);

  const end = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    g.current = null;
    const d = dx;
    setDx(0);
    if (!s.on) return;
    if (d <= -SWIPE_ACTION_PX) onLeft();
    else if (d >= SWIPE_ACTION_PX) onRight();
  };

  return {
    dx,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        // Touch, or on a PC the mouse: drag the row sideways with the left button held.
        if (e.pointerType === "mouse" ? e.button !== 0 : e.pointerType !== "touch") return;
        moved.current = false;
        g.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
      },
      onPointerMove: (e: React.PointerEvent) => {
        const s = g.current;
        if (!s || s.id !== e.pointerId) return;
        const x = e.clientX - s.x;
        const y = e.clientY - s.y;
        if (!s.on) {
          if (Math.abs(y) > 10 && Math.abs(y) > Math.abs(x)) return void (g.current = null);
          if (Math.abs(x) < 12) return;
          s.on = true;
          moved.current = true;
          // A mouse drag must not select the row's text.
          window.getSelection()?.removeAllRanges();
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        }
        setDx(Math.max(-160, Math.min(160, x)));
      },
      onPointerUp: end,
      onPointerCancel: () => {
        g.current = null;
        setDx(0);
      },
      // A swipe is not a tap on whatever was under the finger.
      onClickCapture: (e: React.MouseEvent) => {
        if (!moved.current) return;
        moved.current = false;
        e.stopPropagation();
        e.preventDefault();
      },
    },
  };
}
