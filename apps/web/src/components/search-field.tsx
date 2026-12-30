import { Input, cn } from "@my-day/ui";
import { Search } from "lucide-react";
import type { ComponentProps } from "react";

/** A search box with its icon. `label` names it for screen readers. */
export function SearchField({ label, className, ...props }: { label: string } & ComponentProps<"input">) {
  return (
    <span className={cn("relative block min-w-0", className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-2" aria-hidden />
      <Input type="search" aria-label={label} className="pl-10 md:pl-10" {...props} />
    </span>
  );
}
