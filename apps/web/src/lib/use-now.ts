"use client";

import { useEffect, useState } from "react";

/**
 * The current time, moved on every half minute, so the page also notices midnight. For display only:
 * reminders are sent by the server (BullMQ), this timer never triggers anything.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}
