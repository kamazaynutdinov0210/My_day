import type { CSSProperties, ReactNode } from "react";
import { cn } from "./cn";

/**
 * Progress ring. `value` is 0 to 1. Give it a `label` when nothing next to it says the number;
 * without one the drawing is hidden from screen readers. `tip` puts a bead on the end of the line,
 * `sun` makes this ring the place where the light of the scene settles ("dim" while paused).
 */
export function Ring({
  value,
  size,
  width,
  color = "rgb(var(--accent))",
  label,
  tip = false,
  sun,
  className,
  children,
}: {
  value: number;
  size: number;
  width: number;
  color?: string;
  label?: string;
  tip?: boolean;
  sun?: "on" | "dim";
  /** Set a width here to draw it larger or smaller than `size`; the proportions stay. */
  className?: string;
  children?: ReactNode;
}) {
  const part = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  const mid = size / 2;
  const radius = (size - width) / 2;
  const length = 2 * Math.PI * radius;
  return (
    <span
      className={cn("relative inline-grid aspect-square w-[var(--ring)] shrink-0 place-items-center", className)}
      style={{ "--ring": `${size}px` } as CSSProperties}
      {...(label ? { role: "progressbar", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(part * 100) } : {})}
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 h-full w-full -rotate-90 overflow-visible" aria-hidden>
        <circle cx={mid} cy={mid} r={radius} fill="none" stroke="rgb(var(--track))" strokeWidth={width} />
        <circle
          data-draw
          data-sun={sun}
          cx={mid}
          cy={mid}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={width}
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - part)}
          // A round cap would show a dot at zero.
          opacity={part === 0 ? 0 : 1}
          className="[transition:stroke-dashoffset_0.8s_var(--ease)]"
        />
        {tip && (
          <g data-tip className="[transition:transform_0.8s_var(--ease)]" style={{ transformOrigin: `${mid}px ${mid}px`, transform: `rotate(${part * 360}deg)` }}>
            <circle cx={size - width / 2} cy={mid} r={width * 0.95} fill={color} stroke="rgb(var(--card))" strokeWidth={width * 0.3} />
          </g>
        )}
      </svg>
      {children && <span className="relative">{children}</span>}
    </span>
  );
}
