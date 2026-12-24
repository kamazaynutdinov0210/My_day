"use client";

import type { ChangeEvent } from "react";
import { cn } from "./cn";

/**
 * Native checkbox with a drawn check mark (SVG stroke-dashoffset, 240ms + 60ms delay).
 * The real <input type="checkbox"> stays in the DOM for keyboard, forms and tests.
 */
export function TaskCheckbox({
  checked,
  onChange,
  disabled,
  label,
  className,
}: {
  checked: boolean;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  label: string;
  className?: string;
}) {
  return (
    <span className={cn("relative inline-flex h-4 w-4 shrink-0 items-center justify-center", className)}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={onChange}
        className="peer absolute -inset-1 z-10 m-0 size-6 cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
      <span
        aria-hidden
        data-checked={checked}
        className={cn(
          "task-check pointer-events-none flex h-4 w-4 items-center justify-center",
          "peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-strong",
          "peer-disabled:opacity-50",
        )}
      >
        <svg viewBox="0 0 24 24" className="h-3 w-3">
          <path d="M5 12l5 5L20 7" />
        </svg>
      </span>
    </span>
  );
}
