"use client";

import { useEffect, useRef } from "react";
import { IconCheck, IconSort, IconX } from "./icons";
import { SettingsGear } from "./SettingsGear";

export const GOAL_COLORS = [
  "#6366f1", // indigo
  "#3b82f6", // blue
  "#06b6d4", // cyan
  "#10b981", // emerald
  "#84cc16", // lime
  "#f59e0b", // amber
  "#f97316", // orange
  "#ef4444", // red
  "#ec4899", // pink
  "#a855f7", // purple
  "#64748b", // slate
];

export const KIND_COLOR = { todo: "#6366f1", habit: "#10b981" } as const;

export function cx(...cls: (string | false | null | undefined)[]) {
  return cls.filter(Boolean).join(" ");
}

/* Circular completion checkbox ------------------------------------------------ */
export function CheckCircle({
  checked,
  onChange,
  color = "var(--accent)",
  size = 22,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  color?: string;
  size?: number;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label ?? (checked ? "완료 취소" : "완료")}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="group relative grid shrink-0 place-items-center rounded-full transition-transform active:scale-90"
      style={{ width: size + 12, height: size + 12, margin: -6 }}
    >
      <span
        className={cx(
          "grid place-items-center rounded-full border-2 transition-colors",
          checked && "check-pop",
        )}
        style={{
          width: size,
          height: size,
          borderColor: color,
          background: checked ? color : "transparent",
        }}
      >
        {checked ? (
          <IconCheck width={size * 0.62} height={size * 0.62} stroke="white" strokeWidth={3} />
        ) : (
          <span
            className="rounded-full opacity-0 transition-opacity group-hover:opacity-30"
            style={{ width: size * 0.5, height: size * 0.5, background: color }}
          />
        )}
      </span>
    </button>
  );
}

/* Sort toggle: one pill that cycles through its options ------------------------ */
export function SortToggle<T extends string>({
  value,
  onChange,
  options,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  size?: "sm" | "md";
}) {
  const i = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <button
      type="button"
      aria-label="정렬 바꾸기"
      className={cx(
        "flex shrink-0 items-center gap-1 rounded-full bg-surface-2 font-medium whitespace-nowrap hover:text-accent",
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-[0.8125rem]",
      )}
      onClick={() => onChange(options[(i + 1) % options.length].value)}
    >
      <IconSort width={size === "sm" ? 13 : 15} height={size === "sm" ? 13 : 15} className="text-muted" />
      {options[i].label}
    </button>
  );
}

/* Segmented control ------------------------------------------------------------ */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode }[];
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={cx("inline-flex rounded-xl bg-surface-2 p-1 ring-1 ring-line/60", className)}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "flex-1 whitespace-nowrap rounded-lg font-medium transition-all",
            size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-1.5 text-sm",
            value === o.value ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* Toggle switch ---------------------------------------------------------------- */
export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative h-6 w-11 shrink-0 rounded-full transition-colors",
        checked ? "bg-accent" : "bg-line",
      )}
    >
      <span
        className={cx(
          "absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform",
          checked && "translate-x-5",
        )}
      />
    </button>
  );
}

/* Modal / bottom sheet ------------------------------------------------------------ */
/** History steps the sheets took back themselves; their popstate events aren't the back button. */
let selfBacks = 0;
let ignoringPop = false;
/** A sheet that just closed; if another opens straight after (review → 편집), it takes over its history entry. */
let handingOver: string | null = null;
let popWatcher = false;
function watchSelfBacks() {
  if (popWatcher) return;
  popWatcher = true;
  // Registered before any sheet's own listener, so it runs first for every popstate.
  window.addEventListener("popstate", () => {
    ignoringPop = selfBacks > 0;
    if (ignoringPop) selfBacks--;
  });
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  centered = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** A small dialog in the middle of the screen instead of a bottom sheet. */
  centered?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  // The phone's back button closes the sheet instead of leaving the page.
  useEffect(() => {
    if (!open) return;
    watchSelfBacks();
    const id = Math.random().toString(36).slice(2);
    if (handingOver && window.history.state?.__modal === handingOver) {
      handingOver = null;
      window.history.replaceState({ ...window.history.state, __modal: id }, "");
    } else {
      window.history.pushState({ ...window.history.state, __modal: id }, "");
    }
    const onPop = () => {
      // Ignore the "back" a sheet does for itself when it closes (e.g. one sheet replacing another).
      if (!ignoringPop) closeRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      // Closed from inside (저장 / 취소 / ✕): drop the entry we added.
      if (window.history.state?.__modal === id) {
        handingOver = id;
        setTimeout(() => {
          if (handingOver !== id) return; // another sheet took the entry over
          handingOver = null;
          selfBacks++;
          window.history.back();
        }, 0);
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className={cx("fixed inset-0 z-50 flex justify-center", centered ? "items-center px-5" : "items-end md:items-center")}
      role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <div
        ref={panel}
        className={cx(
          "pop-in relative flex max-h-[92dvh] w-full flex-col bg-surface shadow-2xl",
          centered ? "max-w-sm rounded-3xl" : "rounded-t-3xl md:max-w-lg md:rounded-3xl",
        )}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="text-base font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="-mr-2 rounded-full p-2 text-muted hover:bg-surface-2"
          >
            <IconX width={20} height={20} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div
            className="border-t border-line px-5 pt-3"
            // Keep the buttons clear of the phone's navigation bar / home indicator.
            style={{ paddingBottom: "calc(max(env(safe-area-inset-bottom), 0.75rem) + 1.25rem)" }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Field({
  label,
  children,
  right,
}: {
  label: string;
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label className="text-xs font-semibold tracking-wide text-muted">{label}</label>
        {right}
      </div>
      {children}
    </div>
  );
}

export const inputCls =
  "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20";

export const btn = {
  primary:
    "inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-90 active:scale-[0.98] disabled:opacity-40",
  ghost:
    "inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-muted transition hover:bg-surface-2 hover:text-fg",
  outline:
    "inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-sm font-medium transition hover:bg-surface-2",
  danger:
    "inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-red-500 transition hover:bg-red-500/10",
};

export function GoalDot({ color, size = 8 }: { color: string; size?: number }) {
  return (
    <span
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, background: color }}
    />
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-line px-6 py-12 text-center">
      <div className="text-sm font-semibold">{title}</div>
      {body && <p className="mt-1 text-xs text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function SectionHeader({
  title,
  count,
  color,
  right,
  collapsed,
  onToggle,
}: {
  title: string;
  count?: number;
  color?: string;
  right?: React.ReactNode;
  /** With onToggle: the header folds / unfolds its section. */
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  const label = (
    <>
      {color && <GoalDot color={color} size={10} />}
      <h3 className="text-[0.8125rem] font-semibold text-muted">{title}</h3>
      {count !== undefined && <span className="text-xs text-muted/70">{count}</span>}
      {onToggle && (
        <svg
          viewBox="0 0 24 24"
          width={14}
          height={14}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cx("text-muted/70 transition-transform", collapsed && "-rotate-90")}
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      )}
    </>
  );
  return (
    <div className={cx("flex items-center gap-2 px-1", collapsed ? "mb-0" : "mb-2")}>
      {onToggle ? (
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={onToggle}
          className="-my-1.5 -ml-1 flex items-center gap-2 rounded-lg py-1.5 pr-1.5 pl-1"
        >
          {label}
        </button>
      ) : (
        label
      )}
      <div className="ml-auto">{right}</div>
    </div>
  );
}

export function ProgressBar({ value, color = "var(--accent)", mark }: { value: number; color?: string; mark?: number | null }) {
  const clamp = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100);
  return (
    <div className="relative h-1.5 w-full rounded-full bg-surface-2">
      <div
        className="h-full rounded-full transition-all duration-500"
        style={{ width: `${clamp(value)}%`, background: color }}
      />
      {mark != null && (
        <span
          aria-hidden
          className="absolute -top-[3px] -bottom-[3px] w-0.5 -translate-x-1/2 rounded-full bg-fg/60"
          style={{ left: `${clamp(mark)}%` }}
        />
      )}
    </div>
  );
}

/**
 * Progress in colored pieces (e.g. one per 세부 목표) on the grey track; `mark` is a 1px line
 * where it should be by now.
 */
export function StackedBar({ segments, mark }: { segments: { value: number; color: string }[]; mark?: number | null }) {
  const pctOf = (v: number) => Math.max(0, Math.min(100, v * 100));
  return (
    <div className="relative h-1.5 w-full rounded-full bg-surface-2">
      <div className="flex h-full overflow-hidden rounded-full">
        {segments.map((s, i) =>
          s.value > 0 ? (
            <div
              key={i}
              className="h-full transition-all duration-500"
              style={{
                width: `${pctOf(s.value)}%`,
                background: s.color,
                // A hairline between pieces.
                boxShadow: i < segments.length - 1 ? "inset -1px 0 0 var(--surface)" : undefined,
              }}
            />
          ) : null,
        )}
      </div>
      {mark != null && (
        <span
          aria-hidden
          className="absolute -top-[3px] -bottom-[3px] w-px -translate-x-1/2 bg-fg/70"
          style={{ left: `${pctOf(mark)}%` }}
        />
      )}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        {subtitle && <div className="text-xs font-medium text-muted">{subtitle}</div>}
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      </div>
      <div className="flex items-center gap-1">
        {right}
        <SettingsGear />
      </div>
    </div>
  );
}
