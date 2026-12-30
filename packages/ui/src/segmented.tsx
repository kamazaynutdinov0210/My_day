"use client";

import type { ReactNode } from "react";
import { cn } from "./cn";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

/** One choice out of a few, side by side. The marker glides to the picked one (`data-pick`, lib/motion.ts). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: readonly SegmentedOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  /** Names the group for screen readers. */
  label: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} data-pick="pill" className={cn("flex w-full rounded-full bg-sidebar p-[3px] md:inline-flex md:w-auto", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-10 min-w-0 flex-auto cursor-pointer truncate rounded-full px-1 text-center text-sm font-medium text-fg-2 transition-colors duration-200 hover:text-fg aria-pressed:text-fg",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-strong disabled:cursor-not-allowed disabled:opacity-50",
            "md:h-[30px] md:flex-none md:px-[13px] md:text-[13px]",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
