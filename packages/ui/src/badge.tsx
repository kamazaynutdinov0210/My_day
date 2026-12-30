import type { CSSProperties, HTMLAttributes } from "react";
import { cn } from "./cn";

/** Fill class per tone; also used for the bars and dots that belong to a tone. */
export const toneFill = {
  accent: "bg-accent",
  good: "bg-tint-good",
  warn: "bg-tint-warn",
  bad: "bg-tint-bad",
  info: "bg-tint-info",
  prio: "bg-tint-prio",
  muted: "bg-control",
} as const;

export type Tone = keyof typeof toneFill;

/** The same colours as "R G B" channels, for drawings and event blocks: rgb(${toneVar.info}). */
export const toneVar: Record<Tone, string> = {
  accent: "var(--accent)",
  good: "var(--tint-good)",
  warn: "var(--tint-warn)",
  bad: "var(--tint-bad)",
  info: "var(--tint-info)",
  prio: "var(--tint-prio)",
  muted: "var(--control)",
};

/** For a pale fill, color-mix(in srgb, rgb(var(--c)) 24%, rgb(var(--base))): the tone and what it is mixed into. */
export const toneMix = (tone: Tone) => ({ "--c": toneVar[tone], "--base": tone === "info" || tone === "prio" ? "var(--cool)" : "var(--card)" }) as CSSProperties;

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: Tone | "outline";
}

/** Status or priority chip: a coloured dot and a word. The text always keeps the text colour, so it stays readable. */
export function Badge({ className, tone = "muted", children, ...props }: BadgeProps) {
  const plain = tone === "muted" || tone === "outline";
  return (
    <span
      className={cn(
        "inline-flex h-6 max-w-full items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium text-fg",
        tone === "outline" ? "border border-line" : "bg-elevated",
        className,
      )}
      {...props}
    >
      {!plain && <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", toneFill[tone])} />}
      {children}
    </span>
  );
}
