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

/**
 * How a goal measures its result:
 *  - manual: a number typed in from time to time (체지방 25 → 23%);
 *  - count: check-ins of the chosen items since `since` (Blog: writing blog + writing book review);
 *  - weeks: weeks in which every chosen item met its plan (No Nail Biting successful weeks).
 */
export type MetricKind = "manual" | "count" | "weeks";

export interface GoalMetric {
  id: string;
  label: string;
  unit: string;
  kind: MetricKind;
  start: number; // manual: the starting value (auto kinds start at 0)
  target: number;
  current: number | null; // manual only
  updated: string | null; // manual: YYYY-MM-DD of the last update
  item_ids: string[]; // count / weeks: the items that feed it
  since: string | null; // count / weeks: counting starts on this day
  /** weeks: a week counts once each item was done this many days (unset: every planned day). */
  min_per_week?: number | null;
  /** count: what one completion is worth (Saturday's teaching = 2 classes). */
  weight?: number;
}

/** A dated checkpoint on the way ("1분기: 지원 15곳"); `value` of `metric_id` reaches it on its own. */
export interface Milestone {
  id: string;
  title: string;
  due: string; // YYYY-MM-DD
  value: number | null;
  metric_id?: string | null;
  done: boolean;
}

export interface Goal {
  id: string;
  user_id?: string;
  title: string;
  description: string | null;
  color: string;
  target_date: string | null; // YYYY-MM-DD
  archived: boolean;
  /** Stored in the `metric` column. */
  metrics?: GoalMetric[];
  milestones?: Milestone[];
  /** Place in the goal list, set by 순서 바꾸기 (null = by creation). */
  position?: number | null;
  created_at?: string;
}

export type TargetUnit = "count" | "hour" | "minute";
export type TargetPeriod = "day" | "week" | "month" | "year";

/** Eisenhower quadrant: 1 important+urgent, 2 important, 3 urgent, 4 neither. */
export type Priority = 1 | 2 | 3;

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
  /** 세부 할 일: the parent todo this one belongs to (goals follow the parent). */
  parent_id: string | null;
  /**
   * Earlier time spans of a repeating item: occurrences before `until` keep the time they had
   * (so changing the time "from this day on" leaves the past alone). Sorted by `until`.
   */
  time_history: TimeSpan[];
  /** One-off todo with no due date ("언젠가"). `date` then holds the day it was completed (or created). */
  no_date: boolean;
  recurrence: Recurrence;
  recur_days: number[]; // 0=Sun..6=Sat, used when recurrence === "custom"
  recur_interval: number | null; // N for "interval" (days), "weeks" and "months"
  /** For "months": same date ("day", default), the start date's nth weekday ("nth"), or last weekday ("last"). */
  recur_month_mode: MonthMode | null;
  end_date: string | null; // last day for recurring items
  /** A repeating item skips Korean public holidays. */
  skip_holidays?: boolean;
  /** 사용자 정의 order (lower first); also breaks ties in other orders. New items go last. */
  item_position?: number | null;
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
export interface TimeSpan {
  until: string; // first date this span no longer applies to
  start_time: string | null;
  end_time: string | null;
}

export interface Override {
  item_id: string;
  from_date: string;
  to_date: string;
  /** This occurrence's own time span (null: the series' time). */
  start_time?: string | null;
  end_time?: string | null;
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
  /** A todo spanning several days: which day of it this is (1-based) and how many there are. */
  span?: { day: number; days: number; start: string; end: string };
}

export interface AppData {
  goals: Goal[];
  items: Item[];
  completions: Completion[];
  overrides: Override[];
}
