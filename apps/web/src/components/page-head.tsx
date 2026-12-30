import { cn } from "@my-day/ui";
import type { ReactNode } from "react";

export const pageTitleClass = "text-[26px] font-semibold leading-tight tracking-[-0.022em] md:text-2xl";

/** Title of a page and the controls that belong to all of it. It lies on the scene, not on a panel. */
export function PageHead({ title, note, children, className }: { title: ReactNode; note?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div data-rise className={cn("mb-3.5 flex min-h-11 flex-wrap items-center gap-x-2.5 gap-y-2 md:mb-4 md:min-h-10", className)}>
      {/* On phones as high as an icon button, so that the title stands at the same place on pages without one. */}
      <h1 className={cn(pageTitleClass, "max-md:py-[5.75px]")}>{title}</h1>
      {note && <p className="on-scene text-sm">{note}</p>}
      {children}
    </div>
  );
}
