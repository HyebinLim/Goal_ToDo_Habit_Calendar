"use client";

import { useMemo, useState } from "react";
import type { Goal, Item, ItemKind } from "@/lib/types";
import { todayKey } from "@/lib/date";
import { recurrenceText } from "@/lib/recurrence";
import { useData } from "./providers/DataProvider";
import { useToast } from "./providers/ToastProvider";
import { Field, GOAL_COLORS, GoalDot, KIND_COLOR, Modal, Segmented, Switch, btn, cx, inputCls } from "./ui";
import { IconCheck, IconTrash } from "./icons";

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
  const initialIds = useMemo(
    () => (goal ? data.items.filter((i) => i.goal_ids.includes(goal.id)).map((i) => i.id) : []),
    // Only the links at the moment the editor opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const linked = initialIds.length;
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initialIds));

  async function save() {
    if (!form.title.trim()) return;
    const g: Goal = {
      ...form,
      title: form.title.trim(),
      description: form.description?.trim() || null,
      target_date: hasTarget ? form.target_date : null,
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

        {goal && (
          <div className="flex items-center justify-between rounded-2xl bg-surface-2/60 p-3.5">
            <div>
              <div className="text-sm font-medium">보관</div>
              <div className="text-xs text-muted">완료한 목표를 목록 아래로 보관해요</div>
            </div>
            <Switch
              checked={form.archived}
              label="보관"
              onChange={(v) => setForm({ ...form, archived: v })}
            />
          </div>
        )}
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
  const [showFinished, setShowFinished] = useState(false);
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
  const visible = ordered.filter(
    (i) =>
      (tab === "all" || i.kind === tab) &&
      (!q || i.title.toLowerCase().includes(q)) &&
      (showFinished || selected.has(i.id) || !finished(i)),
  );
  const hiddenFinished = ordered.filter((i) => (tab === "all" || i.kind === tab) && finished(i) && !selected.has(i.id)).length;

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
            {visible.map((i) => {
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
                        <span>{i.recurrence === "none" ? i.date.slice(5).replace("-", "/") : recurrenceText(i)}</span>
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
            })}
            {visible.length === 0 && <li className="px-2 py-3 text-xs text-muted">해당하는 항목이 없어요.</li>}
          </ul>
          {hiddenFinished > 0 && (
            <button type="button" className="text-xs font-medium text-accent" onClick={() => setShowFinished((v) => !v)}>
              {showFinished ? "완료·종료된 항목 숨기기" : `완료·종료된 항목 ${hiddenFinished}개 보기`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
