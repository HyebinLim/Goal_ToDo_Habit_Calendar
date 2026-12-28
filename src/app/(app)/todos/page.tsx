"use client";

import { PRIORITIES, PRIORITY_ORDER } from "@/lib/priority";
import { useMemo, useState } from "react";
import type { Item } from "@/lib/types";
import { addDays, todayKey } from "@/lib/date";
import { nextShown, spanEnd } from "@/lib/recurrence";
import { foldNested, nestUnderParents } from "@/lib/nest";
import { useCollapsed, useStoredChoice } from "@/lib/useCollapsed";
import { useListDrag } from "@/components/useListDrag";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { ItemRow } from "@/components/ItemRow";
import { GoalFilter, filterGoalIds, matchesGoal } from "@/components/GoalFilter";
import { useCurrentTab } from "@/components/useCurrentTab";
import { EmptyState, PageHeader, SectionHeader, SortToggle, Switch, btn } from "@/components/ui";

interface Entry {
  item: Item;
  date: string;
  origin: string;
  done: boolean;
  failed: boolean;
}

/** Finished entries shown at a time. */
const PAGE = 20;

export default function TodosPage() {
  const { data, index, reorderItems } = useData();
  const { openItem } = useEditor();
  const tab = useCurrentTab();
  const [group, setGroup] = useStoredChoice<"date" | "priority" | "custom">(`todos-sort:${tab?.id ?? "todos"}`, "date", ["date", "priority", "custom"]);
  const drag = useListDrag(({ ids, id, parent }) => void reorderItems(ids, { id, parent }));
  const [goalFilter, setGoalFilter] = useState(tab?.goal ?? "all");
  // Kept (per tab, and synced with the account) so coming back to the tab keeps it open.
  const [doneChoice, setDoneChoice] = useStoredChoice<"on" | "off">(`todos-done:${tab?.id ?? "todos"}`, "off", ["on", "off"]);
  const showDone = doneChoice === "on";
  const setShowDone = (v: boolean) => setDoneChoice(v ? "on" : "off");
  // Folded sections and parent todos, per tab, kept on this device.
  const folded = useCollapsed(`todos-sections:${tab?.id ?? "todos"}`);
  const parents = useCollapsed("parents");
  const today = todayKey();

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    for (const item of data.items) {
      if (item.kind !== "todo" || !matchesGoal(item.goal_ids, goalFilter)) continue;
      if (item.recurrence === "none") {
        out.push({ item, date: item.date, origin: item.date, done: index.done.has(`${item.id}|${item.date}`), failed: index.failed.has(`${item.id}|${item.date}`) });
      } else {
        // Recurring: the next occurrence as it shows (one moved to a later day counts there).
        const next = nextShown(item, index, today);
        if (next) out.push({ item, ...next, done: index.done.has(`${item.id}|${next.date}`), failed: index.failed.has(`${item.id}|${next.date}`) });
      }
    }
    const t = (e: Entry) => e.item.start_time ?? e.item.reminder_time ?? "99";
    const pos = (e: Entry) => e.item.item_position ?? 0;
    return out.sort((a, b) => a.date.localeCompare(b.date) || t(a).localeCompare(t(b)) || pos(a) - pos(b));
  }, [data.items, index, goalFilter, today]);

  const handled = (e: Entry) => e.done || e.failed;
  const open = entries.filter((e) => !handled(e));
  // Newest first, shown 20 at a time ("더 보기" adds 20 more).
  const done = entries.filter((e) => handled(e) && e.item.recurrence === "none").reverse();
  const [doneShown, setDoneShown] = useState(PAGE);
  const doneRecurringToday = entries.filter((e) => handled(e) && e.item.recurrence !== "none");

  const sections = useMemo(() => {
    // Completed entries sink to the bottom of each section; the stable sort keeps date/time order within each half.
    // 사용자 정의: within each section, the order set by hand (new items last).
    const pos = (e: Entry) => e.item.item_position ?? 0;
    const active = [...open, ...doneRecurringToday].sort(
      (a, b) => Number(handled(a)) - Number(handled(b)) || (group === "custom" ? pos(a) - pos(b) : 0),
    );
    // 세부 할 일 stay with their parent: they go in the parent's section (sorted by date under it),
    // whatever their own date or priority.
    const byId = new Map(active.map((e) => [e.item.id, e]));
    const top = (e: Entry) => {
      let a = e;
      for (let i = 0; i < 10 && a.item.parent_id && byId.has(a.item.parent_id); i++) a = byId.get(a.item.parent_id)!;
      return a;
    };
    const where = (test: (e: Entry) => boolean) => active.filter((e) => test(top(e)));
    // A todo over several days counts as today's while it runs, and is overdue only after its last day.
    const day = (e: Entry) => {
      const end = spanEnd(e.item);
      return end && e.date < today ? (end < today ? end : today) : e.date;
    };
    // 사용자 정의: one list in the order set by hand, across dates (each row still shows its date).
    if (group === "custom") return active.length ? [{ key: "all", title: "할 일", color: undefined as string | undefined, list: active }] : [];
    if (group === "date") {
      const week = addDays(today, 7);
      const s = [
        { key: "overdue", title: "밀린 할 일", color: "#ef4444", list: where((e) => !e.item.no_date && day(e) < today && e.item.recurrence === "none") },
        { key: "today", title: "오늘", color: undefined, list: where((e) => !e.item.no_date && day(e) === today) },
        { key: "tomorrow", title: "내일", color: undefined, list: where((e) => !e.item.no_date && day(e) === addDays(today, 1)) },
        { key: "week", title: "이번 주", color: undefined, list: where((e) => !e.item.no_date && day(e) > addDays(today, 1) && day(e) <= week) },
        { key: "later", title: "나중에", color: undefined, list: where((e) => !e.item.no_date && day(e) > week) },
        { key: "nodate", title: "날짜 없음", color: "var(--line)", list: where((e) => e.item.no_date) },
      ];
      return s.filter((x) => x.list.length > 0);
    }
    // 우선순위별: 높음 → 보통 → 낮음, then items without one.
    const s = PRIORITY_ORDER.map((p) => ({
      key: `p${p}`,
      title: PRIORITIES[p].label,
      color: PRIORITIES[p].color as string | undefined,
      list: where((e) => e.item.priority === p),
    }));
    s.push({ key: "none", title: "우선순위 없음", color: "var(--line)", list: where((e) => !e.item.priority) });
    return s.filter((x) => x.list.length > 0);
  }, [open, doneRecurringToday, group, today]);

  return (
    <div>
      <PageHeader
        title={tab?.label ?? "할 일"}
        right={
          <SortToggle
            value={group}
            onChange={setGroup}
            options={[
              { value: "date", label: "날짜별" },
              { value: "priority", label: "우선순위별" },
              { value: "custom", label: "사용자 정의" },
            ]}
          />
        }
      />
      <GoalFilter value={goalFilter} onChange={setGoalFilter} scope={tab?.goal} />

      {sections.length === 0 ? (
        <EmptyState
          title="할 일이 없어요"
          body="새 할 일을 추가해 보세요."
          action={
            <button type="button" className={btn.primary} onClick={() => openItem({ defaults: { kind: "todo", goal_ids: filterGoalIds(goalFilter) } })}>
              할 일 추가
            </button>
          }
        />
      ) : (
        <div className="space-y-6">
          {sections.map((s) => (
            <section key={s.key}>
              <SectionHeader
                title={s.title}
                count={s.list.length}
                color={s.color}
                collapsed={folded.isCollapsed(s.key)}
                onToggle={() => folded.toggle(s.key)}
              />
              {!folded.isCollapsed(s.key) && (
              <div className="space-y-1.5">
                {foldNested(nestUnderParents(s.list), parents.isCollapsed, parents.toggle).map(({ entry: e, nested, kids }) => {
                  const row = (
                  <ItemRow
                    key={`${e.item.id}|${e.origin}`}
                    nested={nested}
                    kids={kids}
                    dense
                    item={e.item}
                    date={e.date}
                    origin={e.origin}
                    done={e.done}
                    showDate={!e.item.no_date}
                    overdue={!e.item.no_date && (spanEnd(e.item) ?? e.date) < today}
                  />
                  );
                  // 사용자 정의: hold a row to drag it within its section.
                  // A todo with 세부 할 일 of its own can't become one; a repeating todo can't hold them.
                  const hasKids = data.items.some((i) => i.parent_id === e.item.id);
                  return group === "custom" ? (
                    <div
                      key={`${e.item.id}|${e.origin}`}
                      {...drag.props(e.item.id, s.key, {
                        parent: nested ? e.item.parent_id : null,
                        nest: !hasKids,
                        host: !nested && e.item.recurrence === "none",
                      })}
                    >
                      {row}
                    </div>
                  ) : (
                    row
                  );
                })}
              </div>
              )}
            </section>
          ))}
        </div>
      )}

      <div className="mt-8 flex items-center justify-between px-1">
        <span className="text-[0.8125rem] font-semibold text-muted">완료한 할 일 보기</span>
        <Switch checked={showDone} onChange={setShowDone} label="완료한 할 일 보기" />
      </div>
      {showDone && (
        <div className="mt-3 space-y-1.5">
          {done.length === 0 ? (
            <p className="px-1 text-xs text-muted">아직 완료한 할 일이 없어요.</p>
          ) : (
            <>
              {done.slice(0, doneShown).map((e) => <ItemRow key={e.item.id} item={e.item} date={e.date} done showDate dense />)}
              {done.length > doneShown && (
                <button type="button" className={`${btn.ghost} w-full text-xs`} onClick={() => setDoneShown((n) => n + PAGE)}>
                  더 보기 ({done.length - doneShown}개 더)
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
