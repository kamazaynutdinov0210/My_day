"use client";

import { useState, type ChangeEvent } from "react";
import { cn } from "./cn";

/**
 * Round check with a drawn mark and one pulse when the person ticks it (not when a finished row loads).
 * The real <input type="checkbox"> stays in the DOM for keyboard, forms and tests; it covers 44px on phones.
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
  const [hit, setHit] = useState(false);
  return (
    <span className={cn("relative inline-flex h-6 w-6 shrink-0 items-center justify-center md:h-5 md:w-5", className)}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => {
          setHit(e.target.checked);
          onChange(e);
        }}
        className="peer absolute -inset-2.5 z-10 m-0 size-11 cursor-pointer opacity-0 disabled:cursor-not-allowed md:-inset-2 md:size-9"
      />
      <span
        aria-hidden
        data-checked={checked}
        data-hit={hit && checked}
        className={cn(
          "task-check pointer-events-none flex h-full w-full items-center justify-center",
          "peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-strong",
          "peer-disabled:opacity-60",
        )}
      >
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 md:h-3 md:w-3">
          <path d="M5 12l5 5L20 7" />
        </svg>
      </span>
    </span>
  );
}
