export type ItemKind = "todo" | "habit";

export type Recurrence =
  | "none"
  | "daily"
  | "weekdays"
  | "custom"
  | "weekly"
  | "monthly"
  | "interval"
  | "weeks"
  | "months";

export type MonthMode = "day" | "nth" | "last";

export interface Goal {
  id: string;
  user_id?: string;
  title: string;
  description: string | null;
  color: string;
  target_date: string | null; // YYYY-MM-DD
  archived: boolean;
  created_at?: string;
}

export type TargetUnit = "count" | "hour" | "minute";
export type TargetPeriod = "day" | "week" | "month" | "year";

/** Eisenhower quadrant: 1 important+urgent, 2 important, 3 urgent, 4 neither. */
export type Priority = 1 | 2 | 3 | 4;

export interface Item {
  id: string;
  user_id?: string;
  kind: ItemKind;
  title: string;
  note: string | null;
  /** Goals this item belongs to (any number). */
  goal_ids: string[];
  /** First of goal_ids; kept for older clients and the database's foreign key. */
  goal_id: string | null;
  date: string; // YYYY-MM-DD (due date, or start date for recurring)
  /** Checklist inside a todo (세부 할 일). */
  subtasks: Subtask[];
  /** One-off todo with no due date ("언젠가"). `date` then holds the day it was completed (or created). */
  no_date: boolean;
  recurrence: Recurrence;
  recur_days: number[]; // 0=Sun..6=Sat, used when recurrence === "custom"
  recur_interval: number | null; // N for "interval" (days), "weeks" and "months"
  /** For "months": same date ("day", default), the start date's nth weekday ("nth"), or last weekday ("last"). */
  recur_month_mode: MonthMode | null;
  end_date: string | null; // last day for recurring items
  start_time: string | null; // HH:MM
  end_time: string | null; // HH:MM
  /** Optional: how many check-ins per target_period count as complete. null = one check a day. */
  target_count: number | null;
  /** Optional Eisenhower quadrant. */
  priority: Priority | null;
  /** Period the target_count is counted over. null / "day" = per day (target 2+). */
  target_period: TargetPeriod | null;
  /** What target_count counts: check-ins (null / "count"), hours or minutes. Time is logged in minutes. */
  target_unit: TargetUnit | null;
  /** All reminder times (HH:MM), sorted. */
  reminder_times: string[];
  /** Earliest reminder (== reminder_times[0]); kept for sorting and older clients. */
  reminder_time: string | null; // HH:MM
  created_at?: string;
}

export type CompletionStatus = "done" | "failed";

export interface Completion {
  item_id: string;
  date: string;
  /** Missing means "done" (rows written before the failed state existed). */
  status?: CompletionStatus;
  /** Check-ins so far (minutes for time targets), for items with a target_count. Missing/null = fully done. */
  count?: number | null;
}

/** Moves a single occurrence of a recurring item to another date. */
export interface Override {
  item_id: string;
  from_date: string;
  to_date: string;
}

/** A concrete instance of an item on a specific date. */
export interface Occurrence {
  item: Item;
  date: string; // the date it is shown on
  origin: string; // the date the recurrence rule produced (== date unless postponed)
  done: boolean;
  failed: boolean;
  /** Check-ins so far (0 … target). */
  count: number;
}

/**
 * One step of a todo. `done` is the date it was ticked for: one-off todos treat any date as
 * ticked, repeating ones only the occurrence on that date (so each occurrence starts fresh).
 */
export interface Subtask {
  id: string;
  title: string;
  done: string | null;
}

export type ReviewPeriod = "week" | "month" | "year";

/** A weekly / monthly / yearly look back: what went well and what to do better next time. */
export interface Review {
  period: ReviewPeriod;
  start: string; // first day of the period
  good: string | null;
  improve: string | null;
}

export interface AppData {
  goals: Goal[];
  items: Item[];
  completions: Completion[];
  overrides: Override[];
  /** Optional so older saved data and server snapshots stay valid. */
  reviews?: Review[];
}
