"use client";

import { cn } from "./cn";

/** On or off, applied at once. `label` names it for screen readers. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        // The invisible frame makes the target 44px tall without a bigger switch.
        "relative h-[26px] w-[42px] shrink-0 cursor-pointer rounded-full transition-colors duration-200 before:absolute before:-inset-2.5 before:content-['']",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong",
        "disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-btn" : "bg-control",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute left-[3px] top-[3px] h-5 w-5 rounded-full [transition:transform_0.4s_var(--spring)]",
          checked ? "translate-x-4 bg-btn-fg" : "bg-card",
        )}
      />
    </button>
  );
}
