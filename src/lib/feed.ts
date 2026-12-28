import { normalizeOverride, toTimeHistory, withGoals, withReminders } from "@/lib/repo";
import { normTime } from "@/lib/date";
import type { AppData, Item } from "@/lib/types";

/** What the calendar_feed() database function returns for a feed token. */
export interface FeedRow {
  timezone: string;
  goals: { id: string; title: string; color: string }[];
  items: Item[];
  completions: AppData["completions"];
  overrides: AppData["overrides"];
}

/** The feed's rows as the app's data (goals left out; their titles and colors come with the feed). */
export function feedToAppData(feed: FeedRow): AppData {
  return {
    goals: [],
    items: feed.items.map((i) => ({
      ...i,
      recur_days: (i.recur_days ?? []).map(Number),
      recur_interval: i.recur_interval == null ? null : Number(i.recur_interval),
      target_count: i.target_count == null ? null : Number(i.target_count),
      target_period: i.target_period && i.target_period !== "day" ? i.target_period : null,
      target_unit: i.target_unit === "hour" || i.target_unit === "minute" ? i.target_unit : null,
      no_date: Boolean(i.no_date),
      parent_id: (i.parent_id as string | null) ?? null,
      time_history: toTimeHistory(i.time_history),
      priority: null,
      recur_month_mode: i.recur_month_mode ?? null,
      start_time: normTime(i.start_time),
      end_time: normTime(i.end_time),
      ...withReminders(i.reminder_times, i.reminder_time),
      ...withGoals(i.goal_ids, i.goal_id),
    })),
    completions: feed.completions,
    overrides: feed.overrides.map(normalizeOverride),
  };
}
