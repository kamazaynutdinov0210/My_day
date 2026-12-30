"use client";

import { useMemo } from "react";
import { qrCode } from "./qr";

/** Empty squares around the drawing. A camera needs them to find it. */
const EDGE = 4;

/** Dark on light in every theme, in the colours of Cream: many apps cannot read a code that is light on dark. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const rows = useMemo(() => qrCode(text), [text]);
  if (!rows) return null;
  const side = rows.length + 2 * EDGE;
  return (
    <svg
      role="img"
      aria-label={label}
      data-theme="cream"
      viewBox={`${-EDGE} ${-EDGE} ${side} ${side}`}
      shapeRendering="crispEdges"
      className="w-[228px] self-center rounded-xl bg-card text-fg"
    >
      <path fill="currentColor" d={rows.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("")} />
    </svg>
  );
}
