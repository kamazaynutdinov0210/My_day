import type { ReactNode } from "react";
import { cn } from "./cn";

const SIDE = {
  top: "bottom-full left-1/2 mb-2 -translate-x-1/2",
  bottom: "left-1/2 top-full mt-2 -translate-x-1/2",
  right: "left-full top-1/2 ml-2 -translate-y-1/2",
  /** For something near the right edge of the window: they grow to the left, so a long text never widens the page. */
  "top-end": "bottom-full right-0 mb-2",
  "bottom-end": "right-0 top-full mt-2",
} as const;

/**
 * Hover/focus tooltip bubble. The trigger keeps its own accessible name
 * (e.g. aria-label on an icon button); the bubble is supplementary and
 * exposed with role="tooltip" when visible. Touch screens never show it.
 */
export function Tooltip({
  label,
  children,
  className,
  side = "top",
}: {
  label: string;
  children: ReactNode;
  className?: string;
  side?: keyof typeof SIDE;
}) {
  return (
    <span className={cn("group/tooltip relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute z-50 whitespace-nowrap rounded-[10px] border border-line bg-card px-2.5 py-1 text-xs font-medium text-fg opacity-0 shadow-pop transition-opacity duration-150",
          "group-hover/tooltip:opacity-100 group-has-[:focus-visible]/tooltip:opacity-100 max-md:hidden",
          SIDE[side],
        )}
      >
        {label}
      </span>
    </span>
  );
}
