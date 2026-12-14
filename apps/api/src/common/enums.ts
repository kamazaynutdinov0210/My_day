// GENERATED from the enum definitions in prisma/schema.prisma.
// SQLite has no enum types, so the desktop (SQLite) build cannot import enums from
// @prisma/client. These const objects mirror the PostgreSQL enums value-for-value and
// are used by DTO validation and services in BOTH builds, keeping behavior identical.
// Regenerate after schema enum changes: py scripts/gen-enums.py

export const TaskStatus = {
  BACKLOG: 'BACKLOG',
  TODO: 'TODO',
  IN_PROGRESS: 'IN_PROGRESS',
  WAITING: 'WAITING',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;
export type TaskStatus = (typeof TaskStatus)[keyof typeof TaskStatus];

export const TaskPriority = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  URGENT: 'URGENT',
} as const;
export type TaskPriority = (typeof TaskPriority)[keyof typeof TaskPriority];

export const ProjectStatus = {
  PLANNING: 'PLANNING',
  ACTIVE: 'ACTIVE',
  ON_HOLD: 'ON_HOLD',
  COMPLETED: 'COMPLETED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type ProjectStatus = (typeof ProjectStatus)[keyof typeof ProjectStatus];

export const ProjectMemberRole = {
  OWNER: 'OWNER',
  EDITOR: 'EDITOR',
  VIEWER: 'VIEWER',
} as const;
export type ProjectMemberRole = (typeof ProjectMemberRole)[keyof typeof ProjectMemberRole];

export const EventStatus = {
  CONFIRMED: 'CONFIRMED',
  TENTATIVE: 'TENTATIVE',
  CANCELLED: 'CANCELLED',
} as const;
export type EventStatus = (typeof EventStatus)[keyof typeof EventStatus];

export const EventCategory = {
  MEETING: 'MEETING',
  PERSONAL: 'PERSONAL',
  FOCUS: 'FOCUS',
  TRAVEL: 'TRAVEL',
  DEADLINE: 'DEADLINE',
  OTHER: 'OTHER',
} as const;
export type EventCategory = (typeof EventCategory)[keyof typeof EventCategory];

export const RecurrenceFrequency = {
  NONE: 'NONE',
  DAILY: 'DAILY',
  WEEKLY: 'WEEKLY',
  MONTHLY: 'MONTHLY',
  YEARLY: 'YEARLY',
  CUSTOM: 'CUSTOM',
} as const;
export type RecurrenceFrequency = (typeof RecurrenceFrequency)[keyof typeof RecurrenceFrequency];

export const ReminderStatus = {
  SCHEDULED: 'SCHEDULED',
  PROCESSING: 'PROCESSING',
  SENT: 'SENT',
  DISMISSED: 'DISMISSED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
} as const;
export type ReminderStatus = (typeof ReminderStatus)[keyof typeof ReminderStatus];

export const ReminderChannel = {
  BROWSER: 'BROWSER',
  EMAIL: 'EMAIL',
  TELEGRAM: 'TELEGRAM',
} as const;
export type ReminderChannel = (typeof ReminderChannel)[keyof typeof ReminderChannel];

export const NotificationType = {
  TASK: 'TASK',
  PROJECT: 'PROJECT',
  EVENT: 'EVENT',
  REMINDER: 'REMINDER',
  MESSAGE: 'MESSAGE',
  INTEGRATION: 'INTEGRATION',
  SYSTEM: 'SYSTEM',
  AI: 'AI',
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];

export const NotificationPriority = {
  LOW: 'LOW',
  NORMAL: 'NORMAL',
  HIGH: 'HIGH',
  URGENT: 'URGENT',
} as const;
export type NotificationPriority = (typeof NotificationPriority)[keyof typeof NotificationPriority];

export const NoteType = {
  NOTE: 'NOTE',
  IDEA: 'IDEA',
  INSTRUCTION: 'INSTRUCTION',
  PLAN: 'PLAN',
  DECISION: 'DECISION',
  LINK: 'LINK',
} as const;
export type NoteType = (typeof NoteType)[keyof typeof NoteType];

export const IntegrationProviderType = {
  GOOGLE: 'GOOGLE',
  MICROSOFT: 'MICROSOFT',
  TELEGRAM: 'TELEGRAM',
  SLACK: 'SLACK',
  DISCORD: 'DISCORD',
  GITHUB: 'GITHUB',
  NOTION: 'NOTION',
  GOOGLE_DRIVE: 'GOOGLE_DRIVE',
  AI_OPENAI: 'AI_OPENAI',
  AI_ANTHROPIC: 'AI_ANTHROPIC',
  AI_GOOGLE: 'AI_GOOGLE',
  AI_OPENAI_COMPATIBLE: 'AI_OPENAI_COMPATIBLE',
  AI_LOCAL: 'AI_LOCAL',
} as const;
export type IntegrationProviderType = (typeof IntegrationProviderType)[keyof typeof IntegrationProviderType];

export const IntegrationStatus = {
  DISCONNECTED: 'DISCONNECTED',
  CONNECTING: 'CONNECTING',
  CONNECTED: 'CONNECTED',
  ERROR: 'ERROR',
  EXPIRED: 'EXPIRED',
} as const;
export type IntegrationStatus = (typeof IntegrationStatus)[keyof typeof IntegrationStatus];

export const MessageSource = {
  TELEGRAM: 'TELEGRAM',
  SLACK: 'SLACK',
  DISCORD: 'DISCORD',
  INTERNAL: 'INTERNAL',
} as const;
export type MessageSource = (typeof MessageSource)[keyof typeof MessageSource];

export const EmailFolder = {
  INBOX: 'INBOX',
  SENT: 'SENT',
  ARCHIVE: 'ARCHIVE',
  TRASH: 'TRASH',
} as const;
export type EmailFolder = (typeof EmailFolder)[keyof typeof EmailFolder];

export const TimeEntrySource = {
  MANUAL: 'MANUAL',
  TIMER: 'TIMER',
  CALENDAR_SYNC: 'CALENDAR_SYNC',
} as const;
export type TimeEntrySource = (typeof TimeEntrySource)[keyof typeof TimeEntrySource];

export const AnalyticsPeriod = {
  DAY: 'DAY',
  WEEK: 'WEEK',
  MONTH: 'MONTH',
  CUSTOM: 'CUSTOM',
} as const;
export type AnalyticsPeriod = (typeof AnalyticsPeriod)[keyof typeof AnalyticsPeriod];

export const ActivityAction = {
  TASK_CREATED: 'TASK_CREATED',
  TASK_UPDATED: 'TASK_UPDATED',
  TASK_COMPLETED: 'TASK_COMPLETED',
  TASK_DELETED: 'TASK_DELETED',
  PROJECT_CREATED: 'PROJECT_CREATED',
  PROJECT_UPDATED: 'PROJECT_UPDATED',
  PROJECT_COMPLETED: 'PROJECT_COMPLETED',
  PROJECT_DELETED: 'PROJECT_DELETED',
  EVENT_CREATED: 'EVENT_CREATED',
  EVENT_UPDATED: 'EVENT_UPDATED',
  EVENT_MOVED: 'EVENT_MOVED',
  EVENT_DELETED: 'EVENT_DELETED',
  REMINDER_CREATED: 'REMINDER_CREATED',
  REMINDER_TRIGGERED: 'REMINDER_TRIGGERED',
  REMINDER_CANCELLED: 'REMINDER_CANCELLED',
  NOTE_CREATED: 'NOTE_CREATED',
  NOTE_UPDATED: 'NOTE_UPDATED',
  NOTE_DELETED: 'NOTE_DELETED',
  INTEGRATION_CONNECTED: 'INTEGRATION_CONNECTED',
  INTEGRATION_DISCONNECTED: 'INTEGRATION_DISCONNECTED',
  AI_ACTION_EXECUTED: 'AI_ACTION_EXECUTED',
  HABIT_CREATED: 'HABIT_CREATED',
  HABIT_UPDATED: 'HABIT_UPDATED',
  HABIT_DELETED: 'HABIT_DELETED',
} as const;
export type ActivityAction = (typeof ActivityAction)[keyof typeof ActivityAction];

export const EntityType = {
  TASK: 'TASK',
  PROJECT: 'PROJECT',
  EVENT: 'EVENT',
  NOTE: 'NOTE',
  REMINDER: 'REMINDER',
  NOTIFICATION: 'NOTIFICATION',
  INTEGRATION: 'INTEGRATION',
  MESSAGE: 'MESSAGE',
  EMAIL_MESSAGE: 'EMAIL_MESSAGE',
  ENCRYPTION_OPERATION: 'ENCRYPTION_OPERATION',
  HABIT: 'HABIT',
} as const;
export type EntityType = (typeof EntityType)[keyof typeof EntityType];

export const HabitLogStatus = {
  COMPLETED: 'COMPLETED',
  SKIPPED: 'SKIPPED',
} as const;
export type HabitLogStatus = (typeof HabitLogStatus)[keyof typeof HabitLogStatus];

export const OutboundEmailStatus = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  SENT: 'SENT',
  FAILED: 'FAILED',
} as const;
export type OutboundEmailStatus = (typeof OutboundEmailStatus)[keyof typeof OutboundEmailStatus];
