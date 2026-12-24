"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconClock } from "./icons";
import { cx } from "./ui";

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const two = (n: number) => String(n).padStart(2, "0");

/**
 * Reads what was typed: "930", "0930", "9:30", "9.30", "9시 30분", "9" (→ 09:00),
 * "오후 3시" / "pm 3" (→ 15:00). Returns "HH:MM" or null.
 */
export function parseTime(raw: string): string | null {
  let s = raw.trim().toLowerCase();
  if (!s) return null;
  const pm = /오후|pm|p\.m/.test(s);
  const am = /오전|am|a\.m/.test(s);
  s = s.replace(/오전|오후|a\.?m\.?|p\.?m\.?/g, " ").replace(/분/g, "").trim();
  let h: number;
  let m: number;
  const parts = s.split(/[^0-9]+/).filter(Boolean);
  if (parts.length >= 2) {
    h = Number(parts[0]);
    m = Number(parts[1]);
  } else if (parts.length === 1) {
    const d = parts[0];
    if (d.length <= 2) [h, m] = [Number(d), 0];
    else if (d.length === 3) [h, m] = [Number(d.slice(0, 1)), Number(d.slice(1))];
    else if (d.length === 4) [h, m] = [Number(d.slice(0, 2)), Number(d.slice(2))];
    else return null;
  } else return null;
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  if (h > 23 || m > 59) return null;
  return `${two(h)}:${two(m)}`;
}

/**
 * A time box you can type into, with a clock button that opens two plain lists:
 * hours 00–23 and minutes in steps of 5 (no endless wheel).
 */
export function TimeField({
  value,
  onChange,
  label,
  className,
  compact = false,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  label: string;
  className?: string;
  compact?: boolean;
}) {
  const [text, setText] = useState(value ?? "");
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);

  const shown = editing ? text : (value ?? "");
  const [h, m] = (value ?? "").split(":").map(Number);

  const commit = () => {
    setEditing(false);
    if (!text.trim()) return; // an emptied box keeps the old time
    const t = parseTime(text);
    if (t) onChange(t);
  };

  useLayoutEffect(() => {
    if (!open || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const height = 232;
    const up = r.bottom + height + 8 > window.innerHeight && r.top > height + 8;
    const width = 156;
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      top: up ? r.top - height - 4 : r.bottom + 4,
      up,
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      const t = e.target as Node;
      if (box.current?.contains(t) || pop.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onScroll = (e: Event) => {
      if (pop.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", () => setOpen(false), { once: true });
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  // Bring the chosen hour / minute into view when the lists open.
  useEffect(() => {
    if (!open || !pos) return;
    pop.current?.querySelectorAll<HTMLElement>("[data-on=true]").forEach((el) => el.scrollIntoView({ block: "center" }));
  }, [open, pos]);

  const pick = (nh: number, nm: number, done: boolean) => {
    onChange(`${two(nh)}:${two(nm)}`);
    if (done) setOpen(false);
  };
  const baseH = Number.isFinite(h) ? h : 9;
  const baseM = Number.isFinite(m) ? m : 0;

  return (
    <div ref={box} className={cx("relative flex items-center", className)}>
      <input
        type="text"
        inputMode="numeric"
        aria-label={label}
        placeholder="--:--"
        className={cx(
          "w-full bg-transparent tabular-nums outline-none",
          compact ? "py-1.5 pr-10 pl-2 text-[0.8125rem]" : "min-h-10 py-2 pr-9 pl-3 text-sm",
        )}
        value={shown}
        onFocus={(e) => {
          setText(value ?? "");
          setEditing(true);
          e.currentTarget.select();
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
      <button
        type="button"
        aria-label={`${label} 고르기`}
        className={cx(
          "absolute top-1/2 -translate-y-1/2 rounded-md p-1 text-muted hover:text-fg",
          compact ? "right-4" : "right-1.5",
        )}
        onClick={() => setOpen((o) => !o)}
      >
        <IconClock width={compact ? 14 : 16} height={compact ? 14 : 16} />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={pop}
            role="dialog"
            aria-label={`${label} 고르기`}
            className="fixed z-[200] flex h-[232px] w-[156px] overflow-hidden rounded-xl border border-line bg-surface text-sm shadow-lg"
            style={{ left: pos.left, top: pos.top }}
          >
            <ul className="flex-1 overflow-y-auto overscroll-contain border-r border-line py-1" aria-label="시">
              {HOURS.map((x) => (
                <li key={x}>
                  <button
                    type="button"
                    data-on={x === h}
                    className={cx(
                      "w-full py-1.5 text-center tabular-nums",
                      x === h ? "bg-accent font-semibold text-white" : "hover:bg-surface-2",
                    )}
                    onClick={() => pick(x, baseM, false)}
                  >
                    {two(x)}
                  </button>
                </li>
              ))}
            </ul>
            <ul className="flex-1 overflow-y-auto overscroll-contain py-1" aria-label="분">
              {MINUTES.map((x) => (
                <li key={x}>
                  <button
                    type="button"
                    data-on={x === m}
                    className={cx(
                      "w-full py-1.5 text-center tabular-nums",
                      x === m ? "bg-accent font-semibold text-white" : "hover:bg-surface-2",
                    )}
                    onClick={() => pick(baseH, x, true)}
                  >
                    {two(x)}
                  </button>
                </li>
              ))}
            </ul>
          </div>,
          document.body,
        )}
    </div>
  );
}
