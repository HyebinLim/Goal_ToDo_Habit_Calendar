"use client";

import { useMemo, useState } from "react";
import type { Item } from "@/lib/types";
import { addDays, addMonths, formatKoreanDate, fromKey, todayKey } from "@/lib/date";
import { habitStreak } from "@/lib/recurrence";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { useSettings } from "@/components/providers/SettingsProvider";
import { ItemRow } from "@/components/ItemRow";
import { GoalFilter, matchesGoal } from "@/components/GoalFilter";
import {
  HabitTracker,
  periodBounds,
  periodStats,
  type TrackRange,
} from "@/components/HabitTracker";
import {
  EmptyState,
  KIND_COLOR,
  PageHeader,
  ProgressBar,
  SectionHeader,
  Segmented,
  btn,
  cx,
} from "@/components/ui";
import { IconChevronLeft, IconChevronRight } from "@/components/icons";

function periodLabel(range: TrackRange, start: string, end: string) {
  const s = fromKey(start);
  const e = fromKey(end);
  if (range === "year") return `${s.getFullYear()}년`;
  if (range === "month") return `${s.getFullYear()}년 ${s.getMonth() + 1}월`;
  return s.getMonth() === e.getMonth()
    ? `${s.getMonth() + 1}월 ${s.getDate()}일 – ${e.getDate()}일`
    : `${s.getMonth() + 1}월 ${s.getDate()}일 – ${e.getMonth() + 1}월 ${e.getDate()}일`;
}

export default function HabitsPage() {
  const { data, index, goalsById, occurrencesOn } = useData();
  const { openItem } = useEditor();
  const [group, setGroup] = useState<"all" | "goal">("all");
  const [goalFilter, setGoalFilter] = useState("all");
  const [range, setRange] = useState<TrackRange>("week");
  const { settings } = useSettings();
  const today = todayKey();
  const [anchor, setAnchor] = useState(today);
  const { start, end } = periodBounds(range, anchor, settings.weekStart);
  const isCurrent = start <= today && today <= end;
  const shift = (dir: -1 | 1) =>
    setAnchor((a) =>
      range === "week" ? addDays(a, 7 * dir) : range === "month" ? addMonths(a, dir) : addMonths(a, 12 * dir),
    );

  const todayOcc = useMemo(() => {
    const m = new Map<string, { date: string; origin: string }>();
    for (const o of occurrencesOn(today)) if (o.item.kind === "habit") m.set(o.item.id, { date: o.date, origin: o.origin });
    return m;
  }, [occurrencesOn, today]);

  const habits = data.items.filter((i) => i.kind === "habit" && matchesGoal(i.goal_ids, goalFilter));
  const ended = (h: Item) => Boolean(h.end_date && h.end_date < today);
  const active = habits.filter((h) => !ended(h));
  const finished = habits.filter(ended);

  const sections = (() => {
    const isDoneToday = (h: Item) => {
      const occ = todayOcc.get(h.id);
      return occ ? index.done.has(`${h.id}|${occ.date}`) || index.failed.has(`${h.id}|${occ.date}`) : false;
    };
    const time = (h: Item) => h.start_time ?? h.reminder_time ?? "99";
    // Habits already completed today go to the bottom; everything else stays in time order.
    const sortFn = (a: Item, b: Item) =>
      Number(isDoneToday(a)) - Number(isDoneToday(b)) ||
      Number(todayOcc.has(b.id)) - Number(todayOcc.has(a.id)) ||
      time(a).localeCompare(time(b));
    if (group === "all") {
      return [
        { key: "today", title: "오늘 할 습관", color: undefined as string | undefined, list: active.filter((h) => todayOcc.has(h.id)).sort(sortFn) },
        { key: "rest", title: "오늘은 쉬는 날", color: undefined as string | undefined, list: active.filter((h) => !todayOcc.has(h.id)).sort(sortFn) },
      ].filter((s) => s.list.length);
    }
    const map = new Map<string, Item[]>();
    for (const h of active) {
      const keys = h.goal_ids.filter((g) => goalsById.has(g));
      for (const k of keys.length ? keys : ["none"]) map.set(k, [...(map.get(k) ?? []), h]);
    }
    const out = data.goals
      .filter((g) => map.has(g.id))
      .map((g) => ({ key: g.id, title: g.title, color: g.color as string | undefined, list: map.get(g.id)!.sort(sortFn) }));
    if (map.has("none")) out.push({ key: "none", title: "목표 없음", color: "var(--line)", list: map.get("none")!.sort(sortFn) });
    return out;
  })();

  const doneToday = active.filter((h) => todayOcc.has(h.id) && index.done.has(`${h.id}|${today}`)).length;
  const dueToday = active.filter((h) => todayOcc.has(h.id)).length;

  // Habits can't be scheduled before their start date, so earlier days don't count.
  const firstStart = habits.reduce((m, h) => (h.date < m ? h.date : m), "9999-12-31");
  // Overall rate for the selected period across the habits shown.
  const overall = habits.reduce(
    (acc, h) => {
      const st = periodStats(h, index, start, end, today);
      return { done: acc.done + st.done, scheduled: acc.scheduled + st.scheduled };
    },
    { done: 0, scheduled: 0 },
  );

  const row = (h: Item) => {
    const occ = todayOcc.get(h.id) ?? { date: today, origin: today };
    const color = h.goal_ids.map((g) => goalsById.get(g)?.color).find(Boolean) || KIND_COLOR.habit;
    return (
      <ItemRow
        key={h.id}
        item={h}
        date={occ.date}
        origin={occ.origin}
        done={index.done.has(`${h.id}|${occ.date}`)}
        hideGoal={group === "goal"}
        streak={habitStreak(h, index, today)}
        footer={
          <HabitTracker
            item={h}
            range={range}
            anchor={anchor}
            weekStart={settings.weekStart}
            color={color}
            today={today}
          />
        }
      />
    );
  };

  return (
    <div>
      <PageHeader
        title="습관"
        subtitle={dueToday ? `오늘 ${doneToday}/${dueToday} 달성` : "작은 반복이 큰 변화를 만들어요"}
        right={
          <Segmented
            value={group}
            onChange={setGroup}
            options={[
              { value: "all", label: "전체" },
              { value: "goal", label: "목표별" },
            ]}
          />
        }
      />
      <GoalFilter value={goalFilter} onChange={setGoalFilter} />

      {habits.length > 0 && (
        <div className="mb-6 rounded-2xl bg-surface p-4 ring-1 ring-line/70">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented<TrackRange>
              size="sm"
              value={range}
              onChange={(v) => {
                setRange(v);
                setAnchor(today);
              }}
              options={[
                { value: "week", label: "주간" },
                { value: "month", label: "월간" },
                { value: "year", label: "연간" },
              ]}
            />
            <div className="flex items-center gap-0.5">
              <button type="button" aria-label="이전 기간" className={cx(btn.ghost, "px-1.5 py-1.5")} onClick={() => shift(-1)}>
                <IconChevronLeft width={18} height={18} />
              </button>
              <span className="min-w-[7.5rem] text-center text-sm font-semibold">{periodLabel(range, start, end)}</span>
              <button
                type="button"
                aria-label="다음 기간"
                className={cx(btn.ghost, "px-1.5 py-1.5")}
                disabled={isCurrent}
                onClick={() => shift(1)}
              >
                <IconChevronRight width={18} height={18} className={cx(isCurrent && "opacity-30")} />
              </button>
              {!isCurrent && (
                <button type="button" className={cx(btn.ghost, "px-2 py-1 text-xs text-accent")} onClick={() => setAnchor(today)}>
                  오늘
                </button>
              )}
            </div>
          </div>
          <div className="mt-3 mb-1.5 flex items-baseline justify-between text-sm">
            <span className="font-semibold">{isCurrent ? "현재까지 달성률" : "기간 달성률"}</span>
            <span className="text-muted">
              {overall.scheduled > 0 && (
                <b className="mr-1.5 text-accent">{Math.round((overall.done / overall.scheduled) * 100)}%</b>
              )}
              완료 <b className="text-fg">{overall.done}</b> / 해야 했던 {overall.scheduled}회
            </span>
          </div>
          <ProgressBar value={overall.scheduled ? overall.done / overall.scheduled : 0} />
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            습관 {habits.length}개가 이 기간에 해야 했던 횟수 중 완료한 비율이에요. 오늘은 체크한 것만 포함돼요.
            {firstStart > start && ` 기록은 가장 이른 시작일(${formatKoreanDate(firstStart, false)})부터 계산돼요.`}
          </p>
        </div>
      )}

      {sections.length === 0 ? (
        <EmptyState
          title="아직 습관이 없어요"
          body="매일 또는 원하는 요일에 반복할 습관을 만들어 보세요."
          action={
            <button type="button" className={btn.primary} onClick={() => openItem({ defaults: { kind: "habit", goal_ids: matchesGoal([], goalFilter) ? [] : [goalFilter] } })}>
              습관 추가
            </button>
          }
        />
      ) : (
        <div className="space-y-6">
          {sections.map((s) => (
            <section key={s.key}>
              <SectionHeader title={s.title} count={s.list.length} color={s.color} />
              <div className="space-y-2">{s.list.map(row)}</div>
            </section>
          ))}
        </div>
      )}

      {finished.length > 0 && (
        <section className="mt-8">
          <SectionHeader title="종료된 습관" count={finished.length} />
          <div className="space-y-2 opacity-70">{finished.map(row)}</div>
        </section>
      )}
    </div>
  );
}
