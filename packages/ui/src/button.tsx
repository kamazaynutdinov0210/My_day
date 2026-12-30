import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "./cn";

/** Pill buttons. On phones every size is a full touch target; from `md` up they tighten for the mouse. */
export const buttonClass = cva(
  "inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-[7px] rounded-full font-medium whitespace-nowrap " +
    "[transition:background-color_0.2s,border-color_0.2s,color_0.2s,filter_0.2s,transform_0.35s_var(--spring)] active:scale-[0.96] " +
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong " +
    "disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        // Brighter instead of see-through: over a dark panel that would take contrast from the text.
        primary: "bg-btn text-btn-fg hover:brightness-110",
        secondary: "bg-elevated text-fg hover:bg-hover",
        destructive: "border border-bad/70 bg-bad/10 text-bad hover:bg-bad/20 hover:text-fg",
        ghost: "text-fg-2 hover:bg-hover hover:text-fg",
        outline: "border border-control bg-transparent text-fg hover:bg-hover",
      },
      size: {
        sm: "h-10 px-4 text-sm md:h-[34px] md:px-3.5 md:text-[13px]",
        md: "h-11 px-5 text-[15px] md:h-[38px] md:px-[17px] md:text-[13.5px]",
        lg: "h-[52px] px-7 text-[15.5px]",
        icon: "h-11 w-11 md:h-9 md:w-9",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonClass> {}

export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonClass({ variant, size }), className)} {...props} />;
}
