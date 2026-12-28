"use client";

import { PUSH_PUBLIC_KEY, syncPush } from "@/lib/push";
import { useEffect, useState } from "react";
import { todayKey } from "@/lib/date";
import { downloadXlsx } from "@/lib/exportXlsx";
import { promptInstall, showSystemNotification, useInstallState } from "@/lib/pwa";
import { useData } from "@/components/providers/DataProvider";
import {
  useSettings,
  type CalendarView,
  type FontSize,
  type ThemeMode,
} from "@/components/providers/SettingsProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Avatar } from "@/components/AppShell";
import { CalendarFeedCard } from "@/components/CalendarFeedCard";
import { WidgetCard, useWidgetAvailable } from "@/components/WidgetCard";
import { TabSettings } from "@/components/TabSettings";
import { SummarySetting } from "@/components/SummarySetting";
import { PageHeader, Segmented, Switch, btn, cx } from "@/components/ui";

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      <h2 className="mb-2 px-1 text-[0.8125rem] font-semibold text-muted">{title}</h2>
      <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface ring-1 ring-line/70">{children}</div>
    </section>
  );
}

function Row({
  label,
  desc,
  children,
  nowrap,
}: {
  label: string;
  desc?: React.ReactNode;
  children?: React.ReactNode;
  /** Keep the control beside the text instead of letting it drop to its own line. */
  nowrap?: boolean;
}) {
  return (
    <div className={cx("flex items-center justify-between gap-3 px-4 py-3.5", !nowrap && "flex-wrap")}>
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        {desc && <div className="mt-0.5 text-xs text-muted">{desc}</div>}
      </div>
      {children}
    </div>
  );
}

type Perm = NotificationPermission | "unsupported";

export default function SettingsPage() {
  const { user, signOut, data } = useData();
  const { settings, update } = useSettings();
  const toast = useToast();
  const { canInstall, standalone } = useInstallState();
  const [perm, setPerm] = useState<Perm>("default");
  const [push, setPush] = useState<"checking" | "on" | "off" | "unavailable">("checking");
  const pushReady = Boolean(PUSH_PUBLIC_KEY) && Boolean(user) && !user?.demo;

  useEffect(() => {
    if (!pushReady) return;
    let alive = true;
    void syncPush(settings.notifications).then((on) => alive && setPush(on ? "on" : "off"));
    return () => {
      alive = false;
    };
  }, [pushReady, settings.notifications, perm]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read browser capability after mount
    setPerm(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  }, []);

  async function requestPermission() {
    if (typeof Notification === "undefined") return;
    const p = await Notification.requestPermission();
    setPerm(p);
    if (p === "granted") {
      update({ notifications: true });
      toast({ kind: "info", title: "알림이 허용됐어요" });
    } else if (/Android/i.test(navigator.userAgent)) {
      // In the installed Android app the page can't always show the question itself.
      toast({ kind: "info", title: "휴대폰 설정 → 애플리케이션 → 이 앱 → 알림에서 허용해 주세요" });
    }
  }

  function exportBackup() {
    const blob = new Blob(
      [JSON.stringify({ exportedAt: new Date().toISOString(), ...data }, null, 2)],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `goal-todo-habit-backup-${todayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Turning 알림 받기 on sends a test notification right away (asking for permission first if needed).
  async function toggleNotifications(on: boolean) {
    update({ notifications: on });
    if (!on || typeof Notification === "undefined") return;
    let p = Notification.permission;
    if (p === "default") {
      p = await Notification.requestPermission();
      setPerm(p);
    }
    if (p !== "granted") return;
    const ok = await showSystemNotification("🔔 알림이 켜졌어요", "이렇게 알림이 와요.", "test");
    if (!ok) toast({ kind: "error", title: "알림을 표시하지 못했어요" });
  }

  const permLabel: Record<Perm, string> = {
    granted: "허용됨",
    denied: "차단됨 — 브라우저 사이트 설정에서 허용해 주세요",
    default: "아직 요청하지 않음",
    unsupported: "이 브라우저는 알림을 지원하지 않아요",
  };

  return (
    <div className="max-w-2xl">
      <PageHeader title="설정" />

      <Card title="계정">
        <div className="flex items-center gap-3 px-4 py-4">
          {user && <Avatar name={user.name} url={user.avatarUrl} size={44} />}
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{user?.name}</div>
            <div className="truncate text-xs text-muted">
              {user?.demo ? "로컬 체험 모드 · 이 브라우저에만 저장돼요" : `Google · ${user?.email}`}
            </div>
          </div>
          <button type="button" className={btn.outline} onClick={() => void signOut()}>
            {user?.demo ? "체험 종료" : "로그아웃"}
          </button>
        </div>
        <Row label="DB 동기화" nowrap>
          <span className={cx("inline-flex shrink-0 items-center gap-1.5 text-xs font-medium", user?.demo ? "text-amber-500" : "text-emerald-500")}>
            <span className={cx("h-2 w-2 rounded-full", user?.demo ? "bg-amber-500" : "bg-emerald-500")} />
            {user?.demo ? "이 기기에만 저장" : "동기화 중"}
          </span>
        </Row>
        <Row
          nowrap
          label="데이터"
          desc={`목표 ${data.goals.length} · 할 일 ${data.items.filter((i) => i.kind === "todo").length} · 습관 ${data.items.filter((i) => i.kind === "habit").length} · 기록 ${data.completions.length}`}
        >
          <div className="flex shrink-0 gap-1.5">
            <button
              type="button"
              className={cx(btn.outline, "whitespace-nowrap")}
              onClick={() =>
                void downloadXlsx(data).catch((e) => toast({ kind: "error", title: "엑셀 파일을 만들지 못했어요", body: String(e) }))
              }
            >
              엑셀
            </button>
            <button type="button" className={cx(btn.outline, "whitespace-nowrap")} onClick={exportBackup}>
              백업
            </button>
          </div>
        </Row>
      </Card>

      <Card title="알림">
        {/* Only when there is something to do about it: asking, or explaining a block. */}
        {perm !== "granted" && (
          <Row label="브라우저 알림 권한" desc={permLabel[perm]}>
            {perm === "default" && (
              <button type="button" className={btn.primary} onClick={requestPermission}>
                알림 허용
              </button>
            )}
          </Row>
        )}
        <Row label="알림 받기">
          <Switch checked={settings.notifications} onChange={(v) => void toggleNotifications(v)} label="시스템 알림" />
        </Row>
        <Row
          label="앱이 꺼져 있을 때도 알림"
          desc={
            !pushReady
              ? user?.demo
                ? "로컬 체험 모드에서는 앱이 열려 있을 때만 알려요"
                : "서버 푸시 설정 전이라 앱이 열려 있을 때만 알려요"
              : push === "on"
                ? "이 기기로 서버에서 알림을 보내요"
                : push === "checking"
                  ? "확인 중…"
                  : "알림 권한을 허용하고 시스템 알림을 켜면 사용돼요"
          }
        >
          <span
            className={cx(
              "inline-flex items-center gap-1.5 text-xs font-medium",
              pushReady && push === "on" ? "text-emerald-500" : "text-muted",
            )}
          >
            <span className={cx("h-2 w-2 rounded-full", pushReady && push === "on" ? "bg-emerald-500" : "bg-line")} />
            {pushReady && push === "on" ? "켜짐" : "꺼짐"}
          </span>
        </Row>
        {pushReady && <SummarySetting />}
      </Card>

      <Card title="화면">
        <Row label="테마">
          <Segmented<ThemeMode>
            size="sm"
            value={settings.theme}
            onChange={(v) => update({ theme: v })}
            options={[
              { value: "system", label: "시스템" },
              { value: "light", label: "라이트" },
              { value: "dark", label: "다크" },
            ]}
          />
        </Row>
        <Row label="글자 크기">
          <Segmented<FontSize>
            size="sm"
            value={settings.fontSize}
            onChange={(v) => update({ fontSize: v })}
            options={[
              { value: "sm", label: "작게" },
              { value: "md", label: "보통" },
              { value: "lg", label: "크게" },
            ]}
          />
        </Row>
        <Row label="캘린더 기본 보기">
          <Segmented<CalendarView>
            size="sm"
            value={settings.calendarView}
            onChange={(v) => update({ calendarView: v })}
            options={[
              { value: "day", label: "일" },
              { value: "week", label: "주" },
              { value: "month", label: "월" },
            ]}
          />
        </Row>
        <Row label="캘린더 새벽 2~5시 보기" desc="“Sleep is the best meditation.”">
          <Switch checked={settings.showNight} onChange={(v) => update({ showNight: v })} label="새벽 시간 보기" />
        </Row>
        <Row label="한 주의 시작">
          <Segmented<"0" | "1">
            size="sm"
            value={String(settings.weekStart) as "0" | "1"}
            onChange={(v) => update({ weekStart: Number(v) as 0 | 1 })}
            options={[
              { value: "0", label: "일요일" },
              { value: "1", label: "월요일" },
            ]}
          />
        </Row>
        <Row label="완료한 항목 표시" desc="오늘 탭에서 완료한 항목을 보여줘요">
          <Switch checked={settings.showCompleted} onChange={(v) => update({ showCompleted: v })} label="완료 항목 표시" />
        </Row>
        <Row label="자정에 미완료 습관 실패 처리" desc="그날 하지 않은 습관을 밤 12시가 지나면 실패로 기록해요" nowrap>
          <Switch
            checked={settings.autoFailHabits}
            onChange={(v) => update({ autoFailHabits: v, autoFailSince: v ? todayKey() : settings.autoFailSince })}
            label="자정에 미완료 습관 실패 처리"
          />
        </Row>
      </Card>

      <Card title="탭 구성">
        <TabSettings />
      </Card>

      <Card title="구글 캘린더 연동">
        <CalendarFeedCard />
      </Card>

      <AndroidWidget />

      <Card title="앱 설치">
        <Row
          label={standalone ? "앱으로 실행 중이에요 ✓" : "홈 화면에 설치"}
          desc={standalone ? undefined : "앱처럼 전체 화면으로 열려요"}
        >
          {canInstall && !standalone && (
            <button type="button" className={btn.primary} onClick={() => void promptInstall()}>
              지금 설치
            </button>
          )}
        </Row>
        {!standalone && (
          <ul className="space-y-1.5 px-4 py-3.5 text-xs text-muted">
            <li>
              📱 <b className="text-fg">Android</b> · Chrome <b>⋮</b> → <b>홈 화면에 추가</b>
            </li>
            <li>
              💻 <b className="text-fg">PC</b> · 주소창 오른쪽 <b>설치 아이콘</b> 클릭
            </li>
            <li>
              🍎 <b className="text-fg">iPhone</b> · Safari <b>공유</b> → <b>홈 화면에 추가</b>
            </li>
          </ul>
        )}
      </Card>

      <p className="px-1 pb-4 text-center text-[0.6875rem] text-muted">목표 · 할 일 · 습관 · v1.0</p>
    </div>
  );
}

/** Shown only on Android, signed in. */
function AndroidWidget() {
  if (!useWidgetAvailable()) return null;
  return (
    <Card title="홈 화면 위젯">
      <WidgetCard />
    </Card>
  );
}
