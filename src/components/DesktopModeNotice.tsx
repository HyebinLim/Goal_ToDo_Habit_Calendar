"use client";

import { useState, useSyncExternalStore } from "react";

/**
 * Chrome's "데스크톱 사이트" mode on a phone ignores the mobile viewport and
 * renders the page ~980px wide, so the desktop layout shows. The app can't
 * undo that itself; this explains how to turn it off.
 */
function detect() {
  if (typeof window === "undefined") return false;
  const phoneScreen = Math.min(screen.width, screen.height) < 600;
  const touch = navigator.maxTouchPoints > 0;
  return phoneScreen && touch && window.innerWidth > 900;
}

export function DesktopModeNotice() {
  const active = useSyncExternalStore(
    (cb) => {
      window.addEventListener("resize", cb);
      return () => window.removeEventListener("resize", cb);
    },
    detect,
    () => false,
  );
  const [hidden, setHidden] = useState(false);
  if (!active || hidden) return null;
  return (
    <div className="mb-5 rounded-2xl bg-amber-50 p-4 text-[0.9375rem] leading-relaxed text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-100 dark:ring-amber-900">
      <b>휴대폰인데 PC 화면으로 보이고 있어요.</b> 크롬의 &lsquo;데스크톱 사이트&rsquo;가 켜져 있어서예요. 크롬 앱 → ⋮ →
      설정 → 사이트 설정 → <b>데스크톱 사이트</b>에서 끄고, 아래 예외 목록에 이 사이트가 있으면 지운 다음, 이 앱을
      완전히 닫았다가 다시 열어 주세요.
      <button type="button" className="mt-2 block font-semibold underline" onClick={() => setHidden(true)}>
        닫기
      </button>
    </div>
  );
}
