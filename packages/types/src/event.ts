import type { EntityId, IsoDateTime, Timestamped } from "./common";
import type {
  EventCategory,
  EventStatus,
  RecurrenceFrequency,
  TaskPriority,
} from "./enums";

export interface CalendarEvent extends Timestamped {
  id: EntityId;
  userId: EntityId;
  title: string;
  description: string | null;
  startAt: IsoDateTime;
  endAt: IsoDateTime;
  timezone: string;
  location: string | null;
  category: EventCategory;
  priority: TaskPriority;
  status: EventStatus;
  recurrenceFreq: RecurrenceFrequency;
  recurrenceRule: string | null;
  projectId: EntityId | null;
  /** Occurrence's ORIGINAL start instant (V2-08 expansion); equals startAt
   * for single events and for the series' first occurrence. */
  occurrenceStartAt?: IsoDateTime;
  /** True when this occurrence carries a per-occurrence override. */
  isOverride?: boolean;
}

/** Per-occurrence exception input (V2-08): skip or move/rename one occurrence. */
export interface CalendarOccurrenceOverrideInput {
  cancelled?: boolean;
  title?: string;
  description?: string;
  startAt?: IsoDateTime;
  endAt?: IsoDateTime;
  location?: string;
}

export type CalendarView = "day" | "week" | "month" | "agenda" | "timeline";

export interface CreateCalendarEventInput {
  title: string;
  description?: string;
  startAt: IsoDateTime;
  endAt: IsoDateTime;
  timezone?: string;
  location?: string;
  category?: EventCategory;
  priority?: TaskPriority;
  status?: EventStatus;
  recurrenceFreq?: RecurrenceFrequency;
  recurrenceRule?: string;
  projectId?: EntityId;
}

export interface UpdateCalendarEventInput {
  title?: string;
  description?: string | null;
  startAt?: IsoDateTime;
  endAt?: IsoDateTime;
  timezone?: string;
  location?: string | null;
  category?: EventCategory;
  priority?: TaskPriority;
  status?: EventStatus;
  recurrenceFreq?: RecurrenceFrequency;
  recurrenceRule?: string | null;
  projectId?: EntityId | null;
}

export interface CalendarEventFilterParams {
  from: IsoDateTime;
  to: IsoDateTime;
  projectId?: EntityId;
  category?: EventCategory[];
}
