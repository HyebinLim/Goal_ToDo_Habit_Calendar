import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { DataProvider } from "@/components/providers/DataProvider";
import { EditorProvider } from "@/components/providers/EditorProvider";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <DataProvider>
      <EditorProvider>
        {/* The shell reads ?tab= to know which configured tab is open. */}
        <Suspense
          fallback={
            <div className="grid min-h-dvh place-items-center">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
            </div>
          }
        >
          <AppShell>{children}</AppShell>
        </Suspense>
      </EditorProvider>
    </DataProvider>
  );
}
