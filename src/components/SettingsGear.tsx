"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconSettings } from "./icons";

/** Phone: 설정 lives behind this gear at the top right (the sidebar has it on a wide screen). */
export function SettingsGear() {
  const path = usePathname();
  if (path.startsWith("/settings")) return null;
  return (
    <Link
      href="/settings"
      aria-label="설정"
      className="-mr-1.5 shrink-0 rounded-full p-2 text-muted hover:bg-surface-2 hover:text-fg md:hidden"
    >
      <IconSettings width={21} height={21} />
    </Link>
  );
}
