import type { ProjectStatus } from "@my-day/types";
import type { Tone } from "@my-day/ui";

export const PROJECT_STATUSES: ProjectStatus[] = ["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "ARCHIVED"];

export const PROJECT_STATUS_TONE: Record<ProjectStatus, Tone> = {
  PLANNING: "info",
  ACTIVE: "accent",
  ON_HOLD: "warn",
  COMPLETED: "good",
  ARCHIVED: "muted",
};
