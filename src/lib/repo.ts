import type { SupabaseClient } from "@supabase/supabase-js";
import { toPriority } from "./priority";
import type { AppData, Completion, CompletionStatus, Goal, Item, Override, TimeSpan } from "./types";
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
  /** Calls `onChange` whenever data changes elsewhere (other devices/tabs). */
  subscribe(onChange: () => void): () => void;
}

const EMPTY: AppData = { goals: [], items: [], completions: [], overrides: [] };

/** Goals as stored: the `metric` column holds the metrics list (an older single metric is wrapped). */
export function normalizeGoal(row: Record<string, unknown>): Goal {
  const raw = row.metrics ?? row.metric;
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : [];
  const metrics = list.map((m: Record<string, unknown>, n: number) => ({
    id: typeof m.id === "string" ? m.id : `m${n}`,
    label: String(m.label ?? ""),
    unit: String(m.unit ?? ""),
    kind: m.kind === "count" || m.kind === "weeks" ? m.kind : "manual",
    start: Number(m.start ?? 0),
    target: Number(m.target ?? 0),
    current: m.current == null ? null : Number(m.current),
    updated: (m.updated as string | null) ?? null,
    item_ids: Array.isArray(m.item_ids) ? (m.item_ids as string[]) : [],
    since: (m.since as string | null) ?? null,
    min_per_week: m.min_per_week == null ? null : Number(m.min_per_week),
    weight: m.weight == null ? 1 : Number(m.weight),
  })) as Goal["metrics"];
  const { metric: _drop, ...rest } = row;
  void _drop;
  return { ...(rest as unknown as Goal), metrics, milestones: (row.milestones as Goal["milestones"]) ?? [] };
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
    skip_holidays: Boolean(r.skip_holidays),
    item_position: (r as { position?: unknown }).position == null ? null : Number((r as { position?: unknown }).position),
    parent_id: r.parent_id ?? null,
    time_history: toTimeHistory(r.time_history),
    priority: toPriority(r.priority),
    recur_month_mode: r.recur_month_mode ?? null,
    start_time: normTime(r.start_time),
    end_time: normTime(r.end_time),
    ...withReminders(r.reminder_times, r.reminder_time),
  };
}

/** Keeps well-formed entries, sorted by date. */
export function toTimeHistory(v: unknown): TimeSpan[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x) => x && typeof x.until === "string")
    .map((x) => ({ until: x.until, start_time: normTime(x.start_time ?? null), end_time: normTime(x.end_time ?? null) }))
    .sort((a, b) => a.until.localeCompare(b.until));
}

export function normalizeOverride(r: Override): Override {
  return {
    item_id: r.item_id,
    from_date: r.from_date,
    to_date: r.to_date,
    start_time: normTime(r.start_time ?? null),
    end_time: normTime(r.end_time ?? null),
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
    parent_id: item.parent_id,
    time_history: item.time_history,
    priority: item.priority,
    recur_month_mode: item.recur_month_mode,
    end_date: item.end_date,
    start_time: item.start_time,
    end_time: item.end_time,
    reminder_times: item.reminder_times,
    reminder_time: item.reminder_times[0] ?? null,
    skip_holidays: Boolean(item.skip_holidays),
    position: item.item_position ?? null,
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
    const [goals, items, completions, overrides] = await Promise.all([
      this.fetchAll<Goal>("goals", "*", ["created_at", "id"]),
      this.fetchAll<Record<string, unknown>>("items", "*", ["created_at", "id"]),
      this.fetchAll<Completion>("completions", "item_id,date,status,count", ["item_id", "date"]),
      this.fetchAll<Override>("overrides", "*", ["item_id", "from_date"]),
    ]);
    return {
      goals: goals.map((g) => normalizeGoal(g as unknown as Record<string, unknown>)),
      items: items.map(normalizeItem),
      completions,
      overrides: overrides.map(normalizeOverride),
    };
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
      metric: goal.metrics ?? [],
      milestones: goal.milestones ?? [],
      // Sent only once the goals were reordered, so saving works before the column exists.
      ...(goal.position != null ? { position: goal.position } : {}),
    });
    this.check(error);
  }

  async deleteGoal(id: string) {
    const { error } = await this.sb.from("goals").delete().eq("id", id);
    this.check(error);
  }

  async upsertItem(item: Item) {
    await this.upsertItemRows([itemPayload(item, this.userId)]);
  }

  async upsertItems(items: Item[]) {
    for (let i = 0; i < items.length; i += 500) {
      await this.upsertItemRows(items.slice(i, i + 500).map((it) => itemPayload(it, this.userId)));
    }
  }

  /** Saves item rows; columns the database doesn't have yet (schema not updated) are left out. */
  private async upsertItemRows(rows: Record<string, unknown>[]) {
    let send = rows;
    for (let tries = 0; tries < 3; tries++) {
      const { error } = await this.sb.from("items").upsert(send);
      const missing = error && ["skip_holidays", "position"].find((c) => error.message.includes(`'${c}'`) || error.message.includes(`"${c}"`) || error.message.includes(` ${c} `));
      if (!error || !missing) return this.check(error);
      send = send.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== missing)));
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
    const base = { item_id: o.item_id, from_date: o.from_date, to_date: o.to_date, user_id: this.userId };
    // The time is always written, null included: an upsert leaves out columns it isn't sent, so a
    // move without a time would otherwise keep the time the row had before (and the block would
    // jump back to it on the next load).
    const { error } = await this.sb
      .from("overrides")
      .upsert({ ...base, start_time: o.start_time ?? null, end_time: o.start_time ? (o.end_time ?? null) : null });
    // A database without the time columns still takes plain moves.
    if (error && !o.start_time && /start_time|end_time/.test(error.message)) {
      const retry = await this.sb.from("overrides").upsert(base);
      this.check(retry.error);
      return;
    }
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

  subscribe(onChange: () => void) {
    const channel = this.sb.channel(`sync-${this.userId}`);
    for (const table of ["goals", "items", "completions", "overrides"]) {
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
        goals: d.goals.map((g) => normalizeGoal(g as unknown as Record<string, unknown>)),
        items: d.items.map((i) => ({
          ...i,
          target_count: i.target_count ?? null,
          target_period: i.target_period ?? null,
          target_unit: i.target_unit ?? null,
          no_date: Boolean(i.no_date),
          parent_id: i.parent_id ?? null,
          time_history: toTimeHistory(i.time_history),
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
    this.mutate((d) => {
      // 세부 할 일 go with their parent (the database does this with on delete cascade).
      const gone = new Set([id, ...d.items.filter((i) => i.parent_id === id).map((i) => i.id)]);
      return {
        ...d,
        items: d.items.filter((i) => !gone.has(i.id)),
        completions: d.completions.filter((c) => !gone.has(c.item_id)),
        overrides: d.overrides.filter((o) => !gone.has(o.item_id)),
      };
    });
  }

  async setCompletion(itemId: string, date: string, status: CompletionStatus | null, count: number | null = null) {
    this.mutate((d) => {
      const rest = d.completions.filter((c) => !(c.item_id === itemId && c.date === date));
      return { ...d, completions: status ? [...rest, { item_id: itemId, date, status, count }] : rest };
    });
  }

  async upsertOverride(o: Override) {
    // Like the database's upsert: fields not sent keep what the row had.
    const sent = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Override;
    this.mutate((d) => {
      const had = d.overrides.find((x) => x.item_id === o.item_id && x.from_date === o.from_date);
      return {
        ...d,
        overrides: [
          ...d.overrides.filter((x) => !(x.item_id === o.item_id && x.from_date === o.from_date)),
          { ...had, ...sent },
        ],
      };
    });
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
