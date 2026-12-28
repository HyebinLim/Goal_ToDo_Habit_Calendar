"use client";

import { useMemo, useState } from "react";
import { useStoredChoice } from "@/lib/useCollapsed";
import { useListDrag } from "@/components/useListDrag";
import type { Item } from "@/lib/types";
import { addDays, addMonths, fromKey, todayKey } from "@/lib/date";
import { habitStreak } from "@/lib/recurrence";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { useSettings } from "@/components/providers/SettingsProvider";
import { ItemRow } from "@/components/ItemRow";
import { GoalFilter, filterGoalIds, matchesGoal } from "@/components/GoalFilter";
import { useCurrentTab } from "@/components/useCurrentTab";
import {
  HabitTracker,
  periodBounds,
  type TrackRange,
} from "@/components/HabitTracker";
import {
  EmptyState,
  KIND_COLOR,
  PageHeader,
  SectionHeader,
  Segmented,
  SortToggle,
  Switch,
  btn,
  cx,
} from "@/components/ui";
import { IconChevronLeft, IconChevronRight } from "@/components/icons";

function periodLabel(range: TrackRange, start: string, end: string) {
  const s = fromKey(start);
  const e = fromKey(end);
  if (range === "year") return `${s.getFullYear()}년`;
  const thisYear = new Date().getFullYear();
  if (range === "month") return s.getFullYear() === thisYear ? `${s.getMonth() + 1}월` : `${s.getFullYear()}년 ${s.getMonth() + 1}월`;
  return s.getMonth() === e.getMonth()
    ? `${s.getMonth() + 1}/${s.getDate()}–${e.getDate()}`
    : `${s.getMonth() + 1}/${s.getDate()}–${e.getMonth() + 1}/${e.getDate()}`;
}

export default function HabitsPage() {
  const { data, index, goalsById, occurrencesOn, reorderItems } = useData();
  const { openItem } = useEditor();
  const tab = useCurrentTab();
  const [group, setGroup] = useStoredChoice<"all" | "goal" | "custom">(`habits-sort:${tab?.id ?? "habits"}`, "all", ["all", "goal", "custom"]);
  const drag = useListDrag(({ ids }) => void reorderItems(ids));
  const [goalFilter, setGoalFilter] = useState(tab?.goal ?? "all");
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
  // Most recently ended first; kept open or closed per tab (synced with the account).
  const finished = habits.filter(ended).sort((a, b) => (b.end_date ?? "").localeCompare(a.end_date ?? ""));
  const [endedChoice, setEndedChoice] = useStoredChoice<"on" | "off">(`habits-ended:${tab?.id ?? "habits"}`, "off", ["on", "off"]);
  const showEnded = endedChoice === "on";
  const [endedShown, setEndedShown] = useState(20);

  const sections = (() => {
    const isDoneToday = (h: Item) => {
      const occ = todayOcc.get(h.id);
      return occ ? index.done.has(`${h.id}|${occ.date}`) || index.failed.has(`${h.id}|${occ.date}`) : false;
    };
    const time = (h: Item) => h.start_time ?? h.reminder_time ?? "99";
    // Habits already completed today go to the bottom; everything else stays in time order.
    const pos = (h: Item) => h.item_position ?? 0;
    // 사용자 정의: the order set by hand; otherwise time, then the order added (new habits last).
    const sortFn = (a: Item, b: Item) =>
      Number(isDoneToday(a)) - Number(isDoneToday(b)) ||
      Number(todayOcc.has(b.id)) - Number(todayOcc.has(a.id)) ||
      (group === "custom" ? pos(a) - pos(b) : time(a).localeCompare(time(b)) || pos(a) - pos(b));
    if (group === "all" || group === "custom") {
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
        title={tab?.label ?? "습관"}
        right={
          <SortToggle
            value={group}
            onChange={setGroup}
            options={[
              { value: "all", label: "전체" },
              { value: "goal", label: "목표별" },
              { value: "custom", label: "사용자 정의" },
            ]}
          />
        }
      />
      <GoalFilter value={goalFilter} onChange={setGoalFilter} scope={tab?.goal} />

      {habits.length > 0 && (
        <div className="mb-6 rounded-2xl bg-surface px-3 py-2 ring-1 ring-line/70">
          <div className="flex items-center justify-between gap-1">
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
            <div className="flex min-w-0 items-center">
              <button type="button" aria-label="이전 기간" className={cx(btn.ghost, "px-1 py-1.5")} onClick={() => shift(-1)}>
                <IconChevronLeft width={18} height={18} />
              </button>
              <span className="min-w-[3.25rem] text-center text-sm font-semibold whitespace-nowrap tabular-nums">{periodLabel(range, start, end)}</span>
              <button
                type="button"
                aria-label="다음 기간"
                className={cx(btn.ghost, "px-1 py-1.5")}
                disabled={isCurrent}
                onClick={() => shift(1)}
              >
                <IconChevronRight width={18} height={18} className={cx(isCurrent && "opacity-30")} />
              </button>
              {!isCurrent && (
                <button type="button" className={cx(btn.ghost, "px-1 py-1 text-xs whitespace-nowrap text-accent")} onClick={() => setAnchor(today)}>
                  오늘
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {sections.length === 0 ? (
        <EmptyState
          title="아직 습관이 없어요"
          body="매일 또는 원하는 요일에 반복할 습관을 만들어 보세요."
          action={
            <button type="button" className={btn.primary} onClick={() => openItem({ defaults: { kind: "habit", goal_ids: filterGoalIds(goalFilter) } })}>
              습관 추가
            </button>
          }
        />
      ) : (
        <div className="space-y-6">
          {sections.map((s) => (
            <section key={s.key}>
              <SectionHeader title={s.title} count={s.list.length} color={s.color} />
              <div className="space-y-2">
                {group === "custom"
                  ? s.list.map((h) => (
                      <div key={h.id} {...drag.props(h.id, s.key)}>
                        {row(h)}
                      </div>
                    ))
                  : s.list.map(row)}
              </div>
            </section>
          ))}
        </div>
      )}

      {finished.length > 0 && (
        <section className="mt-8">
          <div className="flex items-center justify-between px-1">
            <span className="text-[0.8125rem] font-semibold text-muted">종료된 습관 보기 ({finished.length})</span>
            <Switch checked={showEnded} onChange={(v) => setEndedChoice(v ? "on" : "off")} label="종료된 습관 보기" />
          </div>
          {showEnded && (
            <div className="mt-3 space-y-2 opacity-70">
              {finished.slice(0, endedShown).map(row)}
              {finished.length > endedShown && (
                <button type="button" className={`${btn.ghost} w-full text-xs`} onClick={() => setEndedShown((n) => n + 20)}>
                  더 보기 ({finished.length - endedShown}개 더)
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
