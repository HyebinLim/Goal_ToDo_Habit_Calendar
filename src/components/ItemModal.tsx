"use client";

import { useMemo, useState } from "react";
import type { Item, ItemKind, MonthMode, Recurrence, TargetPeriod, TargetUnit } from "@/lib/types";
import {
  addDays,
  dayOfWeek,
  diffDays,
  formatKoreanDate,
  minutesToTime,
  normTimes,
  relativeLabel,
  timeToMinutes,
  todayKey,
  WEEKDAYS_KO,
} from "@/lib/date";
import {
  INTERVAL_LIMITS,
  PERIOD_LABELS,
  isLastWeekOfMonth,
  monthModeText,
  nextOccurrence,
  nextShown,
  nthOfMonth,
  recurrenceText,
  activeOverrides,
  dayCountOf,
  isTimeTarget,
  targetOf,
} from "@/lib/recurrence";
import { useData } from "./providers/DataProvider";
import { useEditor } from "./providers/EditorProvider";
import { withGoals } from "@/lib/repo";
import type { DataIndex } from "@/lib/recurrence";
import { useToast } from "./providers/ToastProvider";
import { GoalMultiSelect } from "./GoalMultiSelect";
import { PRIORITIES, PRIORITY_ORDER } from "@/lib/priority";
import { TimeField } from "./TimeField";
import { Field, KIND_COLOR, Modal, Segmented, Switch, btn, cx, inputCls } from "./ui";
import { IconArrowRight, IconBell, IconCheck, IconClock, IconLink, IconPlus, IconRepeat, IconTrash, IconX } from "./icons";
import { findLinks, linkLabel } from "@/lib/links";

export interface ItemEditorRequest {
  item?: Item;
  /** The occurrence being edited (for postponing a recurring item). */
  occurrence?: { date: string; origin: string };
  defaults?: Partial<Item>;
}

const timeBoxCls = "flex-1 rounded-xl border border-line bg-surface transition focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20";
const PERIODIC = ["interval", "weeks", "months"] as const;
const UNIT_LABELS: Record<(typeof PERIODIC)[number], string> = { interval: "일", weeks: "주", months: "개월" };
const RECURRENCE_CHIPS: { value: Recurrence | "periodic"; label: string }[] = [
  { value: "none", label: "반복 안 함" },
  { value: "custom", label: "요일 지정" },
  { value: "periodic", label: "주기 반복" },
];

/** Older rule types are shown (and saved) as their equivalent in the current editor. */
function modernize(item: Item): Item {
  switch (item.recurrence) {
    case "daily":
      return { ...item, recurrence: "interval", recur_interval: 1 };
    case "weekdays":
      return { ...item, recurrence: "custom", recur_days: [1, 2, 3, 4, 5] };
    case "weekly":
      return { ...item, recurrence: "weeks", recur_interval: 1, recur_days: [dayOfWeek(item.date)] };
    case "monthly":
      return { ...item, recurrence: "months", recur_interval: 1, recur_month_mode: "day" };
    case "weeks":
      return item.recur_days.length ? item : { ...item, recur_days: [dayOfWeek(item.date)] };
    default:
      return item;
  }
}

/** Fills fields older saved items may lack. */
function withDefaults(item: Item): Item {
  return { ...item, target_unit: item.target_unit ?? null, no_date: Boolean(item.no_date), parent_id: item.parent_id ?? null, time_history: item.time_history ?? [] };
}

const AMOUNT_UNITS: Record<TargetUnit, string> = { count: "번", hour: "시간", minute: "분" };

/** Monthly options that make sense for a start date. */
function monthModes(date: string): MonthMode[] {
  const out: MonthMode[] = ["day"];
  if (nthOfMonth(date) <= 4) out.push("nth");
  if (isLastWeekOfMonth(date)) out.push("last");
  return out;
}
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function ItemModal({
  request,
  onClose,
}: {
  request: ItemEditorRequest;
  onClose: () => void;
}) {
  const { data, saveItem, removeItem, postpone, index, setCount, failDay } = useData();
  const { openItem } = useEditor();
  const toast = useToast();
  // An occurrence may carry its own time: the editor always edits the series itself.
  const editing = request.item ? (data.items.find((i) => i.id === request.item!.id) ?? request.item) : undefined;
  const today = todayKey();

  // A repeating item's occurrence moved in the calendar keeps its own time (an override).
  // Its time fields edit that occurrence's time, not the series'.
  const ownTimes = useMemo(() => {
    if (!editing || editing.recurrence === "none") return null;
    const origin = request.occurrence?.origin ?? nextShown(editing, index, today)?.origin;
    if (!origin) return null;
    const o = activeOverrides(data).find((x) => x.item_id === editing.id && x.from_date === origin);
    return o?.start_time ? { start_time: o.start_time.slice(0, 5), end_time: o.end_time?.slice(0, 5) ?? null } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id]);

  const init: Item = useMemo(() => {
    if (editing) return { ...withDefaults(modernize(editing)), ...(ownTimes ?? {}) };
    const kind: ItemKind = request.defaults?.kind ?? "todo";
    return {
      id: crypto.randomUUID(),
      kind,
      title: "",
      note: null,
      goal_id: null,
      goal_ids: [],
      date: today,
      recurrence: kind === "habit" ? "interval" : "none",
      recur_days: [],
      recur_interval: kind === "habit" ? 1 : null,
      recur_month_mode: null,
      target_count: null,
      target_period: null,
      target_unit: null,
      no_date: false,
      parent_id: null,
      time_history: [],
      priority: null,
      end_date: null,
      start_time: null,
      end_time: null,
      reminder_time: null,
      reminder_times: [],
      ...request.defaults,
    };
  }, [editing, request.defaults, today, ownTimes]);

  const [form, setForm] = useState<Item>(init);
  // 세부 할 일 added before this todo is saved; they're saved right after it.
  const [drafts, setDrafts] = useState<Item[]>([]);
  const parent = form.parent_id ? data.items.find((i) => i.id === form.parent_id) : undefined;
  const children = [...data.items.filter((i) => i.parent_id === form.id), ...drafts];
  const [recurrenceTouched, setRecurrenceTouched] = useState(Boolean(editing));
  const [timeOn, setTimeOn] = useState(Boolean(init.start_time));
  const [countOn, setCountOn] = useState(Boolean(init.target_count && (init.target_count > 1 || init.target_period || init.target_unit)));
  const [reminderOn, setReminderOn] = useState(init.reminder_times.length > 0);
  // Editable list of reminder times (may hold blanks while the user is typing).
  const [reminders, setReminders] = useState<string[]>(init.reminder_times);
  const [endDateOn, setEndDateOn] = useState(Boolean(init.end_date) && init.recurrence !== "none");
  const [customDate, setCustomDate] = useState(addDays(request.occurrence?.date ?? init.date, 1));
  const [pickDateOn, setPickDateOn] = useState(false);

  const set = <K extends keyof Item>(k: K, v: Item[K]) => setForm((f) => ({ ...f, [k]: v }));
  const periodic = (PERIODIC as readonly Recurrence[]).includes(form.recurrence);

  function selectRecurrence(r: Recurrence) {
    setRecurrenceTouched(true);
    // end_date means "last day" for a one-off todo but "repeat until" for a series: drop it on a switch.
    if ((form.recurrence === "none") !== (r === "none")) setEndDateOn(false);
    setForm((f) => ({
      ...f,
      recurrence: r,
      end_date: (f.recurrence === "none") !== (r === "none") ? null : f.end_date,
      recur_interval:
        INTERVAL_LIMITS[r] &&
        !(f.recur_interval && f.recur_interval >= INTERVAL_LIMITS[r].min && f.recur_interval <= INTERVAL_LIMITS[r].max)
          ? 1
          : f.recur_interval,
      recur_days: (r === "custom" || r === "weeks") && f.recur_days.length === 0 ? [dayOfWeek(f.date)] : f.recur_days,
    }));
  }

  const occurrence = useMemo(() => {
    if (!editing) return null;
    if (request.occurrence) {
      // A row for the original day of a moved occurrence: edit it where it actually is now.
      const { origin } = request.occurrence;
      const moved = activeOverrides(data).find((o) => o.item_id === editing.id && o.from_date === origin);
      return moved ? { date: moved.to_date, origin } : request.occurrence;
    }
    if (editing.recurrence === "none") return { date: editing.date, origin: editing.date };
    return nextShown(editing, index, today);
  }, [editing, request.occurrence, index, today, data]);

  // Changing a repeating item's time applies from today on; past days keep the time they had.
  const newStart = timeOn ? form.start_time : null;
  const newEnd = timeOn && form.start_time ? form.end_time : null;
  const hhmm = (t: string | null | undefined) => t?.slice(0, 5) ?? null;
  const baseStart = ownTimes ? ownTimes.start_time : editing?.start_time;
  const baseEnd = ownTimes ? ownTimes.end_time : editing?.end_time;
  const timeChanged = Boolean(editing) && (hhmm(newStart) !== hhmm(baseStart) || hhmm(newEnd) !== hhmm(baseEnd));
  // Only this occurrence's own time changes; the series keeps its time.
  const occTimeChanged = Boolean(ownTimes) && timeChanged;
  const keepPastTimes = Boolean(
    editing && !ownTimes && editing.recurrence !== "none" && form.recurrence !== "none" && timeChanged,
  );

  const startMin = timeToMinutes(form.start_time);
  const endMin = timeToMinutes(form.end_time);
  // A todo spanning several days: start time on the first day, end time on the last.
  const multiDay =
    form.kind === "todo" && form.recurrence === "none" && !form.no_date && Boolean(form.end_date && form.end_date > form.date);
  const timeError =
    timeOn && !multiDay && startMin !== null && endMin !== null && endMin <= startMin
      ? "끝 시간은 시작 시간보다 늦어야 해요"
      : null;
  const customError =
    (form.recurrence === "custom" || form.recurrence === "weeks") && form.recur_days.length === 0
      ? "요일을 하나 이상 선택하세요"
      : null;
  const modes = monthModes(form.date);
  // A mode that no longer fits the start date (e.g. "last" after moving the date) falls back.
  const monthMode: MonthMode = modes.includes(form.recur_month_mode ?? "day")
    ? (form.recur_month_mode ?? "day")
    : form.recur_month_mode === "nth"
      ? "last"
      : form.recur_month_mode === "last" && modes.includes("nth")
        ? "nth"
        : "day";
  const limits = INTERVAL_LIMITS[form.recurrence];
  const intervalError =
    limits &&
    !(
      Number.isInteger(form.recur_interval) &&
      (form.recur_interval ?? 0) >= limits.min &&
      (form.recur_interval ?? 0) <= limits.max
    )
      ? `${limits.min}~${limits.max} 사이의 숫자를 입력하세요`
      : null;
  const unit: TargetUnit = form.target_unit ?? "count";
  // "하루에 1번" is just a plain check, so per-day check-in targets start at 2.
  const minCount = form.target_period || unit !== "count" ? 1 : 2;
  const maxCount = unit === "minute" ? 9999 : unit === "hour" ? 99 : 99;
  const countError =
    countOn &&
    !(Number.isInteger(form.target_count) && (form.target_count ?? 0) >= minCount && (form.target_count ?? 0) <= maxCount)
      ? `${minCount}~${maxCount} 사이의 숫자를 입력하세요`
      : null;
  const canSave = form.title.trim().length > 0 && !timeError && !customError && !intervalError && !countError;

  async function ensureNotificationPermission() {
    if (typeof Notification === "undefined") return;
    if (Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {
        /* ignore */
      }
    }
  }

  async function handleSave() {
    if (!canSave) return;
    const item = buildItem();
    if (ownTimes && editing) Object.assign(item, { start_time: editing.start_time, end_time: editing.end_time });
    onClose();
    if (keepPastTimes && editing) {
      const kept = editing.time_history.filter((h) => h.until <= today);
      item.time_history =
        today > editing.date ? [...kept, { until: today, start_time: editing.start_time, end_time: editing.end_time }] : kept;
    }
    await persist(item);
    // 날짜 선택 open with another day picked: 저장 also moves this occurrence there.
    const moveTo = editing && occurrence && pickDateOn && DATE_RE.test(customDate) ? customDate : null;
    if (editing && occurrence && (occTimeChanged || (moveTo && moveTo !== occurrence.date))) {
      await postpone(
        { item, ...occurrence },
        moveTo ?? occurrence.date,
        occTimeChanged ? { start_time: newStart, end_time: newEnd } : undefined,
      );
    }
    toast({ kind: "info", title: editing ? "수정했어요" : "추가했어요", body: item.title });
  }

  function buildItem(): Item {
    const item: Item = {
      ...form,
      title: form.title.trim(),
      no_date: form.kind === "todo" && form.recurrence === "none" && form.no_date,
      note: form.note?.trim() ? form.note.trim() : null,
      recur_days: form.recurrence === "custom" || form.recurrence === "weeks" ? form.recur_days : [],
      recur_month_mode: form.recurrence === "months" ? monthMode : null,
      recur_interval: INTERVAL_LIMITS[form.recurrence] ? form.recur_interval : null,
      target_count: countOn ? form.target_count : null,
      target_period: countOn ? form.target_period : null,
      target_unit: countOn && unit !== "count" ? unit : null,
      // Habits are built by steady repetition, so urgency doesn't apply: priority is for todos only.
      priority: form.kind === "todo" ? form.priority : null,
      parent_id: form.kind === "todo" ? form.parent_id : null,
      goal_ids: form.goal_ids.filter((g) => data.goals.some((x) => x.id === g)),
      goal_id: form.goal_ids.find((g) => data.goals.some((x) => x.id === g)) ?? null,
      end_date: form.recurrence !== "none" ? (endDateOn ? form.end_date : null) : multiDay ? form.end_date : null,
      skip_holidays: form.recurrence !== "none" && Boolean(form.skip_holidays),
      start_time: timeOn ? form.start_time : null,
      end_time: timeOn && form.start_time ? form.end_time : null,
      ...(() => {
        const list = reminderOn ? normTimes(reminders) : [];
        return { reminder_times: list, reminder_time: list[0] ?? null };
      })(),
    };
    if (item.no_date) {
      // Undated todos have no time span or reminders (nothing to land on).
      Object.assign(item, { start_time: null, end_time: null, reminder_time: null, reminder_times: [] });
    }
    return item;
  }

  /** Saves this todo, then any 세부 할 일 typed in before it existed. */
  async function persist(item: Item) {
    await saveItem(item);
    for (const k of drafts) await saveItem({ ...k, ...withGoals(item.goal_ids), parent_id: item.id });
    setDrafts([]);
  }

  /** Opening a 세부 할 일 replaces this editor, so this todo is saved first. */
  async function openChild(child: Item) {
    if (!canSave) {
      toast({ kind: "info", title: "먼저 할 일 이름을 입력해 주세요" });
      return;
    }
    const item = buildItem();
    await persist(item);
    openItem({ item: { ...child, ...withGoals(item.goal_ids), parent_id: item.id } });
  }

  async function handleDelete() {
    if (!editing) return;
    const kids = data.items.filter((i) => i.parent_id === editing.id).length;
    if (!window.confirm(`'${editing.title}'을(를) 삭제할까요?${kids ? `\n세부 할 일 ${kids}개도 함께 삭제돼요.` : ""}`)) return;
    onClose();
    await removeItem(editing.id);
    toast({ kind: "info", title: "삭제했어요" });
  }

  async function handlePostpone(to: string) {
    if (!editing || !occurrence) return;
    onClose();
    await postpone({ item: editing, ...occurrence }, to);
  }

  // The recurrence's next scheduled date after this occurrence ("다음 일정").
  const nextTarget = useMemo(() => {
    if (!editing || !occurrence || editing.recurrence === "none") return null;
    return nextOccurrence(editing, index, addDays(occurrence.date, 1));
  }, [editing, occurrence, index]);

  const tomorrowTarget = addDays(
    occurrence && occurrence.date > today ? occurrence.date : today,
    1,
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? (form.kind === "todo" ? "할 일 편집" : "습관 편집") : "새로 만들기"}
      footer={
        <div className="flex items-center gap-2">
          {editing && (
            <button type="button" className={btn.danger} onClick={handleDelete}>
              <IconTrash width={16} height={16} /> 삭제
            </button>
          )}
          <div className="ml-auto flex gap-2">
            <button type="button" className={btn.ghost} onClick={onClose}>
              취소
            </button>
            <button type="button" className={btn.primary} disabled={!canSave} onClick={handleSave}>
              저장
            </button>
          </div>
        </div>
      }
    >
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSave();
        }}
      >
        {parent && (
          <button
            type="button"
            onClick={() => openItem({ item: parent })}
            className="flex w-full items-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2 text-left text-[0.8125rem] text-muted"
          >
            <span className="shrink-0">상위 할 일</span>
            <span className="min-w-0 truncate font-semibold text-fg">{parent.title}</span>
            <IconArrowRight width={13} height={13} className="ml-auto shrink-0" />
          </button>
        )}

        {!editing && !parent && (
          <Segmented
            className="w-full"
            value={form.kind}
            onChange={(k) => {
              setForm((f) => ({
                ...f,
                kind: k,
                recurrence: recurrenceTouched ? f.recurrence : k === "habit" ? "interval" : "none",
                recur_interval: recurrenceTouched ? f.recur_interval : k === "habit" ? 1 : null,
              }));
            }}
            options={[
              { value: "todo", label: "할 일 (Todo)" },
              { value: "habit", label: "습관 (Habit)" },
            ]}
          />
        )}

        <input
          autoFocus={!editing}
          className="w-full border-0 border-b border-line bg-transparent px-1 py-2 text-lg font-semibold outline-none placeholder:text-muted/60 focus:border-accent"
          placeholder={form.kind === "todo" ? "무엇을 해야 하나요?" : "어떤 습관을 만들까요?"}
          value={form.title}
          onChange={(e) => set("title", e.target.value)}
        />
        {!editing && (
          <TitleMatches
            title={form.title}
            items={data.items}
            index={index}
            onOpen={(it) => {
              if (form.title.trim() && !window.confirm(`작성 중인 내용은 저장되지 않아요. '${it.title}'을(를) 열까요?`)) return;
              openItem({ item: it });
            }}
          />
        )}

        <Field label="목표">
          {parent ? (
            <p className="text-[0.8125rem] text-muted">
              {form.goal_ids.length
                ? `${form.goal_ids.map((g) => data.goals.find((x) => x.id === g)?.title).filter(Boolean).join(", ")} · `
                : ""}
              상위 할 일의 목표를 따라가요
            </p>
          ) : data.goals.some((g) => !g.archived || form.goal_ids.includes(g.id)) ? (
            <GoalMultiSelect
              goals={data.goals.filter((g) => !g.archived || form.goal_ids.includes(g.id))}
              value={form.goal_ids}
              onChange={(ids) => set("goal_ids", ids)}
            />
          ) : (
            <p className="text-xs text-muted">목표 탭에서 목표를 만들면 여기서 연결할 수 있어요.</p>
          )}
        </Field>

        {form.kind === "todo" && (
        <Field label="우선순위">
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="우선순위">
            {PRIORITY_ORDER.map((p) => {
              const meta = PRIORITIES[p];
              const on = form.priority === p;
              return (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => set("priority", on ? null : p)}
                  className={cx(
                    "flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[0.8125rem] font-semibold ring-1 transition",
                    on ? "text-white ring-transparent" : "bg-surface ring-line hover:ring-fg/30",
                  )}
                  style={on ? { background: meta.color } : undefined}
                >
                  {!on && <span className="h-2 w-2 rounded-full" style={{ background: meta.color }} />}
                  {meta.label}
                </button>
              );
            })}
          </div>
        </Field>
        )}

        <Field
          label={form.recurrence === "none" ? "날짜" : "시작일"}
          right={
            form.kind === "todo" && (
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-[var(--accent)]"
                  checked={form.no_date}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      no_date: e.target.checked,
                      // An undated todo can't repeat; picking a date again starts from today.
                      recurrence: e.target.checked ? "none" : f.recurrence,
                      date: e.target.checked ? f.date : f.no_date ? today : f.date,
                    }))
                  }
                />
                날짜 없음
              </label>
            )
          }
        >
          {form.no_date ? (
            <p className="rounded-xl border border-dashed border-line px-3 py-2 text-sm text-muted">
              언젠가 할 일 · 완료하면 그날 날짜로 기록돼요
            </p>
          ) : (
            form.kind === "todo" && form.recurrence === "none" ? (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="시작일"
                  className={cx(inputCls, "min-w-0 flex-1")}
                  value={form.date}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!v) return;
                    // Moving the start keeps the length of a multi-day todo.
                    setForm((f) => ({
                      ...f,
                      date: v,
                      end_date: f.end_date && f.end_date > f.date ? addDays(v, diffDays(f.end_date, f.date)) : null,
                    }));
                  }}
                />
                <span className="text-muted">~</span>
                <input
                  type="date"
                  aria-label="종료일"
                  min={form.date}
                  className={cx(inputCls, "min-w-0 flex-1", !multiDay && "text-muted")}
                  value={multiDay ? (form.end_date ?? "") : form.date}
                  onChange={(e) => set("end_date", e.target.value && e.target.value > form.date ? e.target.value : null)}
                />
              </div>
            ) : (
              <input
                type="date"
                className={inputCls}
                value={form.date}
                onChange={(e) => e.target.value && set("date", e.target.value)}
              />
            )
          )}
        </Field>

        {!form.no_date && (<>
        {/* Recurrence */}
        <div className="space-y-2.5 rounded-2xl bg-surface-2/60 p-3.5">
          <div className="flex items-center gap-2 text-sm font-medium">
            <IconRepeat width={17} height={17} className="text-muted" /> 반복
          </div>
          <div className="flex flex-wrap gap-1.5">
            {RECURRENCE_CHIPS.map(({ value, label }) => {
              const active = value === "periodic" ? periodic : form.recurrence === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => !active && selectRecurrence(value === "periodic" ? "interval" : value)}
                  className={cx(
                    "rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition",
                    active ? "bg-accent text-white ring-accent" : "bg-surface text-muted ring-line hover:text-fg",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {limits && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input
                type="number"
                inputMode="numeric"
                aria-label="반복 간격"
                min={limits.min}
                max={limits.max}
                className={cx(inputCls, "!w-20 shrink-0 py-1.5 text-center")}
                value={form.recur_interval ?? ""}
                onChange={(e) => set("recur_interval", e.target.value === "" ? null : Number(e.target.value))}
              />
              <Segmented
                size="sm"
                value={form.recurrence}
                onChange={(r) => selectRecurrence(r)}
                options={PERIODIC.map((r) => ({ value: r, label: UNIT_LABELS[r] }))}
              />
              <span className="whitespace-nowrap text-muted">마다</span>
            </div>
          )}
          {intervalError && <p className="text-xs text-red-500">{intervalError}</p>}
          {(form.recurrence === "custom" || form.recurrence === "weeks") && (
            <div className="flex gap-1.5">
              {WEEK_ORDER.map((d) => {
                const on = form.recur_days.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() =>
                      set(
                        "recur_days",
                        on ? form.recur_days.filter((x) => x !== d) : [...form.recur_days, d],
                      )
                    }
                    className={cx(
                      "grid h-9 w-9 place-items-center rounded-full text-xs font-semibold ring-1 transition",
                      on ? "bg-accent text-white ring-accent" : "bg-surface ring-line",
                      d === 0 && !on && "text-red-500",
                      d === 6 && !on && "text-blue-500",
                    )}
                  >
                    {WEEKDAYS_KO[d]}
                  </button>
                );
              })}
            </div>
          )}
          {customError && <p className="text-xs text-red-500">{customError}</p>}
          {form.recurrence === "months" && (
            <div className="flex flex-wrap gap-1.5">
              {modes.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={monthMode === m}
                  onClick={() => set("recur_month_mode", m)}
                  className={cx(
                    "rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap ring-1 transition",
                    monthMode === m ? "bg-fg text-bg ring-fg" : "bg-surface text-muted ring-line hover:text-fg",
                  )}
                >
                  {monthModeText(form.date, m)}
                </button>
              ))}
              <span className="self-center text-[0.6875rem] text-muted">시작일 기준</span>
            </div>
          )}
          {form.recurrence !== "none" && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs text-muted">종료일 설정</span>
              <div className="flex items-center gap-2">
                {endDateOn && (
                  <input
                    type="date"
                    className={cx(inputCls, "w-auto py-1")}
                    min={form.date}
                    value={form.end_date ?? ""}
                    onChange={(e) => set("end_date", e.target.value || null)}
                  />
                )}
                <Switch
                  checked={endDateOn}
                  label="종료일"
                  onChange={(v) => {
                    setEndDateOn(v);
                    if (v && !form.end_date) set("end_date", addDays(form.date, 30));
                  }}
                />
              </div>
            </div>
          )}
          {form.recurrence !== "none" && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted">공휴일 제외</span>
              <Switch
                checked={Boolean(form.skip_holidays)}
                label="공휴일 제외"
                onChange={(v) => set("skip_holidays", v)}
              />
            </div>
          )}
        </div>
        </>)}

        {/* Target count */}
        <div className="space-y-2.5 rounded-2xl bg-surface-2/60 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium">
              <IconCheck width={17} height={17} className="text-muted" /> 시행 횟수
            </div>
            <Switch
              checked={countOn}
              label="시행 횟수"
              onChange={(v) => {
                setCountOn(v);
                if (v && !form.target_count) set("target_count", Math.max(2, reminders.length));
              }}
            />
          </div>
          {countOn && (
            <div className="flex items-center gap-2 text-sm">
              <select
                aria-label="목표 기간"
                className={cx(inputCls, "!w-auto shrink-0 py-1.5")}
                value={form.target_period ?? "day"}
                onChange={(e) => {
                  const v = e.target.value as TargetPeriod;
                  setForm((f) => ({
                    ...f,
                    target_period: v === "day" ? null : v,
                    // "하루에 1번" is just a plain check, so per-day check-in targets start at 2.
                    target_count:
                      v === "day" && !f.target_unit && (f.target_count ?? 0) < 2 ? 2 : f.target_count,
                  }));
                }}
              >
                {(Object.keys(PERIOD_LABELS) as TargetPeriod[]).map((p) => (
                  <option key={p} value={p}>
                    {PERIOD_LABELS[p]}
                  </option>
                ))}
              </select>
              <input
                type="number"
                inputMode="numeric"
                aria-label="시행 횟수"
                min={minCount}
                max={maxCount}
                className={cx(inputCls, "!w-16 shrink-0 py-1.5 text-center")}
                value={form.target_count ?? ""}
                onChange={(e) => set("target_count", e.target.value === "" ? null : Number(e.target.value))}
              />
              <select
                aria-label="단위"
                className={cx(inputCls, "!w-auto shrink-0 py-1.5")}
                value={unit}
                onChange={(e) => {
                  const v = e.target.value as TargetUnit;
                  setForm((f) => ({
                    ...f,
                    target_unit: v === "count" ? null : v,
                    target_count:
                      v === "count" && !f.target_period && (f.target_count ?? 0) < 2
                        ? 2
                        : v === "minute" && unit === "hour" && f.target_count
                          ? f.target_count * 60
                          : v === "hour" && unit === "minute" && f.target_count
                            ? Math.max(1, Math.round(f.target_count / 60))
                            : f.target_count,
                  }));
                }}
              >
                {(Object.keys(AMOUNT_UNITS) as TargetUnit[]).map((u) => (
                  <option key={u} value={u}>
                    {AMOUNT_UNITS[u]}
                  </option>
                ))}
              </select>
              <span className="whitespace-nowrap text-muted">채우면 완료</span>
            </div>
          )}
          {countError && <p className="text-xs text-red-500">{countError}</p>}
        </div>

        {!form.no_date && (<>
        {/* Time span */}
        <div className="space-y-2.5 rounded-2xl bg-surface-2/60 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium">
              <IconClock width={17} height={17} className="text-muted" /> 시작 및 종료 시간
              <span className="text-xs font-normal text-muted">캘린더에 블록됩니다</span>
            </div>
            <Switch
              checked={timeOn}
              label="시작 및 종료 시간"
              onChange={(v) => {
                setTimeOn(v);
                if (v && !form.start_time) {
                  setForm((f) => ({ ...f, start_time: "09:00", end_time: "10:00" }));
                }
              }}
            />
          </div>
          {timeOn && (
            <div className="flex items-center gap-2">
              <TimeField
                label="시작 시간"
                className={timeBoxCls}
                value={form.start_time}
                onChange={(v) => {
                  setForm((f) => {
                    // Keep the duration when moving the start time.
                    const oldS = timeToMinutes(f.start_time);
                    const oldE = timeToMinutes(f.end_time);
                    const newS = timeToMinutes(v);
                    const end =
                      oldS !== null && oldE !== null && newS !== null
                        ? minutesToTime(Math.min(newS + (oldE - oldS), 23 * 60 + 59))
                        : f.end_time;
                    return { ...f, start_time: v, end_time: end };
                  });
                }}
              />
              <span className="text-muted">~</span>
              <TimeField
                label="종료 시간"
                className={timeBoxCls}
                value={form.end_time}
                onChange={(v) => set("end_time", v)}
              />
            </div>
          )}
          {timeError && <p className="text-xs text-red-500">{timeError}</p>}
        </div>

        {/* Reminder */}
        <div className="space-y-2.5 rounded-2xl bg-surface-2/60 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium">
              <IconBell width={17} height={17} className="text-muted" /> 알림
              {!reminderOn && timeOn && form.start_time && (
                <span className="text-xs font-normal text-muted">끄면 시작 시간에 알려요</span>
              )}
            </div>
            <Switch
              checked={reminderOn}
              label="알림"
              onChange={(v) => {
                setReminderOn(v);
                if (v) {
                  void ensureNotificationPermission();
                  if (reminders.length === 0) setReminders([form.start_time ?? "09:00"]);
                }
              }}
            />
          </div>
          {reminderOn && (
            <div className="grid grid-cols-3 gap-1.5">
              {reminders.map((t, i) => (
                <div
                  key={i}
                  className="relative rounded-lg border border-line bg-surface focus-within:border-accent"
                >
                  <TimeField
                    compact
                    label={`알림 시간 ${i + 1}`}
                    value={t || null}
                    onChange={(v) => setReminders((r) => r.map((x, j) => (j === i ? (v ?? "") : x)))}
                  />
                  {reminders.length > 1 && (
                    <button
                      type="button"
                      aria-label="이 알림 삭제"
                      className="absolute top-1/2 right-0.5 z-10 -translate-y-1/2 rounded-full p-0.5 text-muted hover:text-red-500"
                      onClick={() => setReminders((r) => r.filter((_, j) => j !== i))}
                    >
                      <IconX width={12} height={12} />
                    </button>
                  )}
                </div>
              ))}
              {reminders.length < 12 && (
                <button
                  type="button"
                  aria-label="알림 시간 추가"
                  className="inline-flex items-center justify-center gap-0.5 rounded-lg border border-dashed border-line py-1.5 text-xs font-medium text-accent hover:bg-accent-soft"
                  onClick={() =>
                    setReminders((r) => {
                      // Suggest one hour after the latest reminder.
                      const last = timeToMinutes(normTimes(r).at(-1) ?? null);
                      return [...r, last === null ? "09:00" : minutesToTime(Math.min(last + 60, 23 * 60 + 59))];
                    })
                  }
                >
                  <IconPlus width={13} height={13} /> 추가
                </button>
              )}
            </div>
          )}
        </div>
        </>)}

        {/* Several-times item: undo one check-in, or give up the whole day. */}
        {editing && occurrence && targetOf(editing) > 1 && !isTimeTarget(editing) && (() => {
          const n = dayCountOf(index, editing, occurrence.date);
          const isFailed = index.failed.has(`${editing.id}|${occurrence.date}`);
          const isDone = index.done.has(`${editing.id}|${occurrence.date}`);
          if (n === 0 && (isFailed || isDone)) return null;
          return (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface-2/60 px-3.5 py-2.5 text-sm">
              <span className="min-w-0 truncate text-muted">
                {formatKoreanDate(occurrence.date)} 기록 {n}회{isFailed && <span className="font-semibold text-red-500"> · 실패</span>}
              </span>
              <div className="flex shrink-0 gap-1.5">
                {n > 0 && (
                  <button
                    type="button"
                    className={cx(btn.outline, "px-3 py-1 text-xs")}
                    onClick={() => {
                      void setCount(editing.id, occurrence.date, n - 1);
                      toast({ kind: "info", title: "1회 취소했어요", body: editing.title });
                    }}
                  >
                    1회 취소
                  </button>
                )}
                {!isFailed && !isDone && (
                  <button
                    type="button"
                    className={cx(btn.outline, "px-3 py-1 text-xs text-red-500")}
                    onClick={() => {
                      void failDay(editing.id, occurrence.date);
                      toast({ kind: "info", title: "오늘은 실패로 기록했어요", body: editing.title });
                    }}
                  >
                    실패로 처리
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* Postpone */}
        {editing && occurrence && !form.no_date && (
          <div className="space-y-2.5 rounded-2xl bg-surface-2/60 p-3.5">
            <div className="flex items-center gap-2 text-sm font-medium">
              <IconArrowRight width={17} height={17} className="text-muted" /> 이동
            </div>
            <div className={cx("grid gap-1.5", occurrence.date !== today ? "grid-cols-3" : "grid-cols-2")}>
              {/* Another day's occurrence can be brought to today (done early, or caught up). */}
              {occurrence.date !== today && (
                <button
                  type="button"
                  className={cx(btn.outline, "justify-center px-2 whitespace-nowrap")}
                  onClick={() => handlePostpone(today)}
                >
                  오늘
                </button>
              )}
              {/* A one-off todo's "next" is the following day. */}
              <button
                type="button"
                className={cx(btn.outline, "justify-center px-2 whitespace-nowrap")}
                disabled={editing.recurrence !== "none" && !nextTarget}
                title={nextTarget ? formatKoreanDate(nextTarget) : undefined}
                onClick={() =>
                  editing.recurrence === "none"
                    ? handlePostpone(tomorrowTarget)
                    : nextTarget && handlePostpone(nextTarget)
                }
              >
                다음 일정
              </button>
              <button
                type="button"
                aria-expanded={pickDateOn}
                className={cx(btn.outline, "justify-center px-2 whitespace-nowrap", pickDateOn && "border-accent bg-accent-soft text-accent")}
                onClick={() => setPickDateOn((v) => !v)}
              >
                날짜 선택
              </button>
            </div>
            {nextTarget && editing.recurrence !== "none" && (
              <p className="text-xs text-muted">다음 일정: {formatKoreanDate(nextTarget)}</p>
            )}
            {pickDateOn && (
              <input
                type="date"
                aria-label="옮길 날짜"
                className={cx(inputCls, "py-1.5")}
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
              />
            )}
          </div>
        )}

        {form.kind === "todo" && !parent && (
          <ChildList
            items={children}
            index={index}
            onAdd={(title) =>
              setDrafts((d) => [
                ...d,
                {
                  ...init,
                  id: crypto.randomUUID(),
                  kind: "todo",
                  title,
                  note: null,
                  date: form.no_date ? today : form.date,
                  no_date: form.no_date,
                  recurrence: "none",
                  recur_days: [],
                  recur_interval: null,
                  recur_month_mode: null,
                  target_count: null,
                  target_period: null,
                  target_unit: null,
                  priority: null,
                  end_date: null,
                  start_time: null,
                  end_time: null,
                  reminder_time: null,
                  reminder_times: [],
                  ...withGoals(form.goal_ids),
                  parent_id: form.id,
                },
              ])
            }
            onOpen={(c) => void openChild(c)}
            onRemove={async (c) => {
              if (drafts.some((d) => d.id === c.id)) return setDrafts((d) => d.filter((x) => x.id !== c.id));
              if (!window.confirm(`'${c.title}'을(를) 삭제할까요?`)) return;
              await removeItem(c.id);
            }}
          />
        )}

        <Field label="메모">
          <textarea
            className={cx(inputCls, "min-h-[72px] resize-y")}
            placeholder="메모 (선택)"
            value={form.note ?? ""}
            onChange={(e) => set("note", e.target.value)}
          />
          {findLinks(form.note).length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {findLinks(form.note).map((url) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent"
                >
                  <IconLink width={12} height={12} className="shrink-0" />
                  <span className="truncate">{linkLabel(url)}</span>
                  <span className="shrink-0">↗</span>
                </a>
              ))}
            </div>
          )}
        </Field>

        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

function ChildList({
  items,
  index,
  onAdd,
  onOpen,
  onRemove,
}: {
  items: Item[];
  index: DataIndex;
  onAdd: (title: string) => void;
  onOpen: (item: Item) => void;
  onRemove: (item: Item) => void;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const title = draft.trim().slice(0, 300);
    if (!title) return;
    onAdd(title);
    setDraft("");
  };
  return (
    <Field label="세부 할 일">
      <div className="space-y-1">
        {items.map((c) => {
          const done = c.recurrence === "none" && index.done.has(`${c.id}|${c.date}`);
          return (
            <div key={c.id} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onOpen(c)}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-left"
              >
                <span
                  className="grid h-4 w-4 shrink-0 place-items-center rounded-full"
                  style={done ? { background: "var(--accent)" } : { boxShadow: "inset 0 0 0 1.5px var(--color-line)" }}
                >
                  {done && <IconCheck width={10} height={10} strokeWidth={3.5} className="text-white" />}
                </span>
                <span className={cx("min-w-0 truncate text-[0.875rem]", done && "text-muted line-through")}>{c.title}</span>
                <span className="ml-auto shrink-0 text-[0.7188rem] text-muted">
                  {c.no_date ? "날짜 없음" : relativeLabel(c.date)}
                  {c.start_time ? ` · ${c.start_time}` : ""}
                </span>
                <IconArrowRight width={12} height={12} className="shrink-0 text-muted" />
              </button>
              <button
                type="button"
                aria-label={`${c.title} 삭제`}
                onClick={() => onRemove(c)}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2"
              >
                <IconX width={14} height={14} />
              </button>
            </div>
          );
        })}
        <div className="flex items-center gap-1">
          <input
            className={cx(inputCls, "py-2")}
            placeholder="세부 할 일 추가"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                add();
              }
            }}
          />
          <button
            type="button"
            aria-label="세부 할 일 추가"
            onClick={add}
            disabled={!draft.trim()}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-accent hover:bg-surface-2 disabled:opacity-30"
          >
            <IconPlus width={16} height={16} />
          </button>
        </div>
      </div>
    </Field>
  );
}

/** While typing a new title, shows existing items with a similar name so duplicates are noticed. */
function TitleMatches({
  title,
  items,
  index,
  onOpen,
}: {
  title: string;
  items: Item[];
  index: DataIndex;
  onOpen: (item: Item) => void;
}) {
  const today = todayKey();
  const q = title.trim().toLowerCase().replace(/\s+/g, " ");
  const matches = useMemo(() => {
    const squash = (t: string) => t.toLowerCase().replace(/\s+/g, "");
    const qs = squash(q);
    // One letter matches too much; start suggesting from two (Korean or English alike).
    if ([...qs].length < 2) return [];
    return items
      .filter((i) => squash(i.title).includes(qs))
      .map((i) => ({
        item: i,
        exact: squash(i.title) === qs,
        finished: (i.recurrence === "none" && index.done.has(`${i.id}|${i.date}`)) || Boolean(i.recurrence !== "none" && i.end_date && i.end_date < today),
      }))
      .sort((a, b) => Number(b.exact) - Number(a.exact) || Number(a.finished) - Number(b.finished) || a.item.title.length - b.item.title.length);
  }, [items, index, q, today]);
  if (matches.length === 0) return null;
  const shown = matches.slice(0, 4);
  return (
    <div className="-mt-3 overflow-hidden rounded-xl bg-surface-2">
      <div className={cx("px-3 pt-2 text-[0.7188rem] font-semibold", matches[0].exact ? "text-orange-500" : "text-muted")}>
        {matches[0].exact ? "같은 이름이 이미 있어요" : `비슷한 항목 ${matches.length}개`}
      </div>
      <ul className="py-1">
        {shown.map(({ item, finished }) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onOpen(item)}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[0.8438rem] hover:bg-surface"
            >
              <span
                className="shrink-0 rounded-md px-1.5 py-px text-[0.6875rem] font-semibold"
                style={{ background: `${KIND_COLOR[item.kind]}1a`, color: KIND_COLOR[item.kind] }}
              >
                {item.kind === "todo" ? "할일" : "습관"}
              </span>
              <span className={cx("min-w-0 truncate", finished && "text-muted line-through")}>{item.title}</span>
              <span className="ml-auto shrink-0 text-[0.6875rem] text-muted">
                {finished
                  ? item.recurrence === "none" ? "완료" : "종료"
                  : item.no_date ? "날짜 없음" : item.recurrence !== "none" ? recurrenceText(item) : relativeLabel(item.date)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {matches.length > shown.length && (
        <div className="px-3 pb-2 text-[0.6875rem] text-muted">외 {matches.length - shown.length}개</div>
      )}
    </div>
  );
}
