"use client";

import { useRef, type TouchEvent } from "react";

/** Finger travel in pixels before it counts as a swipe. */
const FAR = 56;
/** Swipes from the very edge belong to the phone ("back"). */
const EDGE = 24;

/** One finger to the left asks for the next page (1), to the right for the one before (-1). Always offer buttons as well. */
export function useSwipe(turn: (dir: 1 | -1) => void) {
  const from = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => {
      const touch = e.touches[0];
      const inside = touch && touch.clientX > EDGE && touch.clientX < window.innerWidth - EDGE;
      from.current = inside && e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchEnd: (e: TouchEvent) => {
      const start = from.current;
      const touch = e.changedTouches[0];
      from.current = null;
      if (!start || !touch || document.documentElement.dataset.dragging !== undefined) return;
      const x = touch.clientX - start.x;
      const y = touch.clientY - start.y;
      if (Math.abs(x) > FAR && Math.abs(x) > Math.abs(y) * 2) turn(x < 0 ? 1 : -1);
    },
  };
}
