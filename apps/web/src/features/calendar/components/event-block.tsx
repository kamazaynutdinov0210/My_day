"use client";

import type { CalendarEvent } from "@my-day/types";
import { cn, toneMix } from "@my-day/ui";
import { useDraggable } from "@dnd-kit/core";
import type { CSSProperties, ReactNode } from "react";
import type { Held } from "../drag";
import { EVENT_TONE } from "../labels";

/** Style that gives an `.event-block` its colour. */
export const blockTint = (event: Pick<CalendarEvent, "category">) => toneMix(EVENT_TONE[event.category]);

/** An event in the calendar. A click opens it; dragging moves it, and so does Space followed by the arrow keys. */
export function EventBlock({
  id,
  event,
  label,
  fixed = false,
  onOpen,
  style,
  className,
  children,
}: {
  id: string;
  event: CalendarEvent;
  /** What a screen reader says: name and time. */
  label: string;
  /** Only opens. For the later parts of an event that is already drawn from its beginning. */
  fixed?: boolean;
  onOpen: () => void;
  style?: CSSProperties;
  className?: string;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id, data: { event } satisfies Held, disabled: fixed });
  return (
    <li ref={setNodeRef} style={style} className={isDragging ? "opacity-35" : undefined}>
      <div
        {...attributes}
        {...listeners}
        // Without dragging it is still a button that works, so it is not announced as disabled.
        aria-disabled={undefined}
        aria-roledescription={undefined}
        aria-describedby={fixed ? undefined : attributes["aria-describedby"]}
        aria-label={label}
        data-event
        onClick={onOpen}
        onKeyDown={(e) => {
          // Enter opens the event; every other key (Space, arrows, Esc) belongs to dragging.
          if (e.key === "Enter" && !isDragging) {
            e.preventDefault();
            onOpen();
            return;
          }
          if (fixed && e.key === " ") e.preventDefault();
          listeners?.onKeyDown?.(e);
        }}
        style={blockTint(event)}
        className={cn(
          "event-block h-full w-full cursor-pointer select-none overflow-hidden [-webkit-touch-callout:none] [touch-action:manipulation]",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-strong",
          className,
        )}
      >
        {children}
      </div>
    </li>
  );
}
