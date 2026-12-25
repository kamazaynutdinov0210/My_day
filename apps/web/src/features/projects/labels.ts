import type { ProjectStatus } from "@my-day/types";

export const PROJECT_STATUSES: ProjectStatus[] = ["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "ARCHIVED"];

export const PROJECT_STATUS_TONE: Record<ProjectStatus, "good" | "muted" | "warn" | "accent" | "outline"> = {
  PLANNING: "muted",
  ACTIVE: "good",
  ON_HOLD: "warn",
  COMPLETED: "accent",
  ARCHIVED: "outline",
};
