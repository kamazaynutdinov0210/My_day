import type { HTMLAttributes } from "react";
import { cn } from "./cn";

/** Flat surface card with a 1px hairline border on the theme tokens (MASTER.md). */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-lg border border-line bg-card text-fg",
        "transition-[transform,border-color,box-shadow] duration-[var(--t-fast)] ease-[var(--ease)]",
        "hover:-translate-y-0.5 hover:border-muted/60 hover:shadow-card active:translate-y-0",
        "motion-reduce:hover:translate-y-0 motion-reduce:active:translate-y-0",
        className,
      )}
      {...props}
    />
  );
}

/** Dense ~33px card header: hairline bottom rule, tight padding, 13px title. */
export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col justify-center gap-0.5 border-b border-line px-3 py-2", className)} {...props} />;
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("text-[13px] font-semibold leading-tight tracking-tight", className)} {...props} />;
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-xs text-muted", className)} {...props} />;
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-3", className)} {...props} />;
}

export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex items-center border-t border-line px-3 py-2", className)} {...props} />;
}
