import { cn } from "@my-day/ui";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * One thing in a plain list: its name, what is known about it, its state and a button.
 * On phones the state follows the details, on wider screens it stands at the end of the line.
 */
export function ListRow({
  icon: Icon,
  title,
  note,
  state,
  action,
  className,
}: {
  icon: LucideIcon;
  title: ReactNode;
  note?: ReactNode;
  state?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <li
      data-row
      className={cn(
        "relative grid min-h-[62px] grid-cols-[auto_minmax(0,1fr)_auto] content-center items-center gap-x-3 border-line py-2.5 md:min-h-14 md:grid-cols-[auto_minmax(0,1fr)_auto_auto] md:gap-x-3.5 md:py-2 [&+&]:border-t",
        className,
      )}
    >
      <Icon className="row-span-2 h-5 w-5 md:h-[18px] md:w-[18px]" strokeWidth={1.75} aria-hidden />
      <div className="col-start-2 min-w-0 break-words text-[15px] font-medium md:text-sm">{title}</div>
      <div className="col-start-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 md:contents">
        <div className="min-w-0 break-words text-[13px] text-fg-2 md:col-start-2">{note}</div>
        <div className={cn("flex shrink-0 justify-end gap-1.5 empty:hidden md:col-start-3 md:row-span-2 md:row-start-1", !action && "md:col-span-2")}>{state}</div>
      </div>
      <div className="col-start-3 row-span-2 row-start-1 flex empty:hidden md:col-start-4">{action}</div>
    </li>
  );
}

/** The word between two parts of a list. */
export function ListHeading({ children }: { children: ReactNode }) {
  return (
    <li data-row data-out="none" className="pb-1 pt-4 text-[13px] font-semibold text-fg-2 md:text-[12.5px]">
      {children}
    </li>
  );
}
