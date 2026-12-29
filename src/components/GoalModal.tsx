"use client";

import { useMemo, useState } from "react";
import type { Goal, GoalMetric, Item, ItemKind, MetricKind, Milestone } from "@/lib/types";
import { METRIC_KIND_LABEL, fmtNum, groupDigits, metricValue, parseNum } from "@/lib/goalPlan";
import { todayKey } from "@/lib/date";
import { recurrenceText } from "@/lib/recurrence";
import { useData } from "./providers/DataProvider";
import { useToast } from "./providers/ToastProvider";
import { GOAL_COLORS, GoalDot, KIND_COLOR, Modal, Segmented, Switch, btn, cx, inputCls } from "./ui";
import { IconCheck, IconChevronRight, IconPlus, IconTrash, IconX } from "./icons";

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
  // Metrics and milestones, edited as text so half-typed numbers ("18.") survive.
  type MetricDraft = Omit<GoalMetric, "start" | "target" | "current"> & { start: string; target: string; current: string };
  const [metrics, setMetrics] = useState<MetricDraft[]>(() =>
    (form.metrics ?? []).map((m) => ({
      ...m,
      start: groupDigits(String(m.start)),
      target: groupDigits(String(m.target)),
      current: m.current != null ? groupDigits(String(m.current)) : "",
    })),
  );
  // Checkpoints (stored as milestones): a 세부 목표 reaching a value by a date; older ones may be words by a date.
  const [milestones, setMilestones] = useState<(Omit<Milestone, "value"> & { value: string; text: boolean })[]>(() =>
    (form.milestones ?? []).map((ms) => {
      const only = (form.metrics ?? []).length === 1 ? form.metrics![0].id : null;
      const metric_id = ms.metric_id ?? (ms.value != null ? only : null);
      return { ...ms, metric_id, text: !metric_id, value: ms.value != null ? groupDigits(String(ms.value)) : "" };
    }),
  );
  const initialIds = useMemo(
    () => (goal ? data.items.filter((i) => i.goal_ids.includes(goal.id)).map((i) => i.id) : []),
    // Only the links at the moment the editor opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const linked = initialIds.length;
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initialIds));
  const [open, setOpen] = useState({ metrics: false, items: false });
  const toggle = (k: keyof typeof open) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const draftMetric = (ms: (typeof milestones)[number]) => (ms.text ? undefined : metrics.find((m) => m.id === ms.metric_id));
  const draftName = (ms: (typeof milestones)[number]) => {
    const m = draftMetric(ms);
    return m ? `${m.label} ${ms.value}${m.unit}` : ms.title.trim();
  };
  const draftReady = (ms: (typeof milestones)[number]) => (ms.text ? Boolean(ms.title.trim()) : Boolean(draftMetric(ms)) && parseNum(ms.value) !== null);
  const nextMilestone = milestones
    .filter((ms) => !ms.done && draftReady(ms))
    .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"))[0];

  const num = parseNum;

  function builtMetrics(): GoalMetric[] {
    const before = new Map((form.metrics ?? []).map((m) => [m.id, m]));
    return metrics
      .filter((m) => m.label.trim() && num(m.target) !== null)
      .map((m) => {
        const current = m.kind === "manual" ? num(m.current) : null;
        const old = before.get(m.id);
        return {
          ...m,
          label: m.label.trim(),
          unit: m.unit.trim(),
          // For counted kinds, `start` is a head start (e.g. apps already made before counting began).
          start: num(m.start) ?? 0,
          target: num(m.target)!,
          current,
          updated: current !== (old?.current ?? null) ? todayKey() : (old?.updated ?? null),
          // Only items still linked to this goal feed it.
          item_ids: m.kind === "manual" ? [] : m.item_ids.filter((id) => selected.has(id)),
          // 직접 입력: the day the 시작 value was measured (optional); counted kinds: where counting starts.
          since: m.kind === "manual" ? (m.since ?? null) : (m.since ?? todayKey()),
        };
      });
  }

  async function save() {
    if (!form.title.trim()) return;
    const g: Goal = {
      ...form,
      title: form.title.trim(),
      description: form.description?.trim() || null,
      target_date: hasTarget ? form.target_date : null,
      metrics: builtMetrics(),
      milestones: milestones
        .filter((ms) => ms.due && draftReady(ms))
        .map(({ text, ...ms }) =>
          text
            ? { ...ms, title: ms.title.trim(), value: null, metric_id: null }
            : { ...ms, title: draftName({ ...ms, text }), value: num(ms.value), metric_id: ms.metric_id ?? null },
        )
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

        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 py-1" role="radiogroup" aria-label="색상 태그">
            {GOAL_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`색상 ${c}`}
                onClick={() => setForm({ ...form, color: c })}
                className={cx(
                  "grid h-7 w-7 shrink-0 place-items-center rounded-full transition-transform hover:scale-110",
                  form.color === c && "ring-2 ring-offset-2 ring-offset-surface",
                )}
                style={{ background: c, ["--tw-ring-color" as string]: c }}
              >
                {form.color === c && <IconCheck width={14} height={14} stroke="white" strokeWidth={3} />}
              </button>
            ))}
        </div>

        <textarea
          rows={1}
          aria-label="설명"
          className={cx(inputCls, "field-sizing-content min-h-0 resize-none")}
          placeholder="설명 · 이 목표가 왜 중요한가요? (선택)"
          value={form.description ?? ""}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />

        <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface-2/60 px-3.5 py-2.5">
          <span className="shrink-0 text-sm font-medium whitespace-nowrap">목표일</span>
          <div className="flex min-w-0 items-center gap-2">
            {hasTarget && (
              <input
                type="date"
                className={cx(inputCls, "w-auto min-w-0 py-1 text-sm")}
                value={form.target_date ?? ""}
                onChange={(e) => setForm({ ...form, target_date: e.target.value || null })}
              />
            )}
            <Switch checked={hasTarget} label="목표일" onChange={setHasTarget} />
          </div>
        </div>

        <div className="space-y-2.5 rounded-2xl bg-surface-2/60 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <SectionHead
              open={open.metrics}
              onClick={() => toggle("metrics")}
              title="세부 목표"
              count={metrics.length}
              summary={
                nextMilestone
                  ? `다음: ${nextMilestone.due ? `${Number(nextMilestone.due.slice(5, 7))}/${Number(nextMilestone.due.slice(8))} ` : ""}${draftName(nextMilestone)}`
                  : metrics.map((m) => m.label.trim()).filter(Boolean).join(", ")
              }
            />
            <button
              type="button"
              className={cx(btn.ghost, "shrink-0 px-2 py-1 text-xs")}
              onClick={() => {
                setOpen((o) => ({ ...o, metrics: true }));
                setMetrics((l) => [
                  ...l,
                  {
                    id: crypto.randomUUID(),
                    label: "",
                    unit: "",
                    kind: "count",
                    start: "0",
                    target: "",
                    current: "",
                    updated: null,
                    item_ids: [],
                    since: todayKey(),
                  },
                ]);
              }}
            >
              <IconPlus width={14} height={14} /> 추가
            </button>
          </div>
          {open.metrics && metrics.map((m, n) => {
            const set = (patch: Partial<MetricDraft>) => setMetrics((l) => l.map((x, i) => (i === n ? { ...x, ...patch } : x)));
            const linkedItems = data.items.filter((i) => selected.has(i.id));
            return (
              <div key={m.id} className="space-y-2 rounded-xl bg-surface p-2.5">
                <div className="flex items-center gap-2">
                  <input
                    className="min-w-0 flex-1 bg-transparent py-1 text-sm font-medium outline-none placeholder:text-muted/60"
                    placeholder="세부 목표 이름 (예: Blog, 체지방)"
                    value={m.label}
                    onChange={(e) => set({ label: e.target.value })}
                  />
                  <button
                    type="button"
                    aria-label="세부 목표 삭제"
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2"
                    onClick={() => {
                      setMetrics((l) => l.filter((_, i) => i !== n));
                      setMilestones((l) => l.filter((x) => x.text || x.metric_id !== m.id));
                    }}
                  >
                    <IconX width={14} height={14} />
                  </button>
                </div>
                <Segmented<MetricKind>
                  size="sm"
                  value={m.kind}
                  onChange={(kind) => set({ kind })}
                  options={(["count", "weeks", "manual"] as const).map((k) => ({ value: k, label: METRIC_KIND_LABEL[k] }))}
                />
                {/* The same boxes for every kind; ones a kind doesn't use are greyed out. */}
                <div className="grid grid-cols-4 gap-2">
                  <NumBox label="시작" value={m.start} onChange={(v) => set({ start: v })} />
                  <NumBox label="목표" value={m.target} onChange={(v) => set({ target: v })} />
                  <NumBox
                    label="지금"
                    value={(() => {
                  if (m.kind === "manual") return m.current;
                  const v = metricValue(
                    { ...m, start: num(m.start) ?? 0, target: num(m.target) ?? 0, current: null, item_ids: m.item_ids.filter((id) => selected.has(id)) },
                    data,
                    index,
                    todayKey(),
                  );
                  return v == null ? "–" : fmtNum(v);
                })()}
                    onChange={(v) => set({ current: v })}
                    disabled={m.kind !== "manual"}
                  />
                  <label className="min-w-0 space-y-1">
                    <span className="block text-[0.6875rem] text-muted">단위</span>
                    <input className={cx(inputCls, "px-2 py-1.5 text-sm")} placeholder="%, 곳" value={m.unit} onChange={(e) => set({ unit: e.target.value })} />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="min-w-0 space-y-1">
                    <span className="block text-[0.6875rem] text-muted">세기 시작</span>
                    <input
                      type="date"
                      className={cx(inputCls, "px-2 py-1.5 text-sm")}
                      value={m.since ?? ""}
                      onChange={(e) => set({ since: e.target.value || null })}
                    />
                  </label>
                  <NumBox
                    label="조건"
                    placeholder={m.kind === "weeks" ? "주 며칠 이상" : m.kind === "count" ? "1번에 몇씩" : ""}
                    value={
                      m.kind === "manual"
                        ? ""
                        : m.kind === "weeks"
                          ? m.min_per_week
                            ? String(m.min_per_week)
                            : ""
                          : m.weight && m.weight !== 1
                            ? String(m.weight)
                            : ""
                    }
                    onChange={(v) => (m.kind === "weeks" ? set({ min_per_week: num(v) }) : set({ weight: num(v) ?? 1 }))}
                    disabled={m.kind === "manual"}
                  />
                </div>
                {m.kind === "manual" ? null : linkedItems.length === 0 ? (
                  <p className="text-[0.7188rem] text-muted">아래에서 할 일·습관을 연결하면 여기서 고를 수 있어요.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {linkedItems.map((i) => {
                      const on = m.item_ids.includes(i.id);
                      return (
                        <button
                          key={i.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => set({ item_ids: on ? m.item_ids.filter((x) => x !== i.id) : [...m.item_ids, i.id] })}
                          className={cx(
                            "max-w-full truncate rounded-full px-2.5 py-1 text-xs ring-1 transition-colors",
                            on ? "font-semibold text-white ring-transparent" : "text-muted ring-line",
                          )}
                          style={on ? { background: form.color } : undefined}
                        >
                          {i.title}
                        </button>
                      );
                    })}
                  </div>
                )}
                <Checkpoints
                  list={milestones.filter((ms) => !ms.text && ms.metric_id === m.id)}
                  unit={m.unit.trim()}
                  color={form.color}
                  onChange={(id, patch) => setMilestones((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)))}
                  onRemove={(id) => setMilestones((l) => l.filter((x) => x.id !== id))}
                  onAdd={() =>
                    setMilestones((l) => [
                      ...l,
                      { id: crypto.randomUUID(), title: "", due: "", value: "", done: false, metric_id: m.id, text: false },
                    ])
                  }
                />
              </div>
            );
          })}
          {/* Older checkpoints written as words, not tied to a 세부 목표. */}
          {open.metrics && milestones.some((ms) => ms.text) && (
            <div className="space-y-1.5 rounded-xl bg-surface p-2.5">
              <div className="text-[0.75rem] font-semibold text-muted">기타 체크포인트</div>
              <ul className="space-y-1.5">
                {milestones
                  .filter((ms) => ms.text)
                  .map((ms) => {
                    const set = (patch: Partial<typeof ms>) => setMilestones((l) => l.map((x) => (x.id === ms.id ? { ...x, ...patch } : x)));
                    return (
                      <li key={ms.id} className="flex items-center gap-1.5">
                        <Tick done={ms.done} color={form.color} label={ms.title} onToggle={() => set({ done: !ms.done })} />
                        <input
                          type="date"
                          aria-label="기한"
                          className={cx(inputCls, "!w-[8.5rem] shrink-0 px-1.5 py-1 text-[0.8125rem] tabular-nums")}
                          value={ms.due}
                          onChange={(e) => set({ due: e.target.value })}
                        />
                        <input
                          aria-label="체크포인트"
                          className={cx(inputCls, "min-w-0 flex-1 px-2 py-1 text-[0.8125rem]", ms.done && "text-muted line-through")}
                          value={ms.title}
                          onChange={(e) => set({ title: e.target.value })}
                        />
                        <button
                          type="button"
                          aria-label="체크포인트 삭제"
                          className="grid h-7 w-6 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2"
                          onClick={() => setMilestones((l) => l.filter((x) => x.id !== ms.id))}
                        >
                          <IconX width={14} height={14} />
                        </button>
                      </li>
                    );
                  })}
              </ul>
            </div>
          )}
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
          open={open.items}
          onOpen={() => toggle("items")}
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
  open,
  onOpen,
}: {
  items: Item[];
  isDone: (i: Item) => boolean;
  initial: string[];
  selected: Set<string>;
  color: string;
  onToggle: (id: string) => void;
  goalsById: Map<string, Goal>;
  selfId: string;
  open: boolean;
  onOpen: () => void;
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

  const finished = (i: Item) => isDone(i) || Boolean(i.recurrence !== "none" && i.end_date && i.end_date < today);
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
            <span className="flex flex-wrap items-center gap-x-2 text-[0.6875rem] text-muted">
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
    <div className="space-y-2.5 rounded-2xl bg-surface-2/60 px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <SectionHead open={open} onClick={onOpen} title="연결된 할 일 · 습관" count={selected.size} summary="" />
        {open && (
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
        )}
      </div>
      {!open ? null : items.length === 0 ? (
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
              <div className="mb-1 px-1 text-[0.8125rem] font-medium text-muted">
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

/** A section title that opens and closes it, with a one-line summary while closed. */
function SectionHead({ open, onClick, title, count, summary }: { open: boolean; onClick: () => void; title: string; count: number; summary: string }) {
  return (
    <button type="button" aria-expanded={open} onClick={onClick} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
      <span className="shrink-0 text-sm font-medium">
        {title} <span className="text-muted">{count}개</span>
      </span>
      {!open && summary && <span className="min-w-0 truncate text-xs text-muted">· {summary}</span>}
      <IconChevronRight width={15} height={15} className={cx("ml-auto shrink-0 text-muted transition-transform", open && "rotate-90")} />
    </button>
  );
}

function NumBox({
  label,
  value,
  onChange,
  disabled,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="min-w-0 space-y-1">
      <span className="block truncate text-[0.6875rem] text-muted">{label}</span>
      <input
        inputMode="decimal"
        disabled={disabled}
        placeholder={placeholder}
        className={cx(inputCls, "px-2 py-1.5 text-sm tabular-nums placeholder:text-xs disabled:opacity-40")}
        value={value}
        onChange={(e) => onChange(groupDigits(e.target.value))}
      />
    </label>
  );
}

function Tick({ done, color, label, onToggle }: { done: boolean; color: string; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={`${label || "체크포인트"} 달성`}
      onClick={onToggle}
      className={cx("grid h-[18px] w-[18px] shrink-0 place-items-center rounded-md border-2", !done && "border-line")}
      style={done ? { background: color, borderColor: color } : undefined}
    >
      {done && <IconCheck width={11} height={11} stroke="white" strokeWidth={3} />}
    </button>
  );
}

type CheckpointDraft = Omit<Milestone, "value"> & { value: string; text: boolean };

/** A 세부 목표's checkpoints: "by this date, this value" (ticked by itself once reached). */
function Checkpoints({
  list,
  unit,
  color,
  onChange,
  onRemove,
  onAdd,
}: {
  list: CheckpointDraft[];
  unit: string;
  color: string;
  onChange: (id: string, patch: Partial<CheckpointDraft>) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
}) {
  return (
    <div className="space-y-1.5 border-t border-line pt-2">
      <div className="flex items-center justify-between">
        <span className="text-[0.6875rem] text-muted">체크포인트 {list.length > 0 && list.length}</span>
        <button type="button" className={cx(btn.ghost, "px-1.5 py-0.5 text-[0.75rem]")} onClick={onAdd}>
          <IconPlus width={12} height={12} /> 체크포인트
        </button>
      </div>
      {list.length > 0 && (
        <ul className="space-y-1.5">
          {[...list]
            .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"))
            .map((ms) => (
              <li key={ms.id} className="flex items-center gap-1">
                <Tick done={ms.done} color={color} label={`${ms.value}${unit}`} onToggle={() => onChange(ms.id, { done: !ms.done })} />
                <input
                  type="date"
                  aria-label="기한"
                  className={cx(inputCls, "min-w-0 flex-1 px-1 py-1 text-[0.75rem] tabular-nums", ms.done && "text-muted")}
                  value={ms.due}
                  onChange={(e) => onChange(ms.id, { due: e.target.value })}
                />
                <input
                  inputMode="decimal"
                  aria-label="이 날까지의 값"
                  className={cx(inputCls, "!w-[3.5rem] shrink-0 px-1.5 py-1 text-right text-[0.8125rem] tabular-nums", ms.done && "text-muted line-through")}
                  placeholder="값"
                  value={ms.value}
                  onChange={(e) => onChange(ms.id, { value: groupDigits(e.target.value) })}
                />
                {unit && <span className="max-w-5 shrink-0 truncate text-[0.6875rem] text-muted">{unit}</span>}
                <button
                  type="button"
                  aria-label="체크포인트 삭제"
                  className="grid h-7 w-5 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2"
                  onClick={() => onRemove(ms.id)}
                >
                  <IconX width={14} height={14} />
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}
