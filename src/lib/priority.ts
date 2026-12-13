import type { Priority } from "./types";

/** Three levels: 1 높음, 2 보통, 3 낮음. */
export const PRIORITIES: Record<Priority, { label: string; color: string }> = {
  1: { label: "높음", color: "#ef4444" },
  2: { label: "보통", color: "#f59e0b" },
  3: { label: "낮음", color: "#94a3b8" },
};

/** Calendar shading by priority: the highest is the strongest red. */
export const PRIORITY_SHADES: Record<Priority, string> = {
  1: "hsl(0 84% 57%)",
  2: "hsl(0 45% 60%)",
  3: "hsl(0 14% 64%)",
};
/** Items without a priority (and habits). */
export const NO_PRIORITY_SHADE = "hsl(220 8% 72%)";

export const PRIORITY_ORDER: Priority[] = [1, 2, 3];

export function toPriority(v: unknown): Priority | null {
  const n = Number(v);
  return n === 1 || n === 2 || n === 3 ? n : null;
}
