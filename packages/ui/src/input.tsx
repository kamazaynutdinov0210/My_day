import type { ComponentProps } from "react";
import { cn } from "./cn";

export const fieldBase =
  "w-full rounded-md border border-control bg-input text-fg placeholder:text-muted " +
  // 16px on phones: smaller text makes iOS zoom into the field.
  "text-base md:text-[13.5px] " +
  "transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong " +
  "disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-bad";

/**
 * Shared field styling, also for native controls that are not the Input/Textarea
 * components themselves (for example <select>). One focus treatment everywhere.
 */
export const fieldClass = `h-12 px-3.5 md:h-[38px] md:px-[13px] ${fieldBase}`;

export function Input({ className, type = "text", ...props }: ComponentProps<"input">) {
  return <input type={type} className={cn(fieldClass, className)} {...props} />;
}
