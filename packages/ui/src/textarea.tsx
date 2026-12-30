"use client";

import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";
import { cn } from "./cn";
import { fieldBase } from "./input";

/** With `grow` the field is as tall as its text; give it a max height where that could become too much. */
export function Textarea({ className, grow = false, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { grow?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // Browsers without field-sizing: measure the text instead.
  useLayoutEffect(() => {
    const field = ref.current;
    if (!grow || !field || (typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content"))) return;
    field.style.height = "auto";
    if (field.scrollHeight) field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  }, [grow, props.value]);

  return (
    <textarea
      ref={ref}
      className={cn(fieldBase, "px-3.5 py-2.5 leading-normal md:px-[13px] md:py-2", grow && "resize-none [field-sizing:content]", className)}
      {...props}
    />
  );
}
