import type { Priority } from "./types";

/** Eisenhower matrix: important × urgent. */
export const PRIORITIES: Record<Priority, { label: string; hint: string; color: string }> = {
  1: { label: "중요·긴급", hint: "바로 하기", color: "#ef4444" },
  2: { label: "중요", hint: "계획해서 하기", color: "#3b82f6" },
  3: { label: "긴급", hint: "빨리 처리하기", color: "#f59e0b" },
  4: { label: "낮음", hint: "줄이거나 미루기", color: "#94a3b8" },
};

/** Calendar shading by priority: the most important-and-urgent is the strongest red. */
export const PRIORITY_SHADES: Record<Priority, string> = {
  1: "hsl(0 84% 57%)",
  2: "hsl(0 55% 58%)",
  3: "hsl(0 32% 60%)",
  4: "hsl(0 12% 62%)",
};
/** Items without a priority (and habits). */
export const NO_PRIORITY_SHADE = "hsl(220 8% 70%)";

export const PRIORITY_ORDER: Priority[] = [1, 2, 3, 4];

export function toPriority(v: unknown): Priority | null {
  const n = Number(v);
  return n === 1 || n === 2 || n === 3 || n === 4 ? n : null;
}
