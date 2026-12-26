"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { SwipeAway } from "../SwipeAway";

type ToastKind = "info" | "error" | "reminder";
interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  body?: string;
  /** Buttons shown under the text (each also closes the toast). */
  actions?: { label: string; onClick: () => void }[];
}

const ToastContext = createContext<(t: Omit<Toast, "id">) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((ts) => ts.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (t: Omit<Toast, "id">) => {
      const id = ++seq.current;
      setToasts((ts) => [...ts.slice(-3), { ...t, id }]);
      setTimeout(() => dismiss(id), t.kind === "reminder" ? 15000 : 3500);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[100] flex flex-col items-center gap-2 px-3 md:top-auto md:bottom-6 md:right-6 md:left-auto md:items-end">
        {toasts.map((t) => (
          <SwipeAway key={t.id} up onDismiss={() => dismiss(t.id)} className="pointer-events-auto w-full max-w-sm">
          <div
            role="status"
            className={`pop-in w-full rounded-2xl shadow-lg ring-1 backdrop-blur ${
              t.kind === "error"
                ? "bg-red-50/95 text-red-800 ring-red-200 dark:bg-red-950/90 dark:text-red-100 dark:ring-red-900"
                : t.kind === "reminder"
                  ? "bg-accent text-white ring-accent"
                  : "bg-surface/95 text-fg ring-line"
            }`}
          >
            <button type="button" onClick={() => dismiss(t.id)} className="block w-full px-4 py-3 text-left">
              <div className="text-sm font-semibold">
                {t.kind === "reminder" ? "🔔 " : ""}
                {t.title}
              </div>
              {t.body && <div className="mt-0.5 text-xs opacity-80">{t.body}</div>}
            </button>
            {t.actions && t.actions.length > 0 && (
              <div className="flex gap-1.5 px-3 pb-3">
                {t.actions.map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    onClick={() => {
                      dismiss(t.id);
                      a.onClick();
                    }}
                    className="flex-1 rounded-xl bg-white/20 px-2 py-1.5 text-xs font-semibold transition hover:bg-white/30 active:scale-95"
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          </SwipeAway>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
