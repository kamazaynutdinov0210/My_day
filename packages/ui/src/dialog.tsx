"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { cn } from "./cn";

const CLOSE_MS = 150;

/**
 * Modal dialog on the native <dialog> element: Esc-to-close, backdrop,
 * and focus containment come from the platform; styling is token-driven.
 * Clicking the backdrop (outside the panel) closes.
 * Entrance: backdrop fade + panel scale(.96)/y6 → 1, var(--t-base);
 * close reverses faster (var(--t-fast), ease-in) before releasing the modal.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  className,
  closeLabel = "Close",
  hideClose = false,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  closeLabel?: string;
  hideClose?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<number | null>(null);
  const suppressNativeClose = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (closeTimer.current !== null) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
      suppressNativeClose.current = false;
      setClosing(false);
      if (!dialog.open) dialog.showModal();
      return;
    }
    if (!dialog.open) return;
    // Reverse faster than the entrance, then release the native modal.
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setClosing(false);
      if (dialog.open) {
        suppressNativeClose.current = true;
        dialog.close();
      }
    }, CLOSE_MS);
    return () => {
      if (closeTimer.current !== null) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
    };
  }, [open]);

  useEffect(
    () => () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  // Browsers may close a modal on repeated Esc without asking. If the owner kept it
  // open (unsaved changes), show it again instead of leaving it open but invisible.
  useEffect(() => {
    if (open && ref.current && !ref.current.open) ref.current.showModal();
  });

  const onBackdropMouseDown = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget) onClose();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={title ? titleId : undefined}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (suppressNativeClose.current) {
          suppressNativeClose.current = false;
          return;
        }
        onClose();
      }}
      onMouseDown={onBackdropMouseDown}
      data-closing={closing || undefined}
      className={cn(
        "m-auto max-h-[calc(100dvh-2rem)] w-[min(34rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-line bg-elevated p-0 text-fg shadow-dialog backdrop:bg-black/60",
        closing ? "animate-dialog-out" : "animate-dialog-in",
        className,
      )}
    >
      <div className="flex flex-col gap-3 p-3.5">
        {(title || description || !hideClose) && (
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              {title && (
                <h2 id={titleId} className="text-base font-semibold tracking-tight">
                  {title}
                </h2>
              )}
              {description && (
                <p id={descId} className="mt-1 text-sm text-muted">
                  {description}
                </p>
              )}
            </div>
            {!hideClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel}
                className="-mr-1 -mt-1 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors duration-[var(--t-fast)] hover:bg-hover hover:text-fg"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
        )}
        {children}
        {footer && <div className="flex flex-wrap items-center gap-2">{footer}</div>}
      </div>
    </dialog>
  );
}
