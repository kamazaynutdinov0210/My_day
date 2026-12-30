"use client";

import { buttonClass, cn } from "@my-day/ui";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

const HOLD_MS = 900;

/**
 * Acts after it has been held down, so a stray tap does nothing. The fill shows how long is left.
 * With the keyboard or a screen reader one press is enough: there is no stray tap to guard against.
 */
export function HoldButton({ onHold, disabled, children }: { onHold: () => void; disabled?: boolean; children: ReactNode }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(0);
  const cancel = () => {
    window.clearTimeout(timer.current);
    setHolding(false);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <button
      type="button"
      disabled={disabled}
      data-holding={holding}
      style={{ "--hold": `${HOLD_MS}ms` } as CSSProperties}
      className={cn(buttonClass({ variant: "secondary", size: "lg" }), "hold")}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        setHolding(true);
        timer.current = window.setTimeout(() => {
          setHolding(false);
          onHold();
        }, HOLD_MS);
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      // Clicks that come from a key or a screen reader have no click count.
      onClick={(e) => {
        if (e.detail === 0) onHold();
      }}
    >
      <i aria-hidden />
      <span>{children}</span>
    </button>
  );
}
