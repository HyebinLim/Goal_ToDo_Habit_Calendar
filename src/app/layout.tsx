import type { Metadata, Viewport } from "next";
import { SettingsProvider } from "@/components/providers/SettingsProvider";
import { ToastProvider } from "@/components/providers/ToastProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "목표 · 할 일 · 습관", template: "%s · 목표 · 할 일 · 습관" },
  description: "목표, 할 일, 습관, 캘린더를 한 곳에서. 모든 기기에서 실시간 동기화되는 생산성 앱.",
  applicationName: "목표 할 일 습관",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "할일습관", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

// Applies the saved theme before first paint to avoid a flash.
const themeScript = `(function(){try{var s=JSON.parse(localStorage.getItem('gthc:settings')||'{}');var t=s.theme||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark');var f={sm:14.5,lg:17.5}[s.fontSize];if(f)document.documentElement.style.setProperty('--app-font-size',f+'px');}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" suppressHydrationWarning className="h-full antialiased">
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full">
        <SettingsProvider>
          <ToastProvider>{children}</ToastProvider>
        </SettingsProvider>
      </body>
    </html>
  );
}
