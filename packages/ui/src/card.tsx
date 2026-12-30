import type { HTMLAttributes } from "react";
import { cn } from "./cn";

/** A panel: rounded, slightly see-through, lit on the edge that faces the sun (`.pane` in globals.css). */
export function Card({ as: Tag = "section", className, ...props }: HTMLAttributes<HTMLElement> & { as?: "section" | "li" }) {
  return <Tag className={cn("pane min-w-0 rounded-xl px-4 py-3.5 text-fg md:rounded-lg md:px-5 md:py-[18px]", className)} {...props} />;
}

/** Title on the left, whatever belongs to it on the right. */
export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex min-h-8 items-center justify-between gap-3", className)} {...props} />;
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn("text-[17px] font-semibold leading-snug tracking-[-0.01em] md:text-[15px]", className)} {...props} />;
}

/** A link or a small button at the end of a heading line; tall enough for a finger on phones. */
export const cardLinkClass =
  "-mr-2 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 text-sm font-medium text-accent-strong hover:underline max-md:-my-3 max-md:min-h-11 md:min-h-6 md:text-[13px]";

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-[13px] leading-normal text-muted", className)} {...props} />;
}
