import { AppShell } from "@/components/AppShell";
import { DataProvider } from "@/components/providers/DataProvider";
import { EditorProvider } from "@/components/providers/EditorProvider";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <DataProvider>
      <EditorProvider>
        <AppShell>{children}</AppShell>
      </EditorProvider>
    </DataProvider>
  );
}
