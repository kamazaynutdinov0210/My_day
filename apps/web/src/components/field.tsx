import { cn } from "@my-day/ui";
import { cloneElement, useId, type ReactElement } from "react";

interface ControlProps {
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

/**
 * A form control with its name above it and its error below. With `line`, phones show name and value side by side.
 * The error is linked with aria-describedby (not nested in the label), so the field keeps its name.
 */
export function Field({
  label,
  error,
  line = false,
  className,
  children,
}: {
  label: string;
  error?: string;
  line?: boolean;
  className?: string;
  children: ReactElement<ControlProps>;
}) {
  const id = useId();
  return (
    <div className={cn("min-w-0 text-sm", line && "form-line", className)}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] text-fg-2 md:text-[12.5px]">
        {label}
      </label>
      {cloneElement(children, { id, ...(error ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {}) })}
      {error && (
        <span id={`${id}-error`} role="alert" className="mt-1 block text-[13px] text-bad">
          {error}
        </span>
      )}
    </div>
  );
}
