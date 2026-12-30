import { cn } from "@my-day/ui";

/** A number that rolls to its new value (lib/motion.ts does the movement; without it the text just changes). */
export function Roll({ children, className }: { children: number | string; className?: string }) {
  return (
    <span data-roll className={cn("relative inline-block whitespace-nowrap tabular-nums", className)}>
      <span className="inline-block">{String(children)}</span>
    </span>
  );
}
