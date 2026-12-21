"use client";

import { DEFAULT_TABS, MAX_TABS, TAB_KINDS, TAB_ORDER, canRepeat, hasGoalFilter, type TabConfig, type TabKind } from "@/lib/tabs";
import { ANY, EXCLUDE } from "./GoalFilter";
import { useData } from "./providers/DataProvider";
import { useSettings } from "./providers/SettingsProvider";
import { btn, cx, inputCls } from "./ui";
import { IconChevronLeft, IconChevronRight, IconPlus, IconTrash } from "./icons";

/** 설정 → 탭 구성: pick, rename, reorder and duplicate the tabs in the nav. */
export function TabSettings() {
  const { settings, update } = useSettings();
  const { data } = useData();
  const tabs = settings.tabs;
  const set = (next: TabConfig[]) => update({ tabs: next });
  const patch = (id: string, p: Partial<TabConfig>) => set(tabs.map((t) => (t.id === id ? { ...t, ...p } : t)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= tabs.length) return;
    const next = [...tabs];
    [next[i], next[j]] = [next[j], next[i]];
    set(next);
  };
  const add = (kind: TabKind) => {
    if (tabs.length >= MAX_TABS || !addable(kind)) return;
    const copies = tabs.filter((t) => t.kind === kind).length;
    // The first tab of a kind keeps the kind as its id (and the plain address).
    const id = tabs.some((t) => t.id === kind) ? `${kind}-${crypto.randomUUID().slice(0, 8)}` : kind;
    set([...tabs, { id, kind, label: copies ? `${TAB_KINDS[kind].label} ${copies + 1}` : TAB_KINDS[kind].label, goal: "all" }]);
  };
  const addable = (kind: TabKind) => canRepeat(kind) || !tabs.some((t) => t.kind === kind);
  const goals = data.goals.filter((g) => !g.archived);
  const full = tabs.length >= MAX_TABS;
  const isDefault = JSON.stringify(tabs) === JSON.stringify(DEFAULT_TABS);

  return (
    <div className="space-y-3 px-4 py-3.5">
      <ul className="space-y-2">
        {tabs.map((t, i) => (
          <li key={t.id} className="rounded-xl bg-surface-2/60 p-2.5">
            <div className="flex items-center gap-1.5">
              <span className="w-12 shrink-0 text-[11px] font-semibold text-muted">{TAB_KINDS[t.kind].label}</span>
              <input
                className={cx(inputCls, "min-w-0 flex-1 py-1.5 text-sm")}
                aria-label="탭 이름"
                maxLength={12}
                value={t.label}
                onChange={(e) => patch(t.id, { label: e.target.value })}
                onBlur={(e) => !e.target.value.trim() && patch(t.id, { label: TAB_KINDS[t.kind].label })}
              />
              <button type="button" aria-label="위로" className={cx(btn.ghost, "px-1.5 py-1.5")} disabled={i === 0} onClick={() => move(i, -1)}>
                <IconChevronLeft width={16} height={16} className={cx("rotate-90", i === 0 && "opacity-30")} />
              </button>
              <button
                type="button"
                aria-label="아래로"
                className={cx(btn.ghost, "px-1.5 py-1.5")}
                disabled={i === tabs.length - 1}
                onClick={() => move(i, 1)}
              >
                <IconChevronRight width={16} height={16} className={cx("rotate-90", i === tabs.length - 1 && "opacity-30")} />
              </button>
              <button
                type="button"
                aria-label="탭 빼기"
                className={cx(btn.ghost, "px-1.5 py-1.5 text-red-500")}
                disabled={tabs.length === 1}
                onClick={() => set(tabs.filter((x) => x.id !== t.id))}
              >
                <IconTrash width={16} height={16} className={cx(tabs.length === 1 && "opacity-30")} />
              </button>
            </div>
            {hasGoalFilter(t.kind) && goals.length > 0 && (
              <div className="mt-2 flex items-center gap-2 pl-[3.375rem]">
                <span className="shrink-0 text-xs text-muted">목표</span>
                <select
                  className={cx(inputCls, "min-w-0 flex-1 py-1.5 text-sm")}
                  aria-label="이 탭의 목표 필터"
                  value={t.goal}
                  onChange={(e) => patch(t.id, { goal: e.target.value })}
                >
                  <option value="all">전체</option>
                  {goals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                  <option value="none">목표 없음</option>
                  <optgroup label="빼고 전체">
                    <option value={ANY}>목표 없음 제외</option>
                    {goals.map((g) => (
                      <option key={g.id} value={`${EXCLUDE}${g.id}`}>
                        {g.title} 제외
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
            )}
          </li>
        ))}
      </ul>

      <div>
        <div className="mb-1.5 text-xs text-muted">
          {full ? `탭은 설정을 빼고 최대 ${MAX_TABS}개까지 둘 수 있어요.` : "탭 추가 (할 일 · 습관은 여러 개 둘 수 있어요)"}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TAB_ORDER.filter(addable).map((k) => (
            <button key={k} type="button" disabled={full} className={cx(btn.outline, "px-2.5 py-1.5 text-xs", full && "opacity-40")} onClick={() => add(k)}>
              <IconPlus width={14} height={14} /> {TAB_KINDS[k].label}
            </button>
          ))}
        </div>
      </div>
      {!isDefault && (
        <button type="button" className="text-xs font-medium text-accent" onClick={() => set(DEFAULT_TABS)}>
          기본 탭으로 되돌리기
        </button>
      )}
    </div>
  );
}
