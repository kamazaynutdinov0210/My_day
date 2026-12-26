"use client";

import { CircleCheck, TriangleAlert, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

export type ToastTone = "success" | "error" | "info";

export interface ToastOptions {
  tone?: ToastTone;
  description?: string;
  /** How long the toast stays; hovering or focusing it pauses the countdown. */
  duration?: number;
  /** One button inside the toast, for example Undo. Pressing it closes the toast. */
  action?: { label: string; onClick: () => void };
  /** Runs once when the toast goes away without its action being pressed. */
  onExpire?: () => void;
}

/** Shows a toast and returns a function that closes it. */
type ShowToast = (title: string, opts?: ToastOptions) => () => void;

interface ToastEntry {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
  action?: ToastOptions["action"];
  leaving?: boolean;
}

const AUTO_DISMISS_MS = 4000;
const LEAVE_MS = 170;

interface TimerState {
  timeout: number;
  startedAt: number;
  remaining: number;
}

const ToastContext = createContext<{ toast: ShowToast }>({ toast: () => () => undefined });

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
  const expiry = useRef(new Map<number, () => void>());

  const clearTimer = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (!t) return;
    window.clearTimeout(t.timeout);
    timers.current.delete(id);
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      const onExpire = expiry.current.get(id);
      expiry.current.delete(id);
      onExpire?.();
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
    const now = performance.now();
    t.remaining = Math.max(1, t.remaining - (now - t.startedAt));
    t.startedAt = now; // a second pause (hover, then focus) must not subtract the same time twice
  }, []);

  const resumeTimer = useCallback(
    (id: number) => {
      const t = timers.current.get(id);
      if (!t) return;
      startTimer(id, t.remaining);
    },
    [startTimer],
  );

  const toast = useCallback<ShowToast>(
    (title, opts) => {
      const id = nextId.current++;
      if (opts?.onExpire) expiry.current.set(id, opts.onExpire);
      setToasts((prev) => {
        // Make room by dropping the oldest toast, but never one that still offers an action.
        const oldest = prev.length > 3 ? prev.find((t) => !t.action) : undefined;
        const entry = { id, title, description: opts?.description, tone: opts?.tone ?? "success", action: opts?.action };
        return [...prev.filter((t) => t !== oldest), entry];
      });
      startTimer(id, opts?.duration ?? AUTO_DISMISS_MS);
      return () => dismiss(id);
    },
    [dismiss, startTimer],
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
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  expiry.current.delete(t.id);
                  t.action?.onClick();
                  dismiss(t.id);
                }}
                className="inline-flex h-7 shrink-0 cursor-pointer items-center rounded-md border border-control px-2.5 text-xs font-medium text-fg transition-colors duration-[var(--t-fast)] hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-strong"
              >
                {t.action.label}
              </button>
            )}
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
