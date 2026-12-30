import { cn } from "@my-day/ui";
import type { LucideIcon } from "lucide-react";

export interface ChipOption {
  value: string;
  label: string;
}

/** A choice that looks like a pill. The native select lies over it, so phones open their own picker and keyboards just work. */
export function ChipSelect({
  label,
  icon: Icon,
  phoneIcon: PhoneIcon,
  value,
  onChange,
  options,
  className,
}: {
  /** Names the choice for screen readers. */
  label: string;
  icon?: LucideIcon;
  /** For a filter: phones show only this icon until something is chosen. */
  phoneIcon?: LucideIcon;
  value: string;
  onChange: (value: string) => void;
  options: ChipOption[];
  className?: string;
}) {
  const bare = PhoneIcon !== undefined && value === "";
  return (
    <span
      className={cn(
        "relative inline-flex h-11 max-w-full shrink-0 items-center gap-2 rounded-full bg-elevated px-4 text-sm font-medium transition-colors duration-200 hover:bg-hover md:h-[38px] md:px-3.5 md:text-[13px]",
        "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-strong",
        bare && "max-md:w-11 max-md:justify-center max-md:bg-transparent max-md:px-0",
        className,
      )}
    >
      {bare && <PhoneIcon className="h-[21px] w-[21px] shrink-0 md:hidden" aria-hidden />}
      {Icon && <Icon className={cn("h-[15px] w-[15px] shrink-0", bare && "max-md:hidden")} aria-hidden />}
      <span aria-hidden className={cn("truncate", bare && "max-md:hidden")}>
        {options.find((o) => o.value === value)?.label ?? label}
      </span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none bg-card text-base text-fg opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  );
}
