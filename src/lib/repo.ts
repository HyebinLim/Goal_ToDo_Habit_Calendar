import type { SupabaseClient } from "@supabase/supabase-js";
import { toPriority } from "./priority";
import type { AppData, Completion, CompletionStatus, Goal, Item, Override, Review, Subtask } from "./types";
import { normTime, normTimes } from "./date";

export interface Repo {
  load(): Promise<AppData>;
  upsertGoal(goal: Goal): Promise<void>;
  deleteGoal(id: string): Promise<void>;
  upsertItem(item: Item): Promise<void>;
  upsertItems(items: Item[]): Promise<void>;
  deleteItem(id: string): Promise<void>;
  /** status null removes the record (not done, not failed). */
  setCompletion(itemId: string, date: string, status: CompletionStatus | null, count?: number | null): Promise<void>;
  upsertOverride(o: Override): Promise<void>;
  deleteOverride(itemId: string, fromDate: string): Promise<void>;
  /** Save a review; empty good + improve removes it. */
  saveReview(r: Review): Promise<void>;
  /** Calls `onChange` whenever data changes elsewhere (other devices/tabs). */
  subscribe(onChange: () => void): () => void;
}

const EMPTY: AppData = { goals: [], items: [], completions: [], overrides: [], reviews: [] };

const reviewEmpty = (r: Review) => !r.good?.trim() && !r.improve?.trim();

/** Keep only well-formed checklist entries. */
export function toSubtasks(v: unknown): Subtask[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x) => x && typeof x.id === "string" && typeof x.title === "string")
    .map((x) => ({ id: x.id, title: x.title, done: typeof x.done === "string" ? x.done : null }));
}

export function normalizeItem(row: Record<string, unknown>): Item {
  const r = row as unknown as Item;
  return {
    ...r,
    note: r.note ?? null,
    ...withGoals(r.goal_ids, r.goal_id),
    end_date: r.end_date ?? null,
    recur_days: (r.recur_days ?? []).map(Number),
    recur_interval: r.recur_interval == null ? null : Number(r.recur_interval),
    target_count: r.target_count == null ? null : Number(r.target_count),
    target_period: r.target_period && r.target_period !== "day" ? r.target_period : null,
    target_unit: r.target_unit === "hour" || r.target_unit === "minute" ? r.target_unit : null,
    no_date: Boolean(r.no_date),
    subtasks: toSubtasks(r.subtasks),
    priority: toPriority(r.priority),
    recur_month_mode: r.recur_month_mode ?? null,
    start_time: normTime(r.start_time),
    end_time: normTime(r.end_time),
    ...withReminders(r.reminder_times, r.reminder_time),
  };
}

/** Builds goal_ids/goal_id, falling back to the old single column. */
export function withGoals(ids: readonly (string | null)[] | null | undefined, single?: string | null) {
  const list = [...new Set((ids && ids.length ? ids : [single ?? null]).filter((x): x is string => Boolean(x)))];
  return { goal_ids: list, goal_id: list[0] ?? null };
}

/** Builds reminder_times/reminder_time, falling back to the old single column. */
export function withReminders(times: readonly (string | null)[] | null | undefined, single?: string | null) {
  const list = normTimes(times && times.length ? times : [single ?? null]);
  return { reminder_times: list, reminder_time: list[0] ?? null };
}

function itemPayload(item: Item, userId: string) {
  return {
    id: item.id,
    user_id: userId,
    kind: item.kind,
    title: item.title,
    note: item.note,
    goal_ids: item.goal_ids,
    goal_id: item.goal_ids[0] ?? null,
    date: item.date,
    recurrence: item.recurrence,
    recur_days: item.recur_days,
    recur_interval: item.recur_interval,
    target_count: item.target_count,
    target_period: item.target_period,
    target_unit: item.target_unit,
    no_date: item.no_date,
    subtasks: item.subtasks,
    priority: item.priority,
    recur_month_mode: item.recur_month_mode,
    end_date: item.end_date,
    start_time: item.start_time,
    end_time: item.end_time,
    reminder_times: item.reminder_times,
    reminder_time: item.reminder_times[0] ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Supabase (PostgreSQL + Realtime)                                    */
/* ------------------------------------------------------------------ */

export class SupabaseRepo implements Repo {
  constructor(
    private sb: SupabaseClient,
    private userId: string,
  ) {}

  private check(error: { message: string } | null) {
    if (error) throw new Error(error.message);
  }

  /** Supabase returns at most 1000 rows per request, so read every page. */
  private async fetchAll<T>(table: string, columns: string, order: string[]): Promise<T[]> {
    const PAGE = 1000;
    const out: T[] = [];
    for (let from = 0; ; from += PAGE) {
      // A total, stable order (ending in the primary key) keeps pages from overlapping.
      let q = this.sb.from(table).select(columns);
      for (const col of order) q = q.order(col);
      const { data, error } = await q.range(from, from + PAGE - 1);
      this.check(error);
      const rows = (data ?? []) as T[];
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
  }

  async load(): Promise<AppData> {
    const [goals, items, completions, overrides, reviews] = await Promise.all([
      this.fetchAll<Goal>("goals", "*", ["created_at", "id"]),
      this.fetchAll<Record<string, unknown>>("items", "*", ["created_at", "id"]),
      this.fetchAll<Completion>("completions", "item_id,date,status,count", ["item_id", "date"]),
      this.fetchAll<Override>("overrides", "item_id,from_date,to_date", ["item_id", "from_date"]),
      // Reviews are optional: a database without the table still loads everything else.
      this.fetchAll<Review>("reviews", "period,start,good,improve", ["period", "start"]).catch(() => []),
    ]);
    return { goals, items: items.map(normalizeItem), completions, overrides, reviews };
  }

  async upsertGoal(goal: Goal) {
    const { error } = await this.sb.from("goals").upsert({
      id: goal.id,
      user_id: this.userId,
      title: goal.title,
      description: goal.description,
      color: goal.color,
      target_date: goal.target_date,
      archived: goal.archived,
    });
    this.check(error);
  }

  async deleteGoal(id: string) {
    const { error } = await this.sb.from("goals").delete().eq("id", id);
    this.check(error);
  }

  async upsertItem(item: Item) {
    const { error } = await this.sb.from("items").upsert(itemPayload(item, this.userId));
    this.check(error);
  }

  async upsertItems(items: Item[]) {
    for (let i = 0; i < items.length; i += 500) {
      const { error } = await this.sb
        .from("items")
        .upsert(items.slice(i, i + 500).map((it) => itemPayload(it, this.userId)));
      this.check(error);
    }
  }

  async deleteItem(id: string) {
    const { error } = await this.sb.from("items").delete().eq("id", id);
    this.check(error);
  }

  async setCompletion(itemId: string, date: string, status: CompletionStatus | null, count: number | null = null) {
    if (status) {
      const { error } = await this.sb
        .from("completions")
        .upsert({ item_id: itemId, date, user_id: this.userId, status, count });
      this.check(error);
    } else {
      const { error } = await this.sb
        .from("completions")
        .delete()
        .eq("item_id", itemId)
        .eq("date", date);
      this.check(error);
    }
  }

  async upsertOverride(o: Override) {
    const { error } = await this.sb.from("overrides").upsert({ ...o, user_id: this.userId });
    this.check(error);
  }

  async deleteOverride(itemId: string, fromDate: string) {
    const { error } = await this.sb
      .from("overrides")
      .delete()
      .eq("item_id", itemId)
      .eq("from_date", fromDate);
    this.check(error);
  }

  async saveReview(r: Review) {
    if (reviewEmpty(r)) {
      const { error } = await this.sb.from("reviews").delete().eq("period", r.period).eq("start", r.start);
      this.check(error);
      return;
    }
    const { error } = await this.sb
      .from("reviews")
      .upsert({ ...r, user_id: this.userId, updated_at: new Date().toISOString() }, { onConflict: "user_id,period,start" });
    this.check(error);
  }

  subscribe(onChange: () => void) {
    const channel = this.sb.channel(`sync-${this.userId}`);
    for (const table of ["goals", "items", "completions", "overrides", "reviews"]) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: `user_id=eq.${this.userId}` },
        () => onChange(),
      );
    }
    channel.subscribe();
    return () => {
      void this.sb.removeChannel(channel);
    };
  }
}

/* ------------------------------------------------------------------ */
/* Local demo mode (localStorage) – used when Supabase isn't set up     */
/* ------------------------------------------------------------------ */

const LOCAL_KEY = "gthc:demo-data";

export class LocalRepo implements Repo {
  private read(): AppData {
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      const d: AppData = raw ? { ...EMPTY, ...JSON.parse(raw) } : { ...EMPTY };
      // Fill in fields added after the data was saved.
      return {
        ...d,
        items: d.items.map((i) => ({
          ...i,
          target_count: i.target_count ?? null,
          target_period: i.target_period ?? null,
          target_unit: i.target_unit ?? null,
          no_date: Boolean(i.no_date),
          subtasks: toSubtasks(i.subtasks),
          priority: toPriority(i.priority),
          recur_month_mode: i.recur_month_mode ?? null,
          ...withGoals(i.goal_ids, i.goal_id),
          ...withReminders(i.reminder_times, i.reminder_time),
        })),
      };
    } catch {
      return { ...EMPTY };
    }
  }

  private write(data: AppData) {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(data));
  }

  private mutate(fn: (d: AppData) => AppData) {
    this.write(fn(this.read()));
  }

  async load() {
    return this.read();
  }

  async upsertGoal(goal: Goal) {
    this.mutate((d) => ({
      ...d,
      goals: d.goals.some((g) => g.id === goal.id)
        ? d.goals.map((g) => (g.id === goal.id ? goal : g))
        : [...d.goals, goal],
    }));
  }

  async deleteGoal(id: string) {
    this.mutate((d) => ({
      ...d,
      goals: d.goals.filter((g) => g.id !== id),
      items: d.items.map((i) => (i.goal_ids.includes(id) ? { ...i, ...withGoals(i.goal_ids.filter((g) => g !== id)) } : i)),
    }));
  }

  async upsertItem(item: Item) {
    this.mutate((d) => ({
      ...d,
      items: d.items.some((i) => i.id === item.id)
        ? d.items.map((i) => (i.id === item.id ? item : i))
        : [...d.items, item],
    }));
  }

  async upsertItems(items: Item[]) {
    this.mutate((d) => {
      const ids = new Set(items.map((i) => i.id));
      return { ...d, items: [...d.items.filter((i) => !ids.has(i.id)), ...items] };
    });
  }

  async deleteItem(id: string) {
    this.mutate((d) => ({
      ...d,
      items: d.items.filter((i) => i.id !== id),
      completions: d.completions.filter((c) => c.item_id !== id),
      overrides: d.overrides.filter((o) => o.item_id !== id),
    }));
  }

  async setCompletion(itemId: string, date: string, status: CompletionStatus | null, count: number | null = null) {
    this.mutate((d) => {
      const rest = d.completions.filter((c) => !(c.item_id === itemId && c.date === date));
      return { ...d, completions: status ? [...rest, { item_id: itemId, date, status, count }] : rest };
    });
  }

  async upsertOverride(o: Override) {
    this.mutate((d) => ({
      ...d,
      overrides: [
        ...d.overrides.filter((x) => !(x.item_id === o.item_id && x.from_date === o.from_date)),
        o,
      ],
    }));
  }

  async saveReview(r: Review) {
    this.mutate((d) => ({
      ...d,
      reviews: [
        ...(d.reviews ?? []).filter((x) => !(x.period === r.period && x.start === r.start)),
        ...(reviewEmpty(r) ? [] : [r]),
      ],
    }));
  }

  async deleteOverride(itemId: string, fromDate: string) {
    this.mutate((d) => ({
      ...d,
      overrides: d.overrides.filter((x) => !(x.item_id === itemId && x.from_date === fromDate)),
    }));
  }

  subscribe(onChange: () => void) {
    // Sync between tabs of the same browser.
    const handler = (e: StorageEvent) => {
      if (e.key === LOCAL_KEY) onChange();
    };
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
  }
}
