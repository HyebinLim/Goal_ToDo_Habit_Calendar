"use client";

import { useSkips } from "@/lib/skips";
import { PRIORITIES, PRIORITY_ORDER } from "@/lib/priority";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listTimeOf } from "@/lib/reminders";
import type { Occurrence } from "@/lib/types";
import { addDays, formatFullKoreanDate, relativeLabel, timeToMinutes, todayKey } from "@/lib/date";
import { IconChevronLeft, IconChevronRight, IconSearch, IconX } from "@/components/icons";
import { SearchResults } from "@/components/SearchPanel";
import { habitStreak, spanEnd } from "@/lib/recurrence";
import { goalOverall } from "@/lib/goalStats";
import { holidayName } from "@/lib/holidays";
import { useData } from "@/components/providers/DataProvider";
import { useEditor } from "@/components/providers/EditorProvider";
import { useSettings } from "@/components/providers/SettingsProvider";
import Link from "next/link";
import { ItemRow } from "@/components/ItemRow";
import { SettingsGear } from "@/components/SettingsGear";
import { foldNested, nestUnderParents } from "@/lib/nest";
import { useCollapsed } from "@/lib/useCollapsed";
import {
  EmptyState,
  KIND_COLOR,
  SectionHeader,
  SortToggle,
  btn,
  cx,
  inputCls,
} from "@/components/ui";

function byTime(a: Occurrence, b: Occurrence, at: (o: Occurrence) => string | null) {
  const ta = timeToMinutes(at(a)) ?? 9999;
  const tb = timeToMinutes(at(b)) ?? 9999;
  if (ta !== tb) return ta - tb;
  // Same time: the order they were added (a new item last), then by name.
  return (a.item.item_position ?? 0) - (b.item.item_position ?? 0) || a.item.title.localeCompare(b.item.title, "ko");
}

/** One line under the summary when some goal is behind its plan; taps through to 목표. */
function BehindLine({ today, tight }: { today: string; tight: boolean }) {
  const { data, index } = useData();
  const behind = data.goals
    .filter((g) => !g.archived)
    .map((g) => ({ g, pace: goalOverall(g, data, index, today).pace }))
    .filter((x): x is { g: (typeof data.goals)[number]; pace: number } => x.pace !== null && x.pace < 0)
    .sort((a, b) => a.pace - b.pace);
  if (!behind.length) return null;
  const first = behind[0].g.title;
  return (
    <Link
      href="/goals"
      className={cx(tight && "-mt-3", "mb-5 flex min-h-8 items-center gap-1.5 rounded-xl px-1 text-[0.7812rem] text-amber-700 hover:bg-surface-2 dark:text-amber-400")}
    >
      <span className="shrink-0">⚠️</span>
      <span className="min-w-0 truncate font-medium">{first}</span>
      <span className="shrink-0">{behind.length > 1 ? `등 ${behind.length}개 뒤처짐` : "뒤처짐"}</span>
      <IconChevronRight width={14} height={14} className="ml-auto shrink-0 text-muted" />
    </Link>
  );
}

/** One rounded container per section; rows inside are split by hairlines instead of cards. */
const GROUP_BOX = "divide-y divide-line/60 overflow-hidden rounded-2xl bg-surface ring-1 ring-line/70";

export default function TodayPage() {
  const { data, occurrencesOn, index } = useData();
  // Folded sections (오전 · 오후 …) and parent todos, kept on this device.
  const folded = useCollapsed("today-sections");
  const parents = useCollapsed("parents");
  const { settings, update } = useSettings();
  const { openItem } = useEditor();
  const today = todayKey();
  // The day being viewed; ‹ › step through past and future days.
  const [day, setDay] = useState(today);
  const datePicker = useRef<HTMLInputElement>(null);
  const openDatePicker = () => {
    const el = datePicker.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
      el.click();
    }
  };
  // Swipe sideways anywhere on the page: next / previous day (a quick flick only, not inside a dialog or a field).
  useEffect(() => {
    let s0: { x: number; y: number; t: number } | null = null;
    const start = (e: TouchEvent) => {
      const target = e.target as HTMLElement;
      const p = e.touches[0];
      s0 =
        e.touches.length === 1 && !target.closest('input, textarea, select, [role="dialog"], [data-no-swipe]')
          ? { x: p.clientX, y: p.clientY, t: e.timeStamp }
          : null;
    };
    const end = (e: TouchEvent) => {
      const p = e.changedTouches[0];
      const from = s0;
      s0 = null;
      if (!from || !p || e.timeStamp - from.t > 400) return;
      const dx = p.clientX - from.x;
      const dy = p.clientY - from.y;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      setDay((d) => addDays(d, dx < 0 ? 1 : -1));
    };
    const cancel = () => (s0 = null);
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchend", end);
    document.addEventListener("touchcancel", cancel);
    return () => {
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", cancel);
    };
  }, []);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");

  const isToday = day === today;
  const dayLabel = relativeLabel(day, today);

  // Read the clock once a minute so the "next reminder" time moves on.
  const [nowMin, setNowMin] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });
  useEffect(() => {
    const t = setInterval(() => {
      const d = new Date();
      setNowMin(d.getHours() * 60 + d.getMinutes());
    }, 60_000);
    return () => clearInterval(t);
  }, []);
  const skips = useSkips();
  const timeOf = useCallback(
    (o: Occurrence) => listTimeOf(o, today, nowMin, skips[`${o.item.id}|${o.date}`] ?? 0),
    [today, nowMin, skips],
  );

  const occurrences = useMemo(
    () => occurrencesOn(day).sort((a, b) => Number(a.done || a.failed) - Number(b.done || b.failed) || byTime(a, b, timeOf)),
    [occurrencesOn, day, timeOf],
  );

  const overdue = useMemo(
    () =>
      data.items
        .filter(
          (i) =>
            i.kind === "todo" &&
            i.recurrence === "none" &&
            !i.no_date &&
            isToday &&
            (spanEnd(i) ?? i.date) < today &&
            !index.done.has(`${i.id}|${i.date}`),
        )
        .sort((a, b) => a.date.localeCompare(b.date)),
    [data.items, index, today, isToday],
  );

  const doneCount = occurrences.filter((o) => o.done).length;
  const total = occurrences.length;

  const visible = settings.showCompleted ? occurrences : occurrences.filter((o) => !o.done && !o.failed);

  const groups = (() => {
    if (settings.todaySort === "time") {
      // 오전 (~12:00) · 오후 (12:00~18:00) · 저녁 (18:00~) by the time shown on the row; no time → 종일.
      const minOf = (o: Occurrence) => {
        const t = timeOf(o);
        return t ? timeToMinutes(t) : null;
      };
      const part = (from: number, to: number) => visible.filter((o) => {
        const m = minOf(o);
        return m !== null && m >= from && m < to;
      });
      const now = isToday ? nowMin : -1;
      return [
        { key: "am", title: "오전", color: undefined as string | undefined, list: part(0, 720), now: now >= 0 && now < 720 },
        { key: "pm", title: "오후", color: undefined as string | undefined, list: part(720, 1080), now: now >= 720 && now < 1080 },
        { key: "eve", title: "저녁", color: undefined as string | undefined, list: part(1080, 24 * 60), now: now >= 1080 },
        { key: "allday", title: "종일 · 시간 미지정", color: undefined as string | undefined, list: visible.filter((o) => minOf(o) === null), now: false },
      ].filter((g) => g.list.length > 0);
    }
    // 우선순위별: todos by priority, then todos without one, then habits.
    const todos = visible.filter((o) => o.item.kind === "todo");
    const out = PRIORITY_ORDER.map((p) => ({
      key: `p${p}`,
      title: PRIORITIES[p].label,
      color: PRIORITIES[p].color as string | undefined,
      list: todos.filter((o) => o.item.priority === p),
    }));
    out.push({ key: "none", title: "우선순위 없음", color: "var(--line)", list: todos.filter((o) => !o.item.priority) });
    out.push({ key: "habits", title: "습관", color: KIND_COLOR.habit, list: visible.filter((o) => o.item.kind === "habit") });
    return out.filter((g) => g.list.length > 0).map((g) => ({ ...g, now: false }));
  })();

  return (
    <div>
      <div className="mb-5 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="flex h-5 items-center gap-2 text-xs font-medium text-muted">
            <span className="truncate">
              {day.slice(0, 4) === today.slice(0, 4) ? formatFullKoreanDate(day).replace(/^\d+년 /, "") : formatFullKoreanDate(day)}
            </span>
            {holidayName(day) && <span className="shrink-0 text-red-500">{holidayName(day)}</span>}
            {!isToday && (
              <button
                type="button"
                className="shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium text-accent ring-1 ring-accent/40 hover:bg-accent-soft"
                onClick={() => setDay(today)}
              >
                오늘로
              </button>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="이전 날"
              className="-ml-1.5 rounded-full p-1 text-muted hover:bg-surface-2 hover:text-fg"
              onClick={() => setDay((d) => addDays(d, -1))}
            >
              <IconChevronLeft width={20} height={20} />
            </button>
            <h1 className="relative">
              <button
                type="button"
                aria-label="날짜 고르기"
                className="flex min-w-[3.5rem] items-center justify-center gap-0.5 rounded-lg text-2xl font-bold tracking-tight whitespace-nowrap hover:text-accent"
                onClick={openDatePicker}
              >
                {dayLabel.replace(/ \(.\)$/, "")}
                <IconChevronRight width={14} height={14} className="rotate-90 text-muted" />
              </button>
              <input
                ref={datePicker}
                type="date"
                tabIndex={-1}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
                value={day}
                onChange={(e) => {
                  if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setDay(e.target.value);
                }}
              />
            </h1>
            <button
              type="button"
              aria-label="다음 날"
              className="rounded-full p-1 text-muted hover:bg-surface-2 hover:text-fg"
              onClick={() => setDay((d) => addDays(d, 1))}
            >
              <IconChevronRight width={20} height={20} />
            </button>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          aria-label="검색"
          aria-pressed={searching}
          className={cx("rounded-full p-2 text-muted hover:bg-surface-2 hover:text-fg", searching && "bg-surface-2 text-fg")}
          onClick={() => {
            setSearching((v) => !v);
            setQuery("");
          }}
        >
          <IconSearch width={20} height={20} />
        </button>
        <SortToggle
          value={settings.todaySort === "goal" ? "priority" : settings.todaySort}
          onChange={(v) => update({ todaySort: v })}
          options={[
            { value: "time", label: "시간별" },
            { value: "priority", label: "우선순위별" },
          ]}
        />
        <SettingsGear />
        </div>
      </div>


      {searching && (
        <div className="relative mb-4">
          <IconSearch width={18} height={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input
            autoFocus
            type="text"
            inputMode="search"
            enterKeyHint="search"
            className={cx(inputCls, "pr-10 pl-9")}
            placeholder="할 일 · 습관 이름 검색"
            aria-label="할 일 · 습관 이름 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setSearching(false);
                setQuery("");
              }
            }}
          />
          <button
            type="button"
            aria-label="검색 닫기"
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full p-1.5 text-muted hover:bg-surface-2"
            onClick={() => {
              setSearching(false);
              setQuery("");
            }}
          >
            <IconX width={16} height={16} />
          </button>
        </div>
      )}

      {query.trim() ? (
        <SearchResults query={query} />
      ) : (
      <>

      {total > 0 && (
        <div className="mb-5 rounded-2xl bg-surface px-3.5 pt-2 pb-2.5 ring-1 ring-line/70">
          <div className="flex items-center gap-2 text-xs leading-[18px] whitespace-nowrap text-muted">
            <span className="shrink-0 text-[0.7812rem] font-semibold text-fg tabular-nums">
              {isToday ? "오늘" : dayLabel.replace(/ \(.\)$/, "")} {doneCount}/{total} 완료
            </span>
            <span className="min-w-0 truncate tabular-nums">
              할일 {occurrences.filter((o) => o.item.kind === "todo" && o.done).length}/
              {occurrences.filter((o) => o.item.kind === "todo").length} · 습관{" "}
              {occurrences.filter((o) => o.item.kind === "habit" && o.done).length}/
              {occurrences.filter((o) => o.item.kind === "habit").length}
            </span>
            <button
              type="button"
              className="-my-1.5 -mr-1 ml-auto shrink-0 rounded-md px-1 py-1.5 text-[0.7188rem] font-medium text-accent"
              onClick={() => update({ showCompleted: !settings.showCompleted })}
            >
              {settings.showCompleted ? "완료 숨기기" : "완료 보기"}
            </button>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.round((doneCount / total) * 100)}%` }} />
          </div>
        </div>
      )}
      {isToday && <BehindLine today={today} tight={total > 0} />}

      {overdue.length > 0 && (
        <section className="mb-6">
          <SectionHeader
            title="밀린 할 일"
            count={overdue.length}
            color="#ef4444"
            collapsed={folded.isCollapsed("overdue")}
            onToggle={() => folded.toggle("overdue")}
          />
          {!folded.isCollapsed("overdue") && (
          <div className={GROUP_BOX}>
            {overdue.map((i) => (
              <ItemRow key={i.id} item={i} date={i.date} done={false} showDate overdue minimal flat />
            ))}
          </div>
          )}
        </section>
      )}

      {total === 0 ? (
        <EmptyState
          title={`${isToday ? "오늘" : "이날"} 예정된 항목이 없어요`}
          body="할 일이나 습관을 추가해 하루를 계획해 보세요."
          action={
            <div className="flex gap-2">
              <button type="button" className={btn.primary} onClick={() => openItem({ defaults: { kind: "todo", date: day } })}>
                할 일 추가
              </button>
              <button type="button" className={btn.outline} onClick={() => openItem({ defaults: { kind: "habit", date: day } })}>
                습관 추가
              </button>
            </div>
          }
        />
      ) : groups.length === 0 ? (
        <EmptyState title="모두 완료했어요 🎉" body={`${isToday ? "오늘" : "이날"} 할 일을 전부 끝냈어요.`} />
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.key}>
              <SectionHeader
                title={g.title}
                count={g.list.length}
                color={g.color}
                collapsed={folded.isCollapsed(g.key)}
                onToggle={() => folded.toggle(g.key)}
                right={
                  g.now ? (
                    <span className="inline-flex items-center gap-1 text-[0.6875rem] font-semibold text-accent">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
                      지금
                    </span>
                  ) : undefined
                }
              />
              {!folded.isCollapsed(g.key) && (
              <div className={GROUP_BOX}>
                {foldNested(nestUnderParents(g.list), parents.isCollapsed, parents.toggle).map(({ entry: o, nested, kids }) => (
                  <ItemRow
                    key={`${o.item.id}|${o.origin}`}
                    nested={nested}
                    kids={kids}
                    item={o.item}
                    date={o.date}
                    origin={o.origin}
                    done={o.done}
                    showKind
                    minimal
                    flat
                    time={timeOf(o)}
                    span={o.span}
                    streak={o.item.kind === "habit" ? habitStreak(o.item, index, today) : undefined}
                  />
                ))}
              </div>
              )}
            </section>
          ))}
        </div>
      )}
      </>
      )}
    </div>
  );
}

