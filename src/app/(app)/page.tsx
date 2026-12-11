"use client";

import { useMemo } from "react";
import type { Occurrence } from "@/lib/types";
import { formatFullKoreanDate, timeToMinutes, todayKey } from "@/lib/date";
import { habitStreak } from "@/lib/recurrence";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { useSettings } from "@/components/providers/SettingsProvider";
import { ItemRow } from "@/components/ItemRow";
import {
  EmptyState,
  KIND_COLOR,
  PageHeader,
  ProgressBar,
  SectionHeader,
  Segmented,
  btn,
} from "@/components/ui";

function byTime(a: Occurrence, b: Occurrence) {
  const ta = timeToMinutes(a.item.start_time) ?? timeToMinutes(a.item.reminder_time) ?? 9999;
  const tb = timeToMinutes(b.item.start_time) ?? timeToMinutes(b.item.reminder_time) ?? 9999;
  if (ta !== tb) return ta - tb;
  if (a.item.kind !== b.item.kind) return a.item.kind === "habit" ? -1 : 1;
  return a.item.title.localeCompare(b.item.title, "ko");
}

export default function TodayPage() {
  const { data, occurrencesOn, index, goalsById } = useData();
  const { settings, update } = useSettings();
  const { openItem } = useEditor();
  const today = todayKey();

  const occurrences = useMemo(() => occurrencesOn(today).sort((a, b) => Number(a.done || a.failed) - Number(b.done || b.failed) || byTime(a, b)), [occurrencesOn, today]);

  const overdue = useMemo(
    () =>
      data.items
        .filter(
          (i) =>
            i.kind === "todo" &&
            i.recurrence === "none" &&
            i.date < today &&
            !index.done.has(`${i.id}|${i.date}`),
        )
        .sort((a, b) => a.date.localeCompare(b.date)),
    [data.items, index, today],
  );

  const doneCount = occurrences.filter((o) => o.done).length;
  const total = occurrences.length;

  const visible = settings.showCompleted ? occurrences : occurrences.filter((o) => !o.done && !o.failed);

  const groups = useMemo(() => {
    if (settings.todaySort === "time") {
      const timed = visible.filter((o) => o.item.start_time || o.item.reminder_time);
      const untimed = visible.filter((o) => !o.item.start_time && !o.item.reminder_time);
      return [
        { key: "timed", title: "시간 지정", color: undefined as string | undefined, list: timed },
        { key: "untimed", title: "시간 미정", color: undefined as string | undefined, list: untimed },
      ].filter((g) => g.list.length > 0);
    }
    const map = new Map<string, Occurrence[]>();
    // An item with several goals appears under each of them.
    for (const o of visible) {
      const keys = o.item.goal_ids.filter((g) => goalsById.has(g));
      for (const k of keys.length ? keys : ["none"]) map.set(k, [...(map.get(k) ?? []), o]);
    }
    const ordered = data.goals
      .filter((g) => map.has(g.id))
      .map((g) => ({ key: g.id, title: g.title, color: g.color as string | undefined, list: map.get(g.id)! }));
    if (map.has("none")) ordered.push({ key: "none", title: "목표 없음", color: "var(--line)", list: map.get("none")! });
    return ordered;
  }, [visible, settings.todaySort, goalsById, data.goals]);

  return (
    <div>
      <PageHeader
        subtitle={formatFullKoreanDate(today)}
        title="오늘"
        right={
          <Segmented
            value={settings.todaySort}
            onChange={(v) => update({ todaySort: v })}
            options={[
              { value: "time", label: "시간순" },
              { value: "goal", label: "목표별" },
            ]}
          />
        }
      />

      {total > 0 && (
        <div className="mb-6 rounded-2xl bg-surface p-4 ring-1 ring-line/70">
          <div className="mb-2 flex items-baseline justify-between">
            <span className="text-sm font-semibold">오늘의 진행률</span>
            <span className="text-sm text-muted">
              <b className="text-fg">{doneCount}</b> / {total} 완료
            </span>
          </div>
          <ProgressBar value={total ? doneCount / total : 0} />
          <div className="mt-2.5 flex gap-4 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: KIND_COLOR.todo }} />
              할 일 {occurrences.filter((o) => o.item.kind === "todo" && o.done).length}/
              {occurrences.filter((o) => o.item.kind === "todo").length}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: KIND_COLOR.habit }} />
              습관 {occurrences.filter((o) => o.item.kind === "habit" && o.done).length}/
              {occurrences.filter((o) => o.item.kind === "habit").length}
            </span>
            <button
              type="button"
              className="ml-auto text-xs font-medium text-accent"
              onClick={() => update({ showCompleted: !settings.showCompleted })}
            >
              {settings.showCompleted ? "완료 항목 숨기기" : "완료 항목 보기"}
            </button>
          </div>
        </div>
      )}

      {overdue.length > 0 && (
        <section className="mb-6">
          <SectionHeader title="밀린 할 일" count={overdue.length} color="#ef4444" />
          <div className="space-y-2">
            {overdue.map((i) => (
              <ItemRow key={i.id} item={i} date={i.date} done={false} showDate overdue />
            ))}
          </div>
        </section>
      )}

      {total === 0 ? (
        <EmptyState
          title="오늘 예정된 항목이 없어요"
          body="할 일이나 습관을 추가해 하루를 계획해 보세요."
          action={
            <div className="flex gap-2">
              <button type="button" className={btn.primary} onClick={() => openItem({ defaults: { kind: "todo", date: today } })}>
                할 일 추가
              </button>
              <button type="button" className={btn.outline} onClick={() => openItem({ defaults: { kind: "habit", date: today } })}>
                습관 추가
              </button>
            </div>
          }
        />
      ) : groups.length === 0 ? (
        <EmptyState title="모두 완료했어요 🎉" body="오늘 할 일을 전부 끝냈어요." />
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.key}>
              <SectionHeader title={g.title} count={g.list.length} color={g.color} />
              <div className="space-y-2">
                {g.list.map((o) => (
                  <ItemRow
                    key={`${o.item.id}|${o.origin}`}
                    item={o.item}
                    date={o.date}
                    origin={o.origin}
                    done={o.done}
                    showKind
                    hideGoal={settings.todaySort === "goal"}
                    streak={o.item.kind === "habit" ? habitStreak(o.item, index, today) : undefined}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
