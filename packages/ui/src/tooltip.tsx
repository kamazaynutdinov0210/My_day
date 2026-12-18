import type { ReactNode } from "react";
import { cn } from "./cn";

/**
 * Hover/focus tooltip bubble. The trigger keeps its own accessible name
 * (e.g. aria-label on an icon button); the bubble is supplementary and
 * exposed with role="tooltip" when visible.
 */
export function Tooltip({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <span className={cn("group/tooltip relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md border border-line bg-elevated px-2 py-1 text-[11px] font-normal text-fg opacity-0 shadow-pop transition-opacity duration-150 group-hover/tooltip:opacity-100 group-focus-within/tooltip:opacity-100"
      >
        {label}
      </span>
    </span>
  );
}
