"use client";

import { CircleCheck, TriangleAlert, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";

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
const LEAVE_MS = 210;

interface TimerState {
  timeout: number;
  startedAt: number;
  remaining: number;
}

interface ToastApi {
  toast: ShowToast;
  /** Draws the notes inside this dialog, until the returned function is called. */
  carry: (dialog: HTMLElement) => () => void;
}

const ToastContext = createContext<ToastApi>({ toast: () => () => undefined, carry: () => () => undefined });

export const useToast = () => useContext(ToastContext);

/** While a modal dialog is open, everything outside it is blocked for the mouse, the keyboard and screen readers. So it carries the notes. */
export function useCarryToasts(dialog: RefObject<HTMLElement | null>, open: boolean) {
  const { carry } = useContext(ToastContext);
  useEffect(() => {
    if (open && dialog.current) return carry(dialog.current);
  }, [open, dialog, carry]);
}

// The toast is drawn in the inverse of the page, so its icons follow the text colour.
const TONE_ICON = {
  success: <CircleCheck className="h-[18px] w-[18px] shrink-0" aria-hidden />,
  error: <TriangleAlert className="h-[18px] w-[18px] shrink-0" aria-hidden />,
  info: <Info className="h-[18px] w-[18px] shrink-0" aria-hidden />,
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

  const [dialogs, setDialogs] = useState<HTMLElement[]>([]);
  const carry = useCallback((dialog: HTMLElement) => {
    setDialogs((prev) => [...prev, dialog]);
    return () => setDialogs((prev) => prev.filter((d) => d !== dialog));
  }, []);

  // An open dialog lies above the whole page. As a popover the notes lie on that same top layer, not cut off by the
  // dialog around them, and the one that was shown last is in front.
  const home = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const newest = toasts.at(-1)?.id;
  const dialog = dialogs.at(-1);
  useEffect(() => {
    const box = host.current;
    const place = dialog ?? home.current;
    if (!box || !place) return;
    if (box.parentNode !== place) place.append(box);
    // Set here and not below: where popovers are unknown the notes must simply stay visible.
    if (typeof box.showPopover !== "function") return;
    box.popover = "manual";
    if (!box.matches(":popover-open")) box.showPopover();
    else if (newest !== undefined && document.querySelector("dialog[open]")) {
      box.hidePopover();
      box.showPopover();
    }
  }, [newest, dialog]);

  const api = useMemo(() => ({ toast, carry }), [toast, carry]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div ref={home}>
        <div
          ref={host}
          // On phones a dialog is a sheet with its buttons at the bottom, so there the notes come to the top.
          className="pointer-events-none fixed inset-auto bottom-[calc(var(--dock,0px)+0.75rem)] left-1/2 z-[100] m-0 flex w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2 overflow-visible border-0 bg-transparent p-0 md:bottom-7 max-md:[dialog_&]:bottom-auto max-md:[dialog_&]:top-[calc(env(safe-area-inset-top,0px)+0.75rem)]"
          aria-live="polite"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              role={t.tone === "error" ? "alert" : "status"}
              className={`${t.leaving ? "animate-toast-out" : "animate-toast-in"} pointer-events-auto mx-auto flex min-h-[50px] max-w-full items-center gap-3 rounded-[25px] bg-fg py-2 pl-5 pr-2 text-bg shadow-pop`}
              onMouseEnter={() => pauseTimer(t.id)}
              onMouseLeave={() => resumeTimer(t.id)}
              onFocus={() => pauseTimer(t.id)}
              onBlur={() => resumeTimer(t.id)}
            >
              {TONE_ICON[t.tone]}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{t.title}</p>
                {t.description && <p className="mt-0.5 text-[13px] leading-snug opacity-80">{t.description}</p>}
              </div>
              {t.action && (
                <button
                  type="button"
                  onClick={() => {
                    expiry.current.delete(t.id);
                    t.action?.onClick();
                    dismiss(t.id);
                  }}
                  className="inline-flex h-10 shrink-0 cursor-pointer items-center rounded-full bg-bg/15 px-4 text-sm font-semibold transition-colors duration-200 hover:bg-bg/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current md:h-[34px]"
                >
                  {t.action.label}
                </button>
              )}
              <button
                type="button"
                aria-label={dismissLabel}
                onClick={() => dismiss(t.id)}
                className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-80 transition-[opacity,background-color] duration-200 hover:bg-bg/15 hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current md:h-[34px] md:w-[34px]"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
          ))}
        </div>
      </div>
    </ToastContext.Provider>
  );
}
