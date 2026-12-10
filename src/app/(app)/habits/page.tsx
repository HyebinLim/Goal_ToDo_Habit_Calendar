"use client";

import { useMemo, useState } from "react";
import type { Item } from "@/lib/types";
import { WEEKDAYS_KO, addDays, dayOfWeek, todayKey } from "@/lib/date";
import { habitStreak, ruleOccurs, type DataIndex } from "@/lib/recurrence";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { ItemRow } from "@/components/ItemRow";
import { GoalFilter, matchesGoal } from "@/components/GoalFilter";
import { EmptyState, KIND_COLOR, PageHeader, SectionHeader, Segmented, btn, cx } from "@/components/ui";

function WeekDots({ item, index, color, today }: { item: Item; index: DataIndex; color: string; today: string }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  let scheduled = 0;
  let done = 0;
  const dots = days.map((d) => {
    const isDone = index.done.has(`${item.id}|${d}`);
    const sched = ruleOccurs(item, d);
    if (sched) scheduled++;
    if (isDone) done++;
    return (
      <span key={d} className="flex flex-col items-center gap-0.5">
        <span className={cx("text-[9px]", d === today ? "font-bold text-fg" : "text-muted/70")}>
          {WEEKDAYS_KO[dayOfWeek(d)]}
        </span>
        <span
          className="block h-3.5 w-3.5 rounded-full"
          style={
            isDone
              ? { background: color }
              : sched
                ? { boxShadow: `inset 0 0 0 1.5px ${color}`, opacity: d < today ? 0.55 : 1 }
                : { background: "var(--surface-2)" }
          }
        />
      </span>
    );
  });
  return (
    <div className="mt-2 flex items-end gap-1.5">
      {dots}
      <span className="ml-2 text-[11px] text-muted">
        최근 7일 {done}/{scheduled}
      </span>
    </div>
  );
}

export default function HabitsPage() {
  const { data, index, goalsById, occurrencesOn } = useData();
  const { openItem } = useEditor();
  const [group, setGroup] = useState<"all" | "goal">("all");
  const [goalFilter, setGoalFilter] = useState("all");
  const today = todayKey();

  const todayOcc = useMemo(() => {
    const m = new Map<string, { date: string; origin: string }>();
    for (const o of occurrencesOn(today)) if (o.item.kind === "habit") m.set(o.item.id, { date: o.date, origin: o.origin });
    return m;
  }, [occurrencesOn, today]);

  const habits = data.items.filter((i) => i.kind === "habit" && matchesGoal(i.goal_id, goalFilter));
  const ended = (h: Item) => Boolean(h.end_date && h.end_date < today);
  const active = habits.filter((h) => !ended(h));
  const finished = habits.filter(ended);

  const sections = (() => {
    const sortFn = (a: Item, b: Item) =>
      Number(todayOcc.has(b.id)) - Number(todayOcc.has(a.id)) || (a.start_time ?? "99").localeCompare(b.start_time ?? "99");
    if (group === "all") {
      return [
        { key: "today", title: "오늘 할 습관", color: undefined as string | undefined, list: active.filter((h) => todayOcc.has(h.id)).sort(sortFn) },
        { key: "rest", title: "오늘은 쉬는 날", color: undefined as string | undefined, list: active.filter((h) => !todayOcc.has(h.id)).sort(sortFn) },
      ].filter((s) => s.list.length);
    }
    const map = new Map<string, Item[]>();
    for (const h of active) {
      const k = h.goal_id && goalsById.has(h.goal_id) ? h.goal_id : "none";
      map.set(k, [...(map.get(k) ?? []), h]);
    }
    const out = data.goals
      .filter((g) => map.has(g.id))
      .map((g) => ({ key: g.id, title: g.title, color: g.color as string | undefined, list: map.get(g.id)!.sort(sortFn) }));
    if (map.has("none")) out.push({ key: "none", title: "목표 없음", color: "var(--line)", list: map.get("none")!.sort(sortFn) });
    return out;
  })();

  const doneToday = active.filter((h) => todayOcc.has(h.id) && index.done.has(`${h.id}|${today}`)).length;
  const dueToday = active.filter((h) => todayOcc.has(h.id)).length;

  const row = (h: Item) => {
    const occ = todayOcc.get(h.id) ?? { date: today, origin: today };
    const color = (h.goal_id && goalsById.get(h.goal_id)?.color) || KIND_COLOR.habit;
    return (
      <ItemRow
        key={h.id}
        item={h}
        date={occ.date}
        origin={occ.origin}
        done={index.done.has(`${h.id}|${occ.date}`)}
        hideGoal={group === "goal"}
        streak={habitStreak(h, index, today)}
        extra={<WeekDots item={h} index={index} color={color} today={today} />}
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

      {sections.length === 0 ? (
        <EmptyState
          title="아직 습관이 없어요"
          body="매일 또는 원하는 요일에 반복할 습관을 만들어 보세요."
          action={
            <button type="button" className={btn.primary} onClick={() => openItem({ defaults: { kind: "habit", goal_id: matchesGoal(null, goalFilter) ? null : goalFilter } })}>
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
