"use client";

import { useMemo, useState } from "react";
import type { Goal, GoalMetric, Item, ItemKind, Milestone } from "@/lib/types";
import { todayKey } from "@/lib/date";
import { recurrenceText } from "@/lib/recurrence";
import { useData } from "./providers/DataProvider";
import { useToast } from "./providers/ToastProvider";
import { Field, GOAL_COLORS, GoalDot, KIND_COLOR, Modal, Segmented, Switch, btn, cx, inputCls } from "./ui";
import { IconCheck, IconPlus, IconTrash, IconX } from "./icons";

export function GoalModal({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const { saveGoal, removeGoal, setGoalItems, data, index } = useData();
  const toast = useToast();
  const [form, setForm] = useState<Goal>(
    goal ?? {
      id: crypto.randomUUID(),
      title: "",
      description: null,
      color: GOAL_COLORS[data.goals.length % GOAL_COLORS.length],
      target_date: null,
      archived: false,
    },
  );
  const [hasTarget, setHasTarget] = useState(Boolean(form.target_date));
  // 결과 지표, edited as text so half-typed numbers ("18.") survive.
  const m0 = form.metric;
  const [hasMetric, setHasMetric] = useState(Boolean(m0));
  const [metric, setMetric] = useState({
    label: m0?.label ?? "",
    unit: m0?.unit ?? "",
    start: m0 ? String(m0.start) : "",
    target: m0 ? String(m0.target) : "",
    current: m0?.current != null ? String(m0.current) : "",
  });
  const [milestones, setMilestones] = useState<(Omit<Milestone, "value"> & { value: string })[]>(
    (form.milestones ?? []).map((ms) => ({ ...ms, value: ms.value != null ? String(ms.value) : "" })),
  );
  const initialIds = useMemo(
    () => (goal ? data.items.filter((i) => i.goal_ids.includes(goal.id)).map((i) => i.id) : []),
    // Only the links at the moment the editor opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const linked = initialIds.length;
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initialIds));

  const num = (s: string) => (s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : null);

  function builtMetric(): GoalMetric | null {
    const start = num(metric.start);
    const target = num(metric.target);
    if (!hasMetric || !metric.label.trim() || start === null || target === null) return null;
    const current = num(metric.current);
    const changed = current !== (m0?.current ?? null);
    return {
      label: metric.label.trim(),
      unit: metric.unit.trim(),
      start,
      target,
      current,
      updated: changed ? todayKey() : (m0?.updated ?? null),
    };
  }

  async function save() {
    if (!form.title.trim()) return;
    const g: Goal = {
      ...form,
      title: form.title.trim(),
      description: form.description?.trim() || null,
      target_date: hasTarget ? form.target_date : null,
      metric: builtMetric(),
      milestones: milestones
        .filter((ms) => ms.title.trim() && ms.due)
        .map((ms) => ({ ...ms, title: ms.title.trim(), value: num(ms.value) }))
        .sort((a, b) => a.due.localeCompare(b.due)),
    };
    onClose();
    await saveGoal(g);
    const before = new Set(initialIds);
    if (selected.size !== before.size || [...selected].some((id) => !before.has(id))) {
      await setGoalItems(g.id, [...selected]);
    }
    toast({
      kind: "info",
      title: goal ? "목표를 수정했어요" : "목표를 추가했어요",
      body: selected.size ? `${g.title} · 할 일·습관 ${selected.size}개 연결` : g.title,
    });
  }

  async function remove() {
    if (!goal) return;
    const msg =
      linked > 0
        ? `'${goal.title}' 목표를 삭제할까요?\n연결된 ${linked}개 항목에서 이 목표만 빠지고, 항목은 그대로 남아요.`
        : `'${goal.title}' 목표를 삭제할까요?`;
    if (!window.confirm(msg)) return;
    onClose();
    await removeGoal(goal.id);
    toast({ kind: "info", title: "목표를 삭제했어요" });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={goal ? "목표 편집" : "새 목표"}
      footer={
        <div className="flex items-center gap-2">
          {goal && (
            <button type="button" className={btn.danger} onClick={remove}>
              <IconTrash width={16} height={16} /> 삭제
            </button>
          )}
          <div className="ml-auto flex gap-2">
            <button type="button" className={btn.ghost} onClick={onClose}>
              취소
            </button>
            <button
              type="button"
              className={btn.primary}
              disabled={!form.title.trim()}
              onClick={save}
            >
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
          void save();
        }}
      >
        <div className="flex items-center gap-3">
          <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: form.color }} />
          <input
            autoFocus={!goal}
            className="w-full border-0 border-b border-line bg-transparent px-1 py-2 text-lg font-semibold outline-none placeholder:text-muted/60 focus:border-accent"
            placeholder="목표 이름 (예: 건강한 몸 만들기)"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </div>

        <Field label="색상 태그">
          <div className="flex flex-wrap gap-2">
            {GOAL_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`색상 ${c}`}
                onClick={() => setForm({ ...form, color: c })}
                className={cx(
                  "grid h-8 w-8 place-items-center rounded-full transition-transform hover:scale-110",
                  form.color === c && "ring-2 ring-offset-2 ring-offset-surface",
                )}
                style={{ background: c, ["--tw-ring-color" as string]: c }}
              >
                {form.color === c && <IconCheck width={16} height={16} stroke="white" strokeWidth={3} />}
              </button>
            ))}
          </div>
        </Field>

        <Field label="설명">
          <textarea
            className={cx(inputCls, "min-h-[72px] resize-y")}
            placeholder="이 목표가 왜 중요한가요? (선택)"
            value={form.description ?? ""}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </Field>

        <div className="flex items-center justify-between rounded-2xl bg-surface-2/60 p-3.5">
          <span className="text-sm font-medium">목표일</span>
          <div className="flex items-center gap-2">
            {hasTarget && (
              <input
                type="date"
                className={cx(inputCls, "w-auto py-1")}
                value={form.target_date ?? ""}
                onChange={(e) => setForm({ ...form, target_date: e.target.value || null })}
              />
            )}
            <Switch checked={hasTarget} label="목표일" onChange={setHasTarget} />
          </div>
        </div>

        <div className="space-y-2.5 rounded-2xl bg-surface-2/60 p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">결과 지표</span>
            <Switch checked={hasMetric} label="결과 지표" onChange={setHasMetric} />
          </div>
          {hasMetric && (
            <div className="grid grid-cols-[1fr_4.5rem] gap-2">
              <input
                className={cx(inputCls, "py-1.5 text-sm")}
                placeholder="지표 (예: 체지방, 지원 수)"
                value={metric.label}
                onChange={(e) => setMetric({ ...metric, label: e.target.value })}
              />
              <input
                className={cx(inputCls, "py-1.5 text-sm")}
                placeholder="단위"
                value={metric.unit}
                onChange={(e) => setMetric({ ...metric, unit: e.target.value })}
              />
              <div className="col-span-2 grid grid-cols-3 gap-2">
                {(
                  [
                    ["start", "시작"],
                    ["target", "목표"],
                    ["current", "지금"],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k} className="space-y-1">
                    <span className="block text-[11px] text-muted">{label}</span>
                    <input
                      inputMode="decimal"
                      className={cx(inputCls, "py-1.5 text-sm tabular-nums")}
                      value={metric[k]}
                      onChange={(e) => setMetric({ ...metric, [k]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-2.5 rounded-2xl bg-surface-2/60 p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">중간 목표</span>
            <button
              type="button"
              className={cx(btn.ghost, "px-2 py-1 text-xs")}
              onClick={() =>
                setMilestones((l) => [...l, { id: crypto.randomUUID(), title: "", due: "", value: "", done: false }])
              }
            >
              <IconPlus width={14} height={14} /> 추가
            </button>
          </div>
          {milestones.map((ms, n) => {
            const set = (patch: Partial<typeof ms>) => setMilestones((l) => l.map((x, i) => (i === n ? { ...x, ...patch } : x)));
            return (
              <div key={ms.id} className="space-y-1.5 rounded-xl bg-surface p-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={ms.done}
                    aria-label={`${ms.title || "중간 목표"} 달성`}
                    onClick={() => set({ done: !ms.done })}
                    className={cx("grid h-5 w-5 shrink-0 place-items-center rounded-md border-2", !ms.done && "border-line")}
                    style={ms.done ? { background: form.color, borderColor: form.color } : undefined}
                  >
                    {ms.done && <IconCheck width={12} height={12} stroke="white" strokeWidth={3} />}
                  </button>
                  <input
                    className={cx(
                      "min-w-0 flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-muted/60",
                      ms.done && "text-muted line-through",
                    )}
                    placeholder="예: 지원 10곳"
                    value={ms.title}
                    onChange={(e) => set({ title: e.target.value })}
                  />
                  <button
                    type="button"
                    aria-label="중간 목표 삭제"
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2"
                    onClick={() => setMilestones((l) => l.filter((_, i) => i !== n))}
                  >
                    <IconX width={14} height={14} />
                  </button>
                </div>
                <div className="flex items-center gap-2 pl-7">
                  <div className="min-w-0 flex-1">
                    <input
                      type="date"
                      aria-label="기한"
                      className={cx(inputCls, "py-1 text-sm")}
                      value={ms.due}
                      onChange={(e) => set({ due: e.target.value })}
                    />
                  </div>
                  {hasMetric && (
                    <div className="flex w-28 shrink-0 items-center gap-1">
                      <input
                        inputMode="decimal"
                        aria-label="지표 값"
                        className={cx(inputCls, "py-1 text-right text-sm tabular-nums")}
                        placeholder="값"
                        value={ms.value}
                        onChange={(e) => set({ value: e.target.value })}
                      />
                      <span className="shrink-0 text-xs text-muted">{metric.unit}</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <ItemPicker
          items={data.items}
          isDone={(i) => i.recurrence === "none" && index.done.has(`${i.id}|${i.date}`)}
          initial={initialIds}
          selected={selected}
          color={form.color}
          onToggle={(id) =>
            setSelected((s) => {
              const next = new Set(s);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            })
          }
          goalsById={new Map(data.goals.map((g) => [g.id, g]))}
          selfId={form.id}
        />

        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

type PickerTab = "all" | ItemKind;

/** Checklist of todos & habits to link to the goal. */
function ItemPicker({
  items,
  isDone,
  initial,
  selected,
  color,
  onToggle,
  goalsById,
  selfId,
}: {
  items: Item[];
  isDone: (i: Item) => boolean;
  initial: string[];
  selected: Set<string>;
  color: string;
  onToggle: (id: string) => void;
  goalsById: Map<string, Goal>;
  selfId: string;
}) {
  const [tab, setTab] = useState<PickerTab>("all");
  const [query, setQuery] = useState("");
  const today = todayKey();

  // Linked items first (as of opening), then habits, then todos by date. Order stays put while ticking.
  const ordered = useMemo(() => {
    const first = new Set(initial);
    return [...items].sort(
      (a, b) =>
        Number(first.has(b.id)) - Number(first.has(a.id)) ||
        (a.kind === b.kind ? 0 : a.kind === "habit" ? -1 : 1) ||
        a.date.localeCompare(b.date) ||
        a.title.localeCompare(b.title, "ko"),
    );
  }, [items, initial]);

  const finished = (i: Item) => isDone(i) || Boolean(i.end_date && i.end_date < today);
  const q = query.trim().toLowerCase();
  const matches = (i: Item) => (tab === "all" || i.kind === tab) && (!q || i.title.toLowerCase().includes(q));
  const visible = ordered.filter((i) => matches(i) && !finished(i));
  // Only this goal's own finished items (linked when the editor opened, or ticked since).
  const linkedAtOpen = new Set(initial);
  const finishedList = ordered.filter(
    (i) => matches(i) && finished(i) && (linkedAtOpen.has(i.id) || selected.has(i.id)),
  );

  const row = (i: Item) => {
    const on = selected.has(i.id);
    const others = i.goal_ids.filter((g) => g !== selfId).map((g) => goalsById.get(g)).filter((g) => g !== undefined);
    return (
      <li key={i.id}>
        <button
          type="button"
          role="checkbox"
          aria-checked={on}
          onClick={() => onToggle(i.id)}
          className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left hover:bg-surface"
        >
          <span
            className={cx(
              "grid h-5 w-5 shrink-0 place-items-center rounded-md border-2 transition-colors",
              !on && "border-line",
            )}
            style={on ? { background: color, borderColor: color } : undefined}
          >
            {on && <IconCheck width={12} height={12} stroke="white" strokeWidth={3} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className={cx("block truncate text-sm", finished(i) && "text-muted line-through")}>{i.title}</span>
            <span className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted">
              <span className="font-semibold" style={{ color: KIND_COLOR[i.kind] }}>
                {i.kind === "todo" ? "할 일" : "습관"}
              </span>
              <span>
                {i.recurrence !== "none"
                  ? recurrenceText(i)
                  : i.no_date && !isDone(i)
                    ? "날짜 없음"
                    : i.date.slice(5).replace("-", "/")}
              </span>
              {others.map((g) => (
                <span key={g.id} className="inline-flex items-center gap-1">
                  <GoalDot color={g.color} size={6} />
                  {g.title}
                </span>
              ))}
            </span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="space-y-2.5 rounded-2xl bg-surface-2/60 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">
          연결할 할 일 · 습관 <span className="text-muted">{selected.size}개</span>
        </span>
        <Segmented
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: "all", label: "전체" },
            { value: "todo", label: "할 일" },
            { value: "habit", label: "습관" },
          ]}
        />
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted">아직 할 일이나 습관이 없어요.</p>
      ) : (
        <>
          <input
            className={cx(inputCls, "py-1.5 text-sm")}
            placeholder="검색"
            aria-label="할 일 · 습관 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <ul className="max-h-72 space-y-0.5 overflow-y-auto">
            {visible.map(row)}
            {visible.length === 0 && <li className="px-2 py-3 text-xs text-muted">해당하는 항목이 없어요.</li>}
          </ul>
          {finishedList.length > 0 && (
            <div className="border-t border-line pt-2.5">
              <div className="mb-1 px-1 text-[13px] font-medium text-muted">
                완료된 항목 <span className="font-normal">{finishedList.length}개</span>
              </div>
              <ul className="max-h-60 space-y-0.5 overflow-y-auto">{finishedList.map(row)}</ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
