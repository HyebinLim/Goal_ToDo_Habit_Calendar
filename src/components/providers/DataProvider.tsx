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
import type { AppData, CompletionStatus, Goal, Item, Occurrence, Review } from "@/lib/types";
import { LocalRepo, SupabaseRepo, withGoals, type Repo } from "@/lib/repo";
import { todayKey } from "@/lib/date";
import { getSupabase } from "@/lib/supabase/client";
import { buildIndex, dayCap, dayCountOf, defaultStep, occurrencesOn, subtaskDone, targetOf, type DataIndex } from "@/lib/recurrence";
import { useToast } from "./ToastProvider";
import { useSettings } from "./SettingsProvider";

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
  /** Mark an occurrence done, failed, or clear it (null). */
  setStatus: (itemId: string, date: string, status: CompletionStatus | null) => Promise<void>;
  /** Move one occurrence (or a one-off item) to another date. */
  postpone: (occ: Pick<Occurrence, "item" | "date" | "origin">, toDate: string) => Promise<void>;
  /** Tick / untick one checklist step; ticking the last one completes the todo, unticking reopens it. */
  toggleSubtask: (itemId: string, subId: string, date: string) => Promise<void>;
  /** Save a weekly / monthly / yearly review (both texts empty removes it). */
  saveReview: (r: Review) => Promise<void>;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
}

const EMPTY: AppData = { goals: [], items: [], completions: [], overrides: [], reviews: [] };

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
  const [data, setData] = useState<AppData>(EMPTY);
  const repoRef = useRef<Repo | null>(null);
  const pending = useRef(0);
  const staleWhilePending = useRef(false);

  const reload = useCallback(async () => {
    const repo = repoRef.current;
    if (!repo) return;
    try {
      const fresh = await repo.load();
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
    (item: Item) =>
      run(
        (d) => ({
          ...d,
          items: d.items.some((i) => i.id === item.id)
            ? d.items.map((i) => (i.id === item.id ? item : i))
            : [...d.items, item],
        }),
        (r) => r.upsertItem(item),
      ),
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
    (id: string) =>
      run(
        (d) => ({
          ...d,
          items: d.items.filter((i) => i.id !== id),
          completions: d.completions.filter((c) => c.item_id !== id),
          overrides: d.overrides.filter((o) => o.item_id !== id),
        }),
        (r) => r.deleteItem(id),
      ),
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

  const setStatus = useCallback(
    async (itemId: string, at: string, status: CompletionStatus | null) => {
      const date = await undatedDay(itemId, at, status);
      return run(
        (d) => {
          const rest = d.completions.filter((c) => !(c.item_id === itemId && c.date === date));
          return { ...d, completions: status ? [...rest, { item_id: itemId, date, status }] : rest };
        },
        (r) => r.setCompletion(itemId, date, status),
      );
    },
    [run, undatedDay],
  );

  const writeCompletion = useCallback(
    async (itemId: string, at: string, status: CompletionStatus | null, count: number | null) => {
      const date = await undatedDay(itemId, at, status);
      return run(
        (d) => {
          const rest = d.completions.filter((c) => !(c.item_id === itemId && c.date === date));
          return { ...d, completions: status ? [...rest, { item_id: itemId, date, status, count }] : rest };
        },
        (r) => r.setCompletion(itemId, date, status, count),
      );
    },
    [run, undatedDay],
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

  const toggleSubtask = useCallback(
    async (itemId: string, subId: string, date: string) => {
      const item = dataRef.current.items.find((i) => i.id === itemId);
      if (!item) return;
      const subtasks = item.subtasks.map((s) =>
        s.id === subId ? { ...s, done: subtaskDone(item, s, date) ? null : date } : s,
      );
      await saveItem({ ...item, subtasks });
      const allDone = subtasks.every((s) => subtaskDone(item, s, date));
      const doneNow = buildIndex(dataRef.current, weekStartRef.current).done.has(`${itemId}|${date}`);
      if (allDone && !doneNow) await setStatus(itemId, date, "done");
      else if (!allDone && doneNow) await setStatus(itemId, date, null);
    },
    [saveItem, setStatus],
  );

  const saveReview = useCallback(
    (r: Review) =>
      run(
        (d) => ({
          ...d,
          reviews: [
            ...(d.reviews ?? []).filter((x) => !(x.period === r.period && x.start === r.start)),
            ...(r.good?.trim() || r.improve?.trim() ? [r] : []),
          ],
        }),
        (repo) => repo.saveReview(r),
      ),
    [run],
  );

  const setDone = useCallback(
    (itemId: string, date: string, done: boolean) => setStatus(itemId, date, done ? "done" : null),
    [setStatus],
  );

  const postpone = useCallback(
    async (occ: Pick<Occurrence, "item" | "date" | "origin">, toDate: string) => {
      const { item, origin } = occ;
      if (item.recurrence === "none") {
        // Picking a date for an undated todo gives it one.
        await saveItem({ ...item, date: toDate, no_date: false });
        return;
      }
      if (toDate === origin) {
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
      const o = { item_id: item.id, from_date: origin, to_date: toDate };
      await run(
        (d) => ({
          ...d,
          overrides: [
            ...d.overrides.filter((x) => !(x.item_id === item.id && x.from_date === origin)),
            o,
          ],
        }),
        (r) => r.upsertOverride(o),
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
      saveItem,
      removeItem,
      saveItems,
      setGoalItems,
      setDone,
      setStatus,
      setCount,
      checkIn,
      postpone,
      toggleSubtask,
      saveReview,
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
      saveItem,
      removeItem,
      saveItems,
      setGoalItems,
      setDone,
      setStatus,
      setCount,
      checkIn,
      postpone,
      toggleSubtask,
      saveReview,
      reload,
      signOut,
    ],
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}
