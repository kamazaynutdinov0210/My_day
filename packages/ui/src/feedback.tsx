import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn("animate-pulse rounded-md bg-raised motion-reduce:animate-none", className)} {...props} />;
}

export function Progress({ value, label, className }: { value: number; label: string; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-raised", className)}>
      <div className="h-full rounded-full bg-accent transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${v}%` }} />
    </div>
  );
}

/** Empty and error states tell the person what happened and what to do next. */
export function StateMessage({ title, hint, action, tone = "empty", icon, align = "start" }: {
  title: string; hint?: string; action?: ReactNode; tone?: "empty" | "error";
  icon?: ReactNode; align?: "start" | "center";
}) {
  return (
    <div role={tone === "error" ? "alert" : "status"}
      className={cn("flex flex-col gap-1 py-4", align === "center" ? "items-center text-center" : "items-start")}>
      {icon && (
        <div className={cn("mb-2 flex h-10 w-10 items-center justify-center rounded-md border border-line bg-raised", tone === "error" ? "text-bad" : "text-accent-strong")}>
          {icon}
        </div>
      )}
      <p className={cn("text-sm font-medium", tone === "error" ? "text-bad" : "text-fg")}>{title}</p>
      {hint && <p className="text-sm text-muted">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
