"use client";

import { useEffect, useRef, useState } from "react";
import type { Goal } from "@/lib/types";
import { IconCheck, IconChevronRight } from "./icons";
import { GoalDot, cx } from "./ui";

/** Dropdown with a checkbox per goal; any number can be selected. */
export function GoalMultiSelect({
  goals,
  value,
  onChange,
}: {
  goals: Goal[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = goals.filter((g) => value.includes(g.id));

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  return (
    <div ref={ref}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="목표 선택"
        onClick={() => setOpen((v) => !v)}
        className={cx(
          "flex w-full items-center gap-2 rounded-xl border bg-surface px-3 py-2 text-left text-sm transition",
          open ? "border-accent ring-2 ring-accent/20" : "border-line",
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          {selected.length === 0 ? (
            <span className="text-muted">선택 안 함</span>
          ) : (
            selected.map((g) => (
              <span key={g.id} className="inline-flex shrink-0 items-center gap-1">
                <GoalDot color={g.color} size={8} />
                {g.title}
              </span>
            ))
          )}
        </span>
        <IconChevronRight
          width={16}
          height={16}
          className={cx("shrink-0 text-muted transition-transform", open ? "-rotate-90" : "rotate-90")}
        />
      </button>
      {open && (
        <ul
          role="listbox"
          aria-multiselectable="true"
          className="pop-in mt-1.5 max-h-56 overflow-y-auto rounded-xl bg-surface py-1 shadow-lg ring-1 ring-line"
        >
          {goals.map((g) => {
            const on = value.includes(g.id);
            return (
              <li key={g.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => onChange(on ? value.filter((x) => x !== g.id) : [...value, g.id])}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-surface-2"
                >
                  <span
                    className={cx(
                      "grid h-[18px] w-[18px] shrink-0 place-items-center rounded-md ring-1 transition",
                      on ? "text-white ring-transparent" : "ring-line",
                    )}
                    style={on ? { background: g.color } : undefined}
                  >
                    {on && <IconCheck width={12} height={12} strokeWidth={3} />}
                  </span>
                  <GoalDot color={g.color} size={8} />
                  <span className="min-w-0 flex-1 truncate">{g.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
