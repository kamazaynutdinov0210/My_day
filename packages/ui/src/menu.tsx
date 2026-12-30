"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "./cn";

/** Shared styling for elements rendered with role="menuitem" (or menuitemradio) inside a DropdownMenu. */
export const menuItemClass =
  "flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2 text-left text-[15px] text-fg transition-colors hover:bg-hover focus:bg-hover focus-visible:outline-none md:min-h-9 md:py-1.5 md:text-[13.5px]";

const GAP = 8;

/**
 * Accessible dropdown menu: button trigger (aria-haspopup/expanded),
 * Escape closes and refocuses the trigger, the arrow keys move between items,
 * Tab and outside click close. Items are caller-rendered elements with
 * role="menuitem" or "menuitemradio" using `menuItemClass`.
 * The panel is placed against the window, so a scrolling or folded parent cannot cut it off.
 */
export function DropdownMenu({
  triggerLabel,
  trigger,
  children,
  align = "end",
  side = "bottom",
  className,
  triggerClassName,
}: {
  triggerLabel: string;
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "end";
  side?: "top" | "bottom";
  className?: string;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const r = triggerRef.current.getBoundingClientRect();
    setPlace({
      ...(side === "top" ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }),
      ...(align === "end" ? { right: Math.max(GAP, document.documentElement.clientWidth - r.right) } : { left: Math.max(GAP, r.left) }),
      ["--from" as string]: side === "top" ? "6px" : "-6px",
      transformOrigin: `${side === "top" ? "bottom" : "top"} ${align === "end" ? "right" : "left"}`,
    });
  }, [open, side, align]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, { passive: true });
    // Move focus into the menu so keyboard users land on the first item.
    menuRef.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close);
    };
  }, [open]);

  const close = (focusTrigger: boolean) => {
    setOpen(false);
    if (focusTrigger) triggerRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
      return;
    }
    if (e.key === "Tab") {
      setOpen(false);
      return;
    }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? [],
    );
    if (items.length === 0) return;
    e.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    // From outside the list, "up" starts at the last item.
    items[(Math.max(index, step === 1 ? -1 : 0) + step + items.length) % items.length]?.focus();
  };

  return (
    <div ref={rootRef} className={cn("relative inline-flex", className)} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong",
          triggerClassName,
        )}
      >
        {trigger}
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={triggerLabel}
          onClick={(e) => {
            // Picking an item closes the menu; a click between the items does not.
            if ((e.target as HTMLElement).closest('[role="menuitem"]')) setOpen(false);
          }}
          style={place}
          className="animate-dropdown-in fixed z-50 max-h-[calc(100dvh-5rem)] min-w-56 overflow-y-auto rounded-2xl border border-line bg-card p-1.5 shadow-pop md:rounded-[18px]"
        >
          {children}
        </div>
      )}
    </div>
  );
}
