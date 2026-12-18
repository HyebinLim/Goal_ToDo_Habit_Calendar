"use client";

import { useState } from "react";
import type { Goal } from "@/lib/types";
import { formatKoreanDate, todayKey } from "@/lib/date";
import { milestoneDone, openMilestones, withUnit } from "@/lib/goalPlan";
import { useData } from "./providers/DataProvider";
import { useToast } from "./providers/ToastProvider";
import { GoalDot, Modal, btn, cx, inputCls } from "./ui";
import { IconCheck } from "./icons";

/** Goals worth checking: a result number, or milestones still open up to this month's end. */
export function checkinGoals(goals: Goal[], only?: string): Goal[] {
  const month = todayKey().slice(0, 7);
  return goals.filter(
    (g) => !g.archived && (!only || g.id === only) && (g.metric || openMilestones(g).some((ms) => ms.due.slice(0, 7) <= month)),
  );
}

/** 목표 점검: update each goal's result number and tick the milestones reached. */
export function GoalCheckin({ only, onClose }: { only?: string; onClose: () => void }) {
  const { data, saveGoal } = useData();
  const toast = useToast();
  const today = todayKey();
  const month = today.slice(0, 7);
  const goals = checkinGoals(data.goals, only);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(goals.map((g) => [g.id, g.metric?.current != null ? String(g.metric.current) : ""])),
  );
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());

  async function save() {
    let changed = 0;
    for (const g of goals) {
      const raw = values[g.id]?.trim() ?? "";
      const n = raw !== "" && Number.isFinite(Number(raw)) ? Number(raw) : null;
      const metric = g.metric && n !== g.metric.current ? { ...g.metric, current: n, updated: today } : g.metric;
      const milestones = (g.milestones ?? []).map((ms) => (ticked.has(ms.id) ? { ...ms, done: true } : ms));
      if (metric !== g.metric || milestones.some((ms, i) => ms !== g.milestones?.[i])) {
        changed++;
        await saveGoal({ ...g, metric, milestones });
      }
    }
    onClose();
    if (changed) toast({ kind: "info", title: "목표 점검을 저장했어요", body: `목표 ${changed}개` });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="목표 점검"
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
        <p className="text-sm text-muted">점검할 결과 지표나 중간 목표가 없어요.</p>
      ) : (
        <div className="space-y-3">
          {goals.map((g) => {
            const due = openMilestones(g).filter((ms) => ms.due.slice(0, 7) <= month);
            return (
              <div key={g.id} className="space-y-2 rounded-2xl bg-surface-2/60 p-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <GoalDot color={g.color} size={8} />
                  <span className="truncate">{g.title}</span>
                </div>
                {g.metric && (
                  <label className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate text-muted">
                      {g.metric.label} <span className="text-xs">(목표 {withUnit(g.metric.target, g.metric.unit)})</span>
                    </span>
                    <div className="w-20 shrink-0">
                      <input
                        inputMode="decimal"
                        aria-label={`${g.metric.label} 지금`}
                        className={cx(inputCls, "py-1.5 text-right text-sm tabular-nums")}
                        value={values[g.id] ?? ""}
                        onChange={(e) => setValues((v) => ({ ...v, [g.id]: e.target.value }))}
                      />
                    </div>
                    <span className="w-6 shrink-0 text-xs text-muted">{g.metric.unit}</span>
                  </label>
                )}
                {due.map((ms) => {
                  const on = ticked.has(ms.id) || milestoneDone(g, ms);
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
                      <span className={cx("min-w-0 flex-1 truncate", on && "text-muted line-through")}>{ms.title}</span>
                      <span className={cx("shrink-0 text-[11px]", ms.due < today ? "font-semibold text-red-500" : "text-muted")}>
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
