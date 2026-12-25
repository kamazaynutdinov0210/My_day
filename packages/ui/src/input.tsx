import type { InputHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cn } from "./cn";

/**
 * Shared field styling for native controls that are not the Input/Textarea
 * components themselves (e.g. <select>). One focus treatment everywhere:
 * visible 2px accent-strong ring, bad border when aria-invalid.
 */
export const fieldClass =
  "h-9 w-full rounded-md border border-control bg-input px-3 text-sm text-fg placeholder:text-muted " +
  "transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong " +
  "disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-bad";

export function Input({ className, type = "text", ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input type={type} className={cn(fieldClass, className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "w-full rounded-md border border-control bg-input px-3 py-2 text-sm text-fg placeholder:text-muted " +
          "transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong " +
          "disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-bad",
        className,
      )}
      {...props}
    />
  );
}
