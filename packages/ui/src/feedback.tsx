import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

/** Shimmer placeholder; callers reserve the final box size to avoid layout shift. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn("skeleton-shimmer rounded-md", className)} {...props} />;
}

export function Progress({ value, label, className }: { value: number; label: string; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-track", className)}
    >
      <div
        data-grow="x"
        className="h-full rounded-full bg-accent [transform-origin:0_50%] [transition:width_0.6s_var(--ease)]"
        style={{ width: `${v}%` }}
      />
    </div>
  );
}

/** Empty and error states tell the person what happened and what to do next. */
export function StateMessage({
  title,
  hint,
  action,
  tone = "empty",
  icon,
  align = "start",
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  tone?: "empty" | "error";
  icon?: ReactNode;
  align?: "start" | "center";
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex flex-col gap-1 py-4", align === "center" ? "items-center text-balance py-10 text-center" : "items-start")}
    >
      {icon && (
        <div className={cn("mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-elevated", tone === "error" ? "text-bad" : "text-accent-strong")}>
          {icon}
        </div>
      )}
      <p className={cn("text-[15px] font-medium md:text-sm", tone === "error" ? "text-bad" : "text-fg")}>{title}</p>
      {hint && <p className="max-w-[56ch] text-[13px] leading-normal text-muted [overflow-wrap:anywhere]">{hint}</p>}
      {action && <div className="mt-2.5">{action}</div>}
    </div>
  );
}
