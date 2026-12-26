"use client";

import { useRef, useState } from "react";

/**
 * Wraps an in-app notification so a finger (or mouse) can flick it away: sideways or, with
 * `up`, upward. Past ~70px (or a quick flick) it slides off and `onDismiss` runs; a tap that
 * didn't move still reaches the content.
 */
export function SwipeAway({
  onDismiss,
  up = false,
  className,
  children,
}: {
  onDismiss: () => void;
  up?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const start = useRef<{ x: number; y: number; t: number; id: number } | null>(null);
  const moved = useRef(false);
  const [d, setD] = useState({ x: 0, y: 0 });
  const [leaving, setLeaving] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const end = (e: React.PointerEvent) => {
    const s = start.current;
    start.current = null;
    setDragging(false);
    if (!s) return;
    const dt = Math.max(1, e.timeStamp - s.t);
    const fast = (Math.abs(d.x) + Math.abs(d.y)) / dt > 0.5;
    if (Math.abs(d.x) > 70 || (up && d.y < -40) || (fast && (Math.abs(d.x) > 20 || (up && d.y < -15)))) {
      const out = Math.abs(d.x) >= -d.y ? { x: Math.sign(d.x || 1) * 480, y: 0 } : { x: 0, y: -240 };
      setLeaving(out);
      setTimeout(onDismiss, 160);
    } else setD({ x: 0, y: 0 });
  };

  const pos = leaving ?? d;
  return (
    <div
      className={className}
      style={{
        transform: `translate(${pos.x}px, ${pos.y}px)`,
        opacity: leaving ? 0 : 1 - Math.min(0.6, (Math.abs(pos.x) + Math.abs(pos.y)) / 300),
        transition: dragging ? "none" : "transform 160ms ease, opacity 160ms ease",
        touchAction: up ? "none" : "pan-y",
      }}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        start.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId };
        moved.current = false;
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s || s.id !== e.pointerId) return;
        const x = e.clientX - s.x;
        const y = up ? Math.min(0, e.clientY - s.y) : 0;
        if (!moved.current && Math.abs(x) < 6 && Math.abs(y) < 6) return;
        if (!moved.current) e.currentTarget.setPointerCapture(e.pointerId);
        moved.current = true;
        setDragging(true);
        setD({ x, y });
      }}
      onPointerUp={end}
      onPointerCancel={end}
      // A swipe isn't a tap on the content underneath.
      onClickCapture={(e) => {
        if (moved.current) {
          e.preventDefault();
          e.stopPropagation();
          moved.current = false;
        }
      }}
    >
      {children}
    </div>
  );
}
