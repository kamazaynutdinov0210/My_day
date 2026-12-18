"use client";

import { CircleCheck, TriangleAlert, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

export type ToastTone = "success" | "error" | "info";

interface ToastEntry {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
}

const ToastContext = createContext<{ toast: (title: string, opts?: { tone?: ToastTone; description?: string }) => void }>(
  { toast: () => undefined },
);

export const useToast = () => useContext(ToastContext);

const TONE_ICON = {
  success: <CircleCheck className="h-[18px] w-[18px] shrink-0 text-good" aria-hidden />,
  error: <TriangleAlert className="h-[18px] w-[18px] shrink-0 text-bad" aria-hidden />,
  info: <Info className="h-[18px] w-[18px] shrink-0 text-accent-strong" aria-hidden />,
};

export function ToastProvider({ children, dismissLabel = "Dismiss" }: { children: ReactNode; dismissLabel?: string }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (title: string, opts?: { tone?: ToastTone; description?: string }) => {
      const id = nextId.current++;
      setToasts((prev) => [...prev.slice(-3), { id, title, description: opts?.description, tone: opts?.tone ?? "success" }]);
      window.setTimeout(() => dismiss(id), 4500);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2 sm:right-6 sm:bottom-6" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === "error" ? "alert" : "status"}
            className="animate-toast-in pointer-events-auto flex items-start gap-2.5 rounded-lg border border-line bg-elevated px-3 py-2.5 shadow-pop"
          >
            {TONE_ICON[t.tone]}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-fg">{t.title}</p>
              {t.description && <p className="mt-0.5 text-xs text-muted">{t.description}</p>}
            </div>
            <button
              type="button"
              aria-label={dismissLabel}
              onClick={() => dismiss(t.id)}
              className="-mr-1 -mt-0.5 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
