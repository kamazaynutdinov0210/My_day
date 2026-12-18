import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "./cn";

const badge = cva("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs font-medium tabular-nums", {
  variants: {
    tone: {
      accent: "bg-accent/15 text-accent-strong",
      good: "bg-good/15 text-good",
      bad: "bg-bad/15 text-bad",
      warn: "bg-warn/15 text-warn",
      muted: "bg-muted/10 text-muted",
      outline: "border border-line text-muted",
    },
  },
  defaultVariants: { tone: "muted" },
});

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badge> {}

/** Status/priority chip. Always pair with text — color is never the only signal. */
export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badge({ tone }), className)} {...props} />;
}
