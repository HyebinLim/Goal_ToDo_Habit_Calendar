"use client";

import { useState } from "react";
import type { Goal } from "@/lib/types";
import { useData } from "./providers/DataProvider";
import { useToast } from "./providers/ToastProvider";
import { Field, GOAL_COLORS, Modal, Switch, btn, cx, inputCls } from "./ui";
import { IconCheck, IconTrash } from "./icons";

export function GoalModal({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const { saveGoal, removeGoal, data } = useData();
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
  const linked = goal ? data.items.filter((i) => i.goal_id === goal.id).length : 0;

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
    toast({ kind: "info", title: goal ? "목표를 수정했어요" : "목표를 추가했어요", body: g.title });
  }

  async function remove() {
    if (!goal) return;
    const msg =
      linked > 0
        ? `'${goal.title}' 목표를 삭제할까요?\n연결된 ${linked}개 항목은 '목표 없음'으로 바뀌어요.`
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
