import type { AppData, Item } from "./types";
import { PRIORITIES } from "./priority";
import { recurrenceText } from "./recurrence";
import { todayKey } from "./date";
import { getSupabase } from "./supabase/client";

/** When each record was made (completions.created_at), as local "YYYY-MM-DD HH:mm"; empty in demo mode. */
async function recordedAt(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const sb = getSupabase();
  if (!sb) return out;
  const pad = (n: number) => String(n).padStart(2, "0");
  for (let from = 0; from < 100_000; from += 1000) {
    const { data, error } = await sb.from("completions").select("item_id,date,created_at").range(from, from + 999);
    if (error || !data) break;
    for (const r of data as { item_id: string; date: string; created_at: string | null }[]) {
      if (!r.created_at) continue;
      const t = new Date(r.created_at);
      out.set(`${r.item_id}|${r.date}`, `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`);
    }
    if (data.length < 1000) break;
  }
  return out;
}

/** Everything in one Excel file: 목표 · 할 일 · 습관 · 기록 sheets. */
export async function downloadXlsx(data: AppData) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const goalName = new Map(data.goals.map((g) => [g.id, g.title]));
  const itemName = new Map(data.items.map((i) => [i.id, i]));
  const goalsOf = (i: Item) => i.goal_ids.map((g) => goalName.get(g)).filter(Boolean).join(", ") || null;
  const time = (i: Item) => (i.start_time ? `${i.start_time.slice(0, 5)}${i.end_time ? `~${i.end_time.slice(0, 5)}` : ""}` : null);
  const doneKey = new Set(data.completions.filter((c) => (c.status ?? "done") === "done").map((c) => `${c.item_id}|${c.date}`));
  const at = await recordedAt();
  const bold = (row: string[]) => row.map((v) => ({ value: v, fontWeight: "bold" as const }));

  const goals = [
    bold(["목표", "목표일", "설명", "완료"]),
    ...data.goals.map((g) => [g.title, g.target_date, g.description, g.archived ? "완료" : null]),
  ];
  const todos = [
    bold(["할 일", "상위 할 일", "날짜", "종료일", "시간", "반복", "목표", "우선순위", "메모", "완료", "완료일"]),
    ...data.items
      .filter((i) => i.kind === "todo")
      .map((i) => [
        i.title,
        i.parent_id ? (itemName.get(i.parent_id)?.title ?? null) : null,
        i.no_date ? null : i.date,
        i.end_date,
        time(i),
        recurrenceText(i) || null,
        goalsOf(i),
        i.priority ? PRIORITIES[i.priority].label : null,
        i.note,
        i.recurrence === "none" && doneKey.has(`${i.id}|${i.date}`) ? "완료" : null,
        i.recurrence === "none" && doneKey.has(`${i.id}|${i.date}`) ? (at.get(`${i.id}|${i.date}`) ?? null) : null,
      ]),
  ];
  const habits = [
    bold(["습관", "시작일", "종료일", "시간", "반복", "시행 횟수", "목표", "메모"]),
    ...data.items
      .filter((i) => i.kind === "habit")
      .map((i) => [
        i.title,
        i.date,
        i.end_date,
        time(i),
        recurrenceText(i) || null,
        i.target_count ? `${i.target_count}${i.target_unit === "minute" ? "분" : i.target_unit === "hour" ? "시간" : "회"}` : null,
        goalsOf(i),
        i.note,
      ]),
  ];
  const log = [
    bold(["날짜", "종류", "항목", "결과", "횟수", "기록 시각"]),
    ...[...data.completions]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((c) => {
        const i = itemName.get(c.item_id);
        return [c.date, i ? (i.kind === "habit" ? "습관" : "할 일") : null, i?.title ?? "(삭제됨)", c.status === "failed" ? "실패" : "완료", c.count ?? null, at.get(`${c.item_id}|${c.date}`) ?? null];
      }),
  ];
  const sheet = (name: string, rows: unknown[][]) => ({ sheet: name, data: rows as never, stickyRowsCount: 1 });
  const blob = await writeXlsxFile([sheet("목표", goals), sheet("할 일", todos), sheet("습관", habits), sheet("기록", log)]).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `goal-todo-habit-${todayKey()}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
