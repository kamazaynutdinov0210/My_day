"use client";

import { CircleCheck, TriangleAlert, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

export type ToastTone = "success" | "error" | "info";

interface ToastEntry {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
  leaving?: boolean;
}

const AUTO_DISMISS_MS = 4000;
const LEAVE_MS = 170;

interface TimerState {
  timeout: number;
  startedAt: number;
  remaining: number;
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
  const timers = useRef(new Map<number, TimerState>());

  const clearTimer = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (!t) return;
    window.clearTimeout(t.timeout);
    timers.current.delete(id);
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, LEAVE_MS);
    },
    [clearTimer],
  );

  const startTimer = useCallback(
    (id: number, ms: number) => {
      clearTimer(id);
      const timeout = window.setTimeout(() => dismiss(id), ms);
      timers.current.set(id, { timeout, startedAt: performance.now(), remaining: ms });
    },
    [clearTimer, dismiss],
  );

  // Pause auto-dismiss while hovered/focused; resume with the remaining time.
  const pauseTimer = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (!t) return;
    window.clearTimeout(t.timeout);
    t.remaining = Math.max(0, t.remaining - (performance.now() - t.startedAt));
    timers.current.set(id, t);
  }, []);

  const resumeTimer = useCallback(
    (id: number) => {
      const t = timers.current.get(id);
      if (!t || t.remaining <= 0) return;
      startTimer(id, t.remaining);
    },
    [startTimer],
  );

  const toast = useCallback(
    (title: string, opts?: { tone?: ToastTone; description?: string }) => {
      const id = nextId.current++;
      setToasts((prev) => [...prev.slice(-3), { id, title, description: opts?.description, tone: opts?.tone ?? "success" }]);
      startTimer(id, AUTO_DISMISS_MS);
    },
    [startTimer],
  );

  useEffect(
    () => () => {
      for (const t of timers.current.values()) window.clearTimeout(t.timeout);
      timers.current.clear();
    },
    [],
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2 sm:right-6 sm:bottom-6" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === "error" ? "alert" : "status"}
            className={`${t.leaving ? "animate-toast-out" : "animate-toast-in"} pointer-events-auto flex items-start gap-2.5 rounded-lg border border-line bg-elevated px-3 py-2.5 shadow-pop`}
            onMouseEnter={() => pauseTimer(t.id)}
            onMouseLeave={() => resumeTimer(t.id)}
            onFocus={() => pauseTimer(t.id)}
            onBlur={() => resumeTimer(t.id)}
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
              className="-mr-1 -mt-0.5 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors duration-[var(--t-fast)] hover:bg-hover hover:text-fg"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
