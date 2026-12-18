import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "./cn";

const badge = cva(
  "inline-flex items-center gap-1 rounded-[3px] border border-line px-1.5 py-0.5 font-mono text-[10px] font-medium leading-tight tabular-nums",
  {
    variants: {
      tone: {
        accent: "border-accent-strong/40 bg-accent/15 text-accent-strong",
        good: "border-good/40 bg-good/15 text-good",
        bad: "border-bad/40 bg-bad/15 text-bad",
        warn: "border-warn/40 bg-warn/15 text-warn",
        muted: "bg-muted/10 text-muted",
        outline: "text-muted",
      },
    },
    defaultVariants: { tone: "muted" },
  },
);

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badge> {}

/** Status/priority chip. Always pair with text — color is never the only signal. */
export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badge({ tone }), className)} {...props} />;
}
