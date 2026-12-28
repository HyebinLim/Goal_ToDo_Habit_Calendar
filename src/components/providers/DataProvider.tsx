"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import type { AppData, CompletionStatus, Goal, Item, Occurrence, Override } from "@/lib/types";
import { LocalRepo, SupabaseRepo, withGoals, type Repo } from "@/lib/repo";
import { addDays, diffDays, todayKey } from "@/lib/date";
import { getSupabase } from "@/lib/supabase/client";
import { buildIndex, dayCap, dayCountOf, defaultStep, isPeriodTarget, occurrencesOn, periodRange, spanEnd, targetOf, timesOn, type DataIndex } from "@/lib/recurrence";
import { useToast } from "./ToastProvider";
import { useSettings } from "./SettingsProvider";
import { goalOverall } from "@/lib/goalStats";
import { closeItemNotifications } from "@/lib/pwa";

export interface AppUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  demo: boolean;
}

interface DataCtx {
  user: AppUser | null;
  ready: boolean;
  data: AppData;
  index: DataIndex;
  goalsById: Map<string, Goal>;
  occurrencesOn: (date: string) => Occurrence[];
  isDone: (itemId: string, date: string) => boolean;
  saveGoal: (goal: Goal) => Promise<void>;
  removeGoal: (id: string) => Promise<void>;
  /** Saves the goals' order: ids first to last. */
  reorderGoals: (ids: string[]) => Promise<void>;
  reorderItems: (ids: string[], move?: { id: string; parent: string | null }) => Promise<void>;
  saveItem: (item: Item) => Promise<void>;
  removeItem: (id: string) => Promise<void>;
  /** Insert or replace many items at once. */
  saveItems: (items: Item[]) => Promise<void>;
  /** Make exactly `itemIds` belong to the goal (other goals of each item are kept). */
  setGoalItems: (goalId: string, itemIds: string[]) => Promise<void>;
  setDone: (itemId: string, date: string, done: boolean) => Promise<void>;
  /** Set the number of check-ins for an item with a target count (0 clears it). */
  setCount: (itemId: string, date: string, count: number) => Promise<void>;
  /** One more check-in: +1 toward the target, or plain "done" for items without one. */
  checkIn: (itemId: string, date: string) => Promise<void>;
  /** Give up the whole day: 실패, keeping the check-ins already made ("1/2 실패"). */
  failDay: (itemId: string, date: string) => Promise<void>;
  /**
   * Take back a check-in on `date`. For "주에 N번" with nothing recorded that day (the period
   * was filled on other days), the latest check-in of that period is taken back instead.
   */
  uncheck: (itemId: string, date: string) => Promise<void>;
  /** Mark an occurrence done, failed, or clear it (null). */
  setStatus: (itemId: string, date: string, status: CompletionStatus | null) => Promise<void>;
  /** Move one occurrence (or a one-off item) to another date. */
  /** Moves one occurrence; `times` gives it its own time span (repeating items only). */
  postpone: (
    occ: Pick<Occurrence, "item" | "date" | "origin">,
    toDate: string,
    times?: { start_time: string | null; end_time: string | null },
  ) => Promise<void>;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
}

const EMPTY: AppData = { goals: [], items: [], completions: [], overrides: [] };

const DataContext = createContext<DataCtx | null>(null);

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used inside DataProvider");
  return ctx;
}

export const DEMO_FLAG = "gthc:demo-user";

export function DataProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const toast = useToast();
  const [user, setUser] = useState<AppUser | null>(null);
  const [ready, setReady] = useState(false);
  const [rawData, setData] = useState<AppData>(EMPTY);
  // Goals in their chosen order (순서 바꾸기), the rest after them as created.
  const data = useMemo<AppData>(() => {
    const order = rawData.goals.map((g, n) => ({ g, n }));
    order.sort((a, b) => (a.g.position ?? 1e9) - (b.g.position ?? 1e9) || a.n - b.n);
    return { ...rawData, goals: order.map((x) => x.g) };
  }, [rawData]);
  const repoRef = useRef<Repo | null>(null);
  const pending = useRef(0);
  const staleWhilePending = useRef(false);
  /** Bumped by every write, so a load that started before a write can tell it is out of date. */
  const writes = useRef(0);

  const reload = useCallback(async () => {
    const repo = repoRef.current;
    if (!repo) return;
    try {
      let fresh: AppData;
      // A write that started and finished while a snapshot was loading may be missing from it: load again.
      for (let tries = 0; ; tries++) {
        const seen = writes.current;
        fresh = await repo.load();
        if (writes.current === seen || pending.current > 0 || tries >= 2) break;
      }
      // Don't clobber optimistic updates with a snapshot taken mid-write.
      if (pending.current > 0) {
        staleWhilePending.current = true;
        return;
      }
      setData(fresh);
    } catch (e) {
      toast({ kind: "error", title: "데이터를 불러오지 못했어요", body: String(e) });
    }
  }, [toast]);

  // Resolve the signed-in user and choose a backend.
  useEffect(() => {
    let cancelled = false;
    const sb = getSupabase();
    if (!sb) {
      if (localStorage.getItem(DEMO_FLAG) !== "1") {
        router.replace("/login");
        return;
      }
      repoRef.current = new LocalRepo();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time session bootstrap
      setUser({
        id: "demo",
        email: "로컬 체험 모드",
        name: "체험 사용자",
        avatarUrl: null,
        demo: true,
      });
      return;
    }
    sb.auth.getUser().then(({ data: { user: u } }) => {
      if (cancelled) return;
      if (!u) {
        router.replace("/login");
        return;
      }
      repoRef.current = new SupabaseRepo(sb, u.id);
      const meta = u.user_metadata ?? {};
      setUser({
        id: u.id,
        email: u.email ?? "",
        name: meta.full_name ?? meta.name ?? u.email ?? "",
        avatarUrl: meta.avatar_url ?? meta.picture ?? null,
        demo: false,
      });
    });
    const { data: sub } = sb.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") router.replace("/login");
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [router]);

  // Initial load + realtime + refresh when the app comes back to the foreground.
  useEffect(() => {
    if (!user || !repoRef.current) return;
    const repo = repoRef.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void reload(), 250);
    };
    reload().then(() => setReady(true));
    const unsubscribe = repo.subscribe(schedule);
    const onVisible = () => {
      if (document.visibilityState === "visible") schedule();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", schedule);
    return () => {
      clearTimeout(timer);
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", schedule);
    };
  }, [user, reload]);

  // Latest data for actions that read current state (counts, goal links).
  const dataRef = useRef(data);
  const { settings } = useSettings();
  const weekStart = settings.weekStart;
  const weekStartRef = useRef(weekStart);
  useEffect(() => {
    dataRef.current = data;
    weekStartRef.current = weekStart;
  });

  /** Apply an optimistic local change, then persist it. */
  const run = useCallback(
    async (optimistic: (d: AppData) => AppData, op: (repo: Repo) => Promise<void>) => {
      const repo = repoRef.current;
      if (!repo) return;
      // Keep the ref current right away so chained writes read what was just written.
      dataRef.current = optimistic(dataRef.current);
      setData(optimistic);
      writes.current++;
      pending.current++;
      try {
        await op(repo);
      } catch (e) {
        toast({ kind: "error", title: "저장하지 못했어요", body: String(e) });
        staleWhilePending.current = true;
      } finally {
        pending.current--;
        if (pending.current === 0 && staleWhilePending.current) {
          staleWhilePending.current = false;
          void reload();
        }
      }
    },
    [reload, toast],
  );

  const saveGoal = useCallback(
    (goal: Goal) =>
      run(
        (d) => ({
          ...d,
          goals: d.goals.some((g) => g.id === goal.id)
            ? d.goals.map((g) => (g.id === goal.id ? goal : g))
            : [...d.goals, goal],
        }),
        (r) => r.upsertGoal(goal),
      ),
    [run],
  );

  /**
   * 사용자 정의: these items get positions in this order (above any items placed later). With
   * `move`, that item also changes its todo: a 세부 할 일 of `parent` (taking its goals), or its own.
   */
  const reorderItems = useCallback(
    (ids: string[], move?: { id: string; parent: string | null }) => {
      const pos = new Map(ids.map((id, n) => [id, n + 1]));
      const items = dataRef.current.items;
      const parent = move?.parent ? items.find((i) => i.id === move.parent) : undefined;
      const changed = items
        .filter((i) => (pos.has(i.id) && i.item_position !== pos.get(i.id)) || (move && i.id === move.id && (i.parent_id ?? null) !== move.parent))
        .map((i) => ({
          ...i,
          item_position: pos.get(i.id) ?? i.item_position,
          ...(move && i.id === move.id ? { parent_id: move.parent, ...(parent ? withGoals(parent.goal_ids) : {}) } : {}),
        }));
      if (!changed.length) return Promise.resolve();
      const byId = new Map(changed.map((i) => [i.id, i]));
      return run(
        (d) => ({ ...d, items: d.items.map((i) => byId.get(i.id) ?? i) }),
        (r) => r.upsertItems(changed),
      );
    },
    [run],
  );

  const reorderGoals = useCallback(
    (ids: string[]) => {
      const pos = new Map(ids.map((id, n) => [id, n]));
      const changed = dataRef.current.goals.filter((g) => pos.has(g.id) && g.position !== pos.get(g.id));
      const next = changed.map((g) => ({ ...g, position: pos.get(g.id)! }));
      const byId = new Map(next.map((g) => [g.id, g]));
      return run(
        (d) => ({ ...d, goals: d.goals.map((g) => byId.get(g.id) ?? g) }),
        async (r) => {
          for (const g of next) await r.upsertGoal(g);
        },
      );
    },
    [run],
  );

  const removeGoal = useCallback(
    (id: string) =>
      run(
        (d) => ({
          ...d,
          goals: d.goals.filter((g) => g.id !== id),
          items: d.items.map((i) => (i.goal_ids.includes(id) ? { ...i, ...withGoals(i.goal_ids.filter((g) => g !== id)) } : i)),
        }),
        (r) => r.deleteGoal(id),
      ),
    [run],
  );

  const saveItem = useCallback(
    (input: Item) => {
      const items = dataRef.current.items;
      // 세부 할 일 take their goals from the parent todo; a parent's goals flow down to them.
      const parent = input.parent_id ? items.find((i) => i.id === input.parent_id) : undefined;
      const item: Item = parent ? { ...input, ...withGoals(parent.goal_ids) } : { ...input };
      const same = (a: string[], b: string[]) => a.length === b.length && a.every((g, k) => g === b[k]);
      const kids = items
        .filter((i) => i.parent_id === item.id && !same(i.goal_ids, item.goal_ids))
        .map((i) => ({ ...i, ...withGoals(item.goal_ids) }));
      // A new item goes last: below everything else in its list, whatever the order.
      if (!items.some((i) => i.id === item.id) && item.item_position == null) {
        item.item_position = items.reduce((m, i) => Math.max(m, i.item_position ?? 0), 0) + 1;
      }
      const all = [item, ...kids];
      const ids = new Set(all.map((i) => i.id));
      // A todo that no longer repeats drops the moved-occurrence rows it had while it did.
      const stale =
        item.recurrence === "none" ? dataRef.current.overrides.filter((o) => o.item_id === item.id) : [];
      return run(
        (d) => ({
          ...d,
          items: [...d.items.filter((i) => !ids.has(i.id)), ...all],
          overrides: stale.length ? d.overrides.filter((o) => o.item_id !== item.id) : d.overrides,
        }),
        async (r) => {
          await (kids.length ? r.upsertItems(all) : r.upsertItem(item));
          for (const o of stale) await r.deleteOverride(item.id, o.from_date);
        },
      );
    },
    [run],
  );

  const saveItems = useCallback(
    (items: Item[]) =>
      run(
        (d) => {
          const ids = new Set(items.map((i) => i.id));
          return { ...d, items: [...d.items.filter((i) => !ids.has(i.id)), ...items] };
        },
        (r) => r.upsertItems(items),
      ),
    [run],
  );

  const setGoalItems = useCallback(
    (goalId: string, itemIds: string[]) => {
      const want = new Set(itemIds);
      const changed: Item[] = [];
      for (const i of dataRef.current.items) {
        const has = i.goal_ids.includes(goalId);
        if (has === want.has(i.id)) continue;
        const ids = has ? i.goal_ids.filter((g) => g !== goalId) : [...i.goal_ids, goalId];
        changed.push({ ...i, ...withGoals(ids) });
      }
      return changed.length ? saveItems(changed) : Promise.resolve();
    },
    [saveItems],
  );

  const removeItem = useCallback(
    (id: string) => {
      for (const i of dataRef.current.items) if (i.id === id || i.parent_id === id) void closeItemNotifications(i.id);
      return run(
        (d) => {
          const gone = new Set([id, ...d.items.filter((i) => i.parent_id === id).map((i) => i.id)]);
          return {
            ...d,
            items: d.items.filter((i) => !gone.has(i.id)),
            completions: d.completions.filter((c) => !gone.has(c.item_id)),
            overrides: d.overrides.filter((o) => !gone.has(o.item_id)),
          };
        },
        (r) => r.deleteItem(id),
      );
    },
    [run],
  );

  /** An undated todo is recorded on the day it gets done (or failed): its date moves to today. */
  const undatedDay = useCallback(
    async (itemId: string, date: string, status: CompletionStatus | null) => {
      const item = dataRef.current.items.find((i) => i.id === itemId);
      const today = todayKey();
      if (!item?.no_date || !status || item.date === today) return date;
      await saveItem({ ...item, date: today });
      return today;
    },
    [saveItem],
  );

  /** Raw completion write for one item (no parent bookkeeping). */
  const putStatus = useCallback(
    async (itemId: string, at: string, status: CompletionStatus | null, count?: number | null) => {
      void closeItemNotifications(itemId, dataRef.current.items.find((i) => i.id === itemId)?.kind, at);
      const date = await undatedDay(itemId, at, status);
      await run(
        (d) => {
          const rest = d.completions.filter((c) => !(c.item_id === itemId && c.date === date));
          const row = count === undefined ? { item_id: itemId, date, status: status! } : { item_id: itemId, date, status: status!, count };
          return { ...d, completions: status ? [...rest, row] : rest };
        },
        (r) => (count === undefined ? r.setCompletion(itemId, date, status) : r.setCompletion(itemId, date, status, count)),
      );
      // Recording a day whose occurrence had been moved elsewhere brings it back to that day
      // (e.g. postponed to tomorrow, then marked 실패 on the original day after all).
      if (status && dataRef.current.overrides.some((o) => o.item_id === itemId && o.from_date === date && o.to_date !== date)) {
        await run(
          (d) => ({ ...d, overrides: d.overrides.filter((o) => !(o.item_id === itemId && o.from_date === date)) }),
          (r) => r.deleteOverride(itemId, date),
        );
      }
    },
    [run, undatedDay],
  );

  /**
   * Finishing the last one-off 세부 할 일 completes its (one-off) parent; reopening one reopens it.
   */
  const syncParent = useCallback(
    async (childId: string) => {
      const d = dataRef.current;
      const child = d.items.find((i) => i.id === childId);
      const parent = child?.parent_id ? d.items.find((i) => i.id === child.parent_id) : undefined;
      if (!child || !parent || parent.recurrence !== "none" || child.recurrence !== "none") return;
      const idx = buildIndex(d, weekStartRef.current);
      const kids = d.items.filter((i) => i.parent_id === parent.id && i.recurrence === "none");
      const allDone = kids.every((k) => idx.done.has(`${k.id}|${k.date}`));
      const parentDone = idx.done.has(`${parent.id}|${parent.date}`);
      const childDone = idx.done.has(`${child.id}|${child.date}`);
      if (allDone && !parentDone) await putStatus(parent.id, parent.date, "done");
      else if (!childDone && parentDone) await putStatus(parent.id, parent.date, null);
    },
    [putStatus],
  );

  /**
   * After a check (done, or one more check-in): how the item's first goal moved, for the
   * goal toast. Same calculation as the 목표 tab. Unchecking shows nothing.
   */
  const announceGoal = useCallback((itemId: string, at: string, before: AppData, status: CompletionStatus | null, count: number | null | undefined) => {
    if (status !== "done") return;
    const prev = before.completions.find((c) => c.item_id === itemId && c.date === at);
    const wasDone = prev && (prev.status ?? "done") === "done";
    if (wasDone && (count == null || (prev.count ?? Infinity) >= count)) return;
    const after = dataRef.current;
    const item = after.items.find((i) => i.id === itemId);
    const goals = (item?.goal_ids ?? []).map((g) => after.goals.find((x) => x.id === g)).filter((g): g is Goal => Boolean(g && !g.archived));
    if (!goals.length) return;
    const goal = goals[0];
    const today = todayKey();
    const from = goalOverall(goal, before, buildIndex(before, weekStartRef.current), today).progress;
    const to = goalOverall(goal, after, buildIndex(after, weekStartRef.current), today).progress;
    if (to == null) return;
    window.dispatchEvent(
      new CustomEvent("gthc:goal-progress", { detail: { goalId: goal.id, title: goal.title, from: from ?? 0, to, more: goals.length - 1 } }),
    );
  }, []);

  const setStatus = useCallback(
    async (itemId: string, at: string, status: CompletionStatus | null) => {
      const before = dataRef.current;
      await putStatus(itemId, at, status);
      await syncParent(itemId);
      announceGoal(itemId, at, before, status, undefined);
    },
    [putStatus, syncParent, announceGoal],
  );

  const writeCompletion = useCallback(
    async (itemId: string, at: string, status: CompletionStatus | null, count: number | null) => {
      const before = dataRef.current;
      await putStatus(itemId, at, status, count);
      await syncParent(itemId);
      announceGoal(itemId, at, before, status, count);
    },
    [putStatus, syncParent, announceGoal],
  );

  const setCount = useCallback(
    (itemId: string, date: string, count: number) => {
      const item = dataRef.current.items.find((i) => i.id === itemId);
      const n = Math.max(0, Math.min(dayCap(item), Math.round(count)));
      return writeCompletion(itemId, date, n === 0 ? null : "done", n === 0 ? null : n);
    },
    [writeCompletion],
  );

  const checkIn = useCallback(
    (itemId: string, date: string) => {
      const d = dataRef.current;
      const item = d.items.find((i) => i.id === itemId);
      if (!item || targetOf(item) <= 1) return writeCompletion(itemId, date, "done", null);
      return setCount(itemId, date, dayCountOf(buildIndex(d, weekStartRef.current), item, date) + defaultStep(item));
    },
    [writeCompletion, setCount],
  );

  const uncheck = useCallback(
    async (itemId: string, date: string) => {
      const d = dataRef.current;
      const item = d.items.find((i) => i.id === itemId);
      if (!item || !isPeriodTarget(item)) return setStatus(itemId, date, null);
      const idx = buildIndex(d, weekStartRef.current);
      let at = date;
      if (dayCountOf(idx, item, date) === 0) {
        const [s, e] = periodRange(item.target_period!, date, weekStartRef.current);
        const days = d.completions
          .filter((c) => c.item_id === itemId && c.date >= s && c.date <= e && dayCountOf(idx, item, c.date) > 0)
          .map((c) => c.date)
          .sort();
        if (!days.length) return setStatus(itemId, date, null);
        at = days[days.length - 1];
      }
      const left = dayCountOf(idx, item, at) - 1;
      return left > 0 ? setCount(itemId, at, left) : setStatus(itemId, at, null);
    },
    [setStatus, setCount],
  );

  const failDay = useCallback(
    (itemId: string, date: string) => {
      const d = dataRef.current;
      const item = d.items.find((i) => i.id === itemId);
      const n = item ? dayCountOf(buildIndex(d, weekStartRef.current), item, date) : 0;
      return writeCompletion(itemId, date, "failed", n > 0 ? n : null);
    },
    [writeCompletion],
  );

  const setDone = useCallback(
    (itemId: string, date: string, done: boolean) => setStatus(itemId, date, done ? "done" : null),
    [setStatus],
  );

  const postpone = useCallback(
    async (
      occ: Pick<Occurrence, "item" | "date" | "origin">,
      toDate: string,
      times?: { start_time: string | null; end_time: string | null },
    ) => {
      const { origin } = occ;
      void closeItemNotifications(occ.item.id, occ.item.kind, occ.date);
      const item = dataRef.current.items.find((i) => i.id === occ.item.id) ?? occ.item;
      if (item.recurrence === "none") {
        // Picking a date for an undated todo gives it one.
        // A multi-day todo moves as a whole, keeping its length.
        const last = spanEnd(item);
        await saveItem({
          ...item,
          date: toDate,
          no_date: false,
          end_date: last ? addDays(toDate, diffDays(last, item.date)) : item.end_date,
          ...(times ?? {}),
        });
        return;
      }
      // Bringing occurrences that were moved onto this day back to where one of them came from
      // (e.g. 다음 일정, then 오늘로): they all go back, and this day's own occurrence stays put.
      const visitors = dataRef.current.overrides.filter(
        (x) => x.item_id === item.id && x.to_date === occ.date && x.from_date !== occ.date,
      );
      if (toDate !== occ.date && visitors.some((v) => v.from_date === toDate)) {
        const back = visitors.flatMap((v) => {
          if (v.from_date !== toDate) return [{ ...v, to_date: toDate }];
          // Back home: no override left, unless it keeps a time of its own.
          const own = times ?? (v.start_time ? { start_time: v.start_time, end_time: v.end_time ?? null } : null);
          const usual = timesOn(item, toDate);
          return own && !(own.start_time === usual.start_time && (own.end_time ?? null) === (usual.end_time ?? null))
            ? [{ item_id: item.id, from_date: toDate, to_date: toDate, ...own }]
            : [];
        });
        await run(
          (d) => ({
            ...d,
            overrides: [
              ...d.overrides.filter((x) => !(x.item_id === item.id && visitors.some((v) => v.from_date === x.from_date))),
              ...back,
            ],
          }),
          async (r) => {
            for (const v of visitors) if (!back.some((b) => b.from_date === v.from_date)) await r.deleteOverride(item.id, v.from_date);
            for (const b of back) await r.upsertOverride(b);
          },
        );
        return;
      }
      // Keep this occurrence's own time when only its date changes; drop it when it matches the series.
      const had = dataRef.current.overrides.find((o) => o.item_id === item.id && o.from_date === origin);
      let own = times ?? (had?.start_time ? { start_time: had.start_time, end_time: had.end_time ?? null } : null);
      const usual = timesOn(item, origin);
      if (own && own.start_time === usual.start_time && (own.end_time ?? null) === (usual.end_time ?? null)) own = null;
      if (toDate === origin && !own) {
        await run(
          (d) => ({
            ...d,
            overrides: d.overrides.filter(
              (o) => !(o.item_id === item.id && o.from_date === origin),
            ),
          }),
          (r) => r.deleteOverride(item.id, origin),
        );
        return;
      }
      // The time is always written (null: the series' time), so an old one can't linger.
      const o: Override = {
        item_id: item.id,
        from_date: origin,
        to_date: toDate,
        start_time: own?.start_time ?? null,
        end_time: own?.start_time ? (own.end_time ?? null) : null,
      };
      // Occurrences moved earlier onto this day merged with it (e.g. 다음 일정 twice in a row):
      // they go along, or they would stay behind here once this one leaves.
      const merged =
        toDate === occ.date
          ? []
          : dataRef.current.overrides
              .filter((x) => x.item_id === item.id && x.to_date === occ.date && x.from_date !== origin)
              .map((x) => ({ ...x, to_date: toDate }));
      const moved = [o, ...merged];
      await run(
        (d) => ({
          ...d,
          overrides: [
            ...d.overrides.filter((x) => !(x.item_id === item.id && moved.some((m) => m.from_date === x.from_date))),
            ...moved,
          ],
        }),
        async (r) => {
          for (const m of moved) await r.upsertOverride(m);
        },
      );
    },
    [run, saveItem],
  );

  const signOut = useCallback(async () => {
    const sb = getSupabase();
    if (sb) await sb.auth.signOut();
    localStorage.removeItem(DEMO_FLAG);
    setUser(null);
    router.replace("/login");
  }, [router]);

  const index = useMemo(() => buildIndex(data, weekStart), [data, weekStart]);
  const goalsById = useMemo(() => new Map(data.goals.map((g) => [g.id, g])), [data.goals]);

  const value = useMemo<DataCtx>(
    () => ({
      user,
      ready,
      data,
      index,
      goalsById,
      occurrencesOn: (date: string) => occurrencesOn(data, index, date),
      isDone: (itemId: string, date: string) => index.done.has(`${itemId}|${date}`),
      saveGoal,
      removeGoal,
      reorderGoals,
      reorderItems,
      saveItem,
      removeItem,
      saveItems,
      setGoalItems,
      setDone,
      setStatus,
      setCount,
      checkIn,
      uncheck,
      failDay,
      postpone,
      reload,
      signOut,
    }),
    [
      user,
      ready,
      data,
      index,
      goalsById,
      saveGoal,
      removeGoal,
      reorderGoals,
      reorderItems,
      saveItem,
      removeItem,
      saveItems,
      setGoalItems,
      setDone,
      setStatus,
      setCount,
      checkIn,
      uncheck,
      failDay,
      postpone,
      reload,
      signOut,
    ],
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}
