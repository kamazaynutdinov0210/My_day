import type { Notification } from "@my-day/types";

/** The server writes in English. When the note is about a habit, the app says it again in its own language with this name. */
export const habitName = (n: Notification) => (n.entityType === "HABIT" ? /^Habit reminder: (.+)$/s.exec(n.title)?.[1] : undefined);
