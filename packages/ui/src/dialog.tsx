"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { cn } from "./cn";
import { useCarryToasts } from "./toast";

/** Longer than both exits in globals.css (dialog-out, sheet-out), so neither is cut off. */
const CLOSE_MS = 230;
/** How far the sheet has to be pulled down before letting go closes it. */
const PULL_PX = 90;

/**
 * Modal dialog on the native <dialog> element: Esc-to-close, backdrop,
 * and focus containment come from the platform; styling is token-driven.
 * On phones it is a sheet that comes up from the bottom and can be pulled down to close.
 * Clicking the backdrop (outside the panel) closes.
 */
export function Dialog({
  open,
  onClose,
  onClosed,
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
  /** After the closing movement: nothing of the dialog is on the screen any more. */
  onClosed?: () => void;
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
  const pullFrom = useRef<number | null>(null);
  const wasShown = useRef(false);
  const closed = useRef(onClosed);
  closed.current = onClosed;
  const [, recheck] = useState(0);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const gone = () => {
      if (!wasShown.current) return;
      wasShown.current = false;
      closed.current?.();
    };
    if (open) {
      wasShown.current = true;
      if (closeTimer.current !== null) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
      suppressNativeClose.current = false;
      setClosing(false);
      if (!dialog.open) dialog.showModal();
      return;
    }
    if (!dialog.open) return gone();
    // Reverse faster than the entrance, then release the native modal.
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setClosing(false);
      dialog.style.translate = "";
      if (dialog.open) {
        suppressNativeClose.current = true;
        dialog.close();
      }
      gone();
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

  useCarryToasts(ref, open);

  // Browsers may close a modal on repeated Esc without asking. If the owner kept it
  // open (unsaved changes), show it again instead of leaving it open but invisible.
  useEffect(() => {
    if (open && ref.current && !ref.current.open) ref.current.showModal();
  });

  const onBackdropMouseDown = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget) onClose();
  };

  const pull = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      pullFrom.current = e.clientY;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (pullFrom.current === null || !ref.current) return;
      ref.current.style.translate = `0 ${Math.max(0, e.clientY - pullFrom.current)}px`;
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      const from = pullFrom.current;
      pullFrom.current = null;
      if (from === null || !ref.current) return;
      if (e.clientY - from > PULL_PX) onClose();
      // Not far enough, or the owner keeps it open to ask about unsaved changes: spring back.
      if (ref.current.dataset.closing === undefined) ref.current.style.translate = "";
    },
    onPointerCancel: () => {
      pullFrom.current = null;
      if (ref.current) ref.current.style.translate = "";
    },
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
        // An owner that keeps it open changes nothing, so the effect above has to be asked to look again.
        recheck((n) => n + 1);
      }}
      onMouseDown={onBackdropMouseDown}
      data-closing={closing || undefined}
      className={cn(
        "overflow-y-auto overscroll-contain border border-line bg-card p-0 text-fg shadow-dialog",
        "mx-0 mb-0 mt-auto max-h-[92dvh] w-full max-w-none rounded-t-[30px] border-b-0",
        // The strip under the sheet's buttons that belongs to the phone's home bar. Nothing scrolls through it.
        "after:sticky after:bottom-0 after:z-[1] after:block after:h-[env(safe-area-inset-bottom)] after:bg-card after:content-[''] md:after:hidden",
        "md:m-auto md:max-h-[calc(100dvh-2rem)] md:w-[min(34rem,calc(100vw-2rem))] md:rounded-xl md:border-b",
        closing ? "animate-dialog-out" : "animate-dialog-in",
        className,
      )}
    >
      <div aria-hidden className="flex touch-none justify-center pb-1 pt-2.5 md:hidden" {...pull}>
        <span className="h-1 w-[38px] rounded-full bg-control" />
      </div>
      <div className="flex flex-col gap-4 px-5 pb-6 pt-2 md:p-6">
        {(title || description || !hideClose) && (
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              {title && (
                <h2 id={titleId} className="text-xl font-semibold leading-snug tracking-[-0.018em] md:text-lg">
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
                className="-mr-2 -mt-1.5 inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition-colors duration-200 hover:bg-hover hover:text-fg md:-mr-1.5 md:h-9 md:w-9"
              >
                <X className="h-[18px] w-[18px]" aria-hidden />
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
