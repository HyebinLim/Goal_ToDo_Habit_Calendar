"use client";

import { useState } from "react";
import type { AppData, Goal } from "@/lib/types";
import type { DataIndex } from "@/lib/recurrence";
import { formatKoreanDate, todayKey } from "@/lib/date";
import { goalMetricValues, groupDigits, milestoneDone, milestoneName, openMilestones, parseNum, withUnit } from "@/lib/goalPlan";
import { useData } from "./providers/DataProvider";
import { useToast } from "./providers/ToastProvider";
import { GoalDot, Modal, btn, cx, inputCls } from "./ui";
import { IconCheck } from "./icons";

/** Goals worth checking: a typed-in metric, or milestones still open up to this month's end. */
export function checkinGoals(data: AppData, index: DataIndex, only?: string): Goal[] {
  const today = todayKey();
  const month = today.slice(0, 7);
  return data.goals.filter(
    (g) =>
      !g.archived &&
      (!only || g.id === only) &&
      ((g.metrics ?? []).some((m) => m.kind === "manual") ||
        openMilestones(g, goalMetricValues(g, data, index, today)).some((ms) => ms.due.slice(0, 7) <= month)),
  );
}

/** 목표 점검: update the typed-in metrics and tick the milestones reached. */
export function GoalCheckin({ only, onClose }: { only?: string; onClose: () => void }) {
  const { data, index, saveGoal } = useData();
  const toast = useToast();
  const today = todayKey();
  const month = today.slice(0, 7);
  const goals = checkinGoals(data, index, only);
  // `${goal id}|${metric id}` -> typed value
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      goals.flatMap((g) =>
        (g.metrics ?? []).filter((m) => m.kind === "manual").map((m) => [`${g.id}|${m.id}`, m.current != null ? groupDigits(String(m.current)) : ""]),
      ),
    ),
  );
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());

  async function save() {
    let changed = 0;
    for (const g of goals) {
      let dirty = false;
      const metrics = (g.metrics ?? []).map((m) => {
        if (m.kind !== "manual") return m;
        const raw = values[`${g.id}|${m.id}`]?.trim() ?? "";
        const n = parseNum(raw);
        if (n === m.current) return m;
        dirty = true;
        return { ...m, current: n, updated: today };
      });
      const milestones = (g.milestones ?? []).map((ms) => {
        if (!ticked.has(ms.id)) return ms;
        dirty = true;
        return { ...ms, done: true };
      });
      if (dirty) {
        changed++;
        await saveGoal({ ...g, metrics, milestones });
      }
    }
    onClose();
    if (changed) toast({ kind: "info", title: "달성 기록을 저장했어요", body: `목표 ${changed}개` });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="달성 기록"
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={btn.ghost} onClick={onClose}>
            취소
          </button>
          <button type="button" className={btn.primary} onClick={save}>
            저장
          </button>
        </div>
      }
    >
      {goals.length === 0 ? (
        <p className="text-sm text-muted">기록할 세부 목표나 중간 목표가 없어요.</p>
      ) : (
        <div className="space-y-3">
          {goals.map((g) => {
            const vals = goalMetricValues(g, data, index, today);
            const due = openMilestones(g, vals).filter((ms) => ms.due.slice(0, 7) <= month);
            return (
              <div key={g.id} className="space-y-2 rounded-2xl bg-surface-2/60 p-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <GoalDot color={g.color} size={8} />
                  <span className="truncate">{g.title}</span>
                </div>
                {(g.metrics ?? [])
                  .filter((m) => m.kind === "manual")
                  .map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 truncate text-muted">
                        {m.label} <span className="text-xs">(목표 {withUnit(m.target, m.unit)})</span>
                      </span>
                      <div className="w-20 shrink-0">
                        <input
                          inputMode="decimal"
                          aria-label={`${m.label} 지금`}
                          className={cx(inputCls, "py-1.5 text-right text-sm tabular-nums")}
                          value={values[`${g.id}|${m.id}`] ?? ""}
                          onChange={(e) => setValues((v) => ({ ...v, [`${g.id}|${m.id}`]: groupDigits(e.target.value) }))}
                        />
                      </div>
                      <span className="w-6 shrink-0 text-xs text-muted">{m.unit}</span>
                    </label>
                  ))}
                {due.map((ms) => {
                  const on = ticked.has(ms.id) || milestoneDone(g, ms, vals);
                  return (
                    <button
                      key={ms.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() =>
                        setTicked((s) => {
                          const next = new Set(s);
                          if (next.has(ms.id)) next.delete(ms.id);
                          else next.add(ms.id);
                          return next;
                        })
                      }
                      className="flex w-full items-center gap-2.5 text-left text-sm"
                    >
                      <span
                        className={cx("grid h-5 w-5 shrink-0 place-items-center rounded-md border-2", !on && "border-line")}
                        style={on ? { background: g.color, borderColor: g.color } : undefined}
                      >
                        {on && <IconCheck width={12} height={12} stroke="white" strokeWidth={3} />}
                      </span>
                      <span className={cx("min-w-0 flex-1 truncate", on && "text-muted line-through")}>{milestoneName(g, ms)}</span>
                      <span className={cx("shrink-0 text-[0.6875rem]", ms.due < today ? "font-semibold text-red-500" : "text-muted")}>
                        {formatKoreanDate(ms.due, false)}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
