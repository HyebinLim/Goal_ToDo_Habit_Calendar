"use client";

import { ConnectWidget } from "@/components/WidgetCard";
import { PageHeader } from "@/components/ui";

/** Opened from a home-screen widget that isn't connected to the account yet. */
export default function ConnectWidgetPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="홈 화면 위젯 연결" />
      <div className="rounded-2xl border border-line bg-surface p-4">
        <ConnectWidget />
      </div>
    </div>
  );
}
