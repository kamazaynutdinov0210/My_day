//! `packages/types/src/enums.ts`: the enum unions mirroring the Prisma schema.
//!
//! Each TS `as const` array becomes a Rust enum whose serde form is the exact TS string, plus a
//! `pub const` with the same name and strings in the same order. The tests read `enums.ts` and
//! fail if the two drift apart.

/// One TS enum union: the Rust enum, its TS array as `pub const`, and string conversions.
macro_rules! wire_enum {
    ($name:ident, $array:ident { $($variant:ident = $wire:literal),+ $(,)? }) => {
        #[doc = concat!("`", stringify!($name), "` (`", stringify!($array), "` in `enums.ts`).")]
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
        pub enum $name {
            $(#[serde(rename = $wire)] $variant),+
        }

        #[doc = concat!("The TS array `", stringify!($array), "`, in its order.")]
        pub const $array: &[&str] = &[$($wire),+];

        impl $name {
            /// Every value, in the TS array's order.
            pub const ALL: &'static [Self] = &[$(Self::$variant),+];

            /// The wire string.
            pub const fn as_str(self) -> &'static str {
                match self {
                    $(Self::$variant => $wire),+
                }
            }
        }

        impl std::fmt::Display for $name {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str(self.as_str())
            }
        }

        impl std::str::FromStr for $name {
            type Err = String;
            fn from_str(s: &str) -> Result<Self, Self::Err> {
                Self::ALL
                    .iter()
                    .copied()
                    .find(|v| v.as_str() == s)
                    .ok_or_else(|| format!(concat!("unknown ", stringify!($name), ": {}"), s))
            }
        }
    };
}

wire_enum!(TaskStatus, TASK_STATUS {
    Backlog = "BACKLOG",
    Todo = "TODO",
    InProgress = "IN_PROGRESS",
    Waiting = "WAITING",
    Completed = "COMPLETED",
    Cancelled = "CANCELLED",
});

wire_enum!(TaskPriority, TASK_PRIORITY {
    Low = "LOW",
    Medium = "MEDIUM",
    High = "HIGH",
    Urgent = "URGENT",
});

wire_enum!(ProjectStatus, PROJECT_STATUS {
    Planning = "PLANNING",
    Active = "ACTIVE",
    OnHold = "ON_HOLD",
    Completed = "COMPLETED",
    Archived = "ARCHIVED",
});

wire_enum!(ProjectMemberRole, PROJECT_MEMBER_ROLE {
    Owner = "OWNER",
    Editor = "EDITOR",
    Viewer = "VIEWER",
});

wire_enum!(EventStatus, EVENT_STATUS {
    Confirmed = "CONFIRMED",
    Tentative = "TENTATIVE",
    Cancelled = "CANCELLED",
});

wire_enum!(EventCategory, EVENT_CATEGORY {
    Meeting = "MEETING",
    Personal = "PERSONAL",
    Focus = "FOCUS",
    Travel = "TRAVEL",
    Deadline = "DEADLINE",
    Other = "OTHER",
});

wire_enum!(RecurrenceFrequency, RECURRENCE_FREQUENCY {
    None = "NONE",
    Daily = "DAILY",
    Weekly = "WEEKLY",
    Monthly = "MONTHLY",
    Yearly = "YEARLY",
    Custom = "CUSTOM",
});

wire_enum!(ReminderStatus, REMINDER_STATUS {
    Scheduled = "SCHEDULED",
    Processing = "PROCESSING",
    Sent = "SENT",
    Dismissed = "DISMISSED",
    Failed = "FAILED",
    Cancelled = "CANCELLED",
});

wire_enum!(HabitLogStatus, HABIT_LOG_STATUS {
    Completed = "COMPLETED",
    Skipped = "SKIPPED",
});

wire_enum!(ReminderChannel, REMINDER_CHANNEL {
    Browser = "BROWSER",
    Email = "EMAIL",
    Telegram = "TELEGRAM",
});

wire_enum!(NotificationType, NOTIFICATION_TYPE {
    Task = "TASK",
    Project = "PROJECT",
    Event = "EVENT",
    Reminder = "REMINDER",
    Message = "MESSAGE",
    Integration = "INTEGRATION",
    System = "SYSTEM",
    Ai = "AI",
});

wire_enum!(NotificationPriority, NOTIFICATION_PRIORITY {
    Low = "LOW",
    Normal = "NORMAL",
    High = "HIGH",
    Urgent = "URGENT",
});

wire_enum!(NoteType, NOTE_TYPE {
    Note = "NOTE",
    Idea = "IDEA",
    Instruction = "INSTRUCTION",
    Plan = "PLAN",
    Decision = "DECISION",
    Link = "LINK",
});

wire_enum!(IntegrationProviderType, INTEGRATION_PROVIDER_TYPE {
    Google = "GOOGLE",
    Microsoft = "MICROSOFT",
    Telegram = "TELEGRAM",
    Slack = "SLACK",
    Discord = "DISCORD",
    Github = "GITHUB",
    Notion = "NOTION",
    GoogleDrive = "GOOGLE_DRIVE",
    AiOpenai = "AI_OPENAI",
    AiAnthropic = "AI_ANTHROPIC",
    AiGoogle = "AI_GOOGLE",
    AiOpenaiCompatible = "AI_OPENAI_COMPATIBLE",
    AiLocal = "AI_LOCAL",
});

wire_enum!(IntegrationStatus, INTEGRATION_STATUS {
    Disconnected = "DISCONNECTED",
    Connecting = "CONNECTING",
    Connected = "CONNECTED",
    Error = "ERROR",
    Expired = "EXPIRED",
});

wire_enum!(MessageSource, MESSAGE_SOURCE {
    Telegram = "TELEGRAM",
    Slack = "SLACK",
    Discord = "DISCORD",
    Internal = "INTERNAL",
});

wire_enum!(EmailFolder, EMAIL_FOLDER {
    Inbox = "INBOX",
    Sent = "SENT",
    Archive = "ARCHIVE",
    Trash = "TRASH",
});

wire_enum!(TimeEntrySource, TIME_ENTRY_SOURCE {
    Manual = "MANUAL",
    Timer = "TIMER",
    CalendarSync = "CALENDAR_SYNC",
});

wire_enum!(AnalyticsPeriod, ANALYTICS_PERIOD {
    Day = "DAY",
    Week = "WEEK",
    Month = "MONTH",
    Custom = "CUSTOM",
});

wire_enum!(ActivityAction, ACTIVITY_ACTION {
    TaskCreated = "TASK_CREATED",
    TaskUpdated = "TASK_UPDATED",
    TaskCompleted = "TASK_COMPLETED",
    TaskDeleted = "TASK_DELETED",
    ProjectCreated = "PROJECT_CREATED",
    ProjectUpdated = "PROJECT_UPDATED",
    ProjectCompleted = "PROJECT_COMPLETED",
    ProjectDeleted = "PROJECT_DELETED",
    EventCreated = "EVENT_CREATED",
    EventUpdated = "EVENT_UPDATED",
    EventMoved = "EVENT_MOVED",
    EventDeleted = "EVENT_DELETED",
    ReminderCreated = "REMINDER_CREATED",
    ReminderTriggered = "REMINDER_TRIGGERED",
    ReminderCancelled = "REMINDER_CANCELLED",
    NoteCreated = "NOTE_CREATED",
    NoteUpdated = "NOTE_UPDATED",
    NoteDeleted = "NOTE_DELETED",
    IntegrationConnected = "INTEGRATION_CONNECTED",
    IntegrationDisconnected = "INTEGRATION_DISCONNECTED",
    AiActionExecuted = "AI_ACTION_EXECUTED",
    HabitCreated = "HABIT_CREATED",
    HabitUpdated = "HABIT_UPDATED",
    HabitDeleted = "HABIT_DELETED",
});

wire_enum!(EntityType, ENTITY_TYPE {
    Task = "TASK",
    Project = "PROJECT",
    Event = "EVENT",
    Note = "NOTE",
    Reminder = "REMINDER",
    Notification = "NOTIFICATION",
    Integration = "INTEGRATION",
    Message = "MESSAGE",
    EmailMessage = "EMAIL_MESSAGE",
    EncryptionOperation = "ENCRYPTION_OPERATION",
    Habit = "HABIT",
});

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    /// Every Rust array by its TS name.
    const RUST: &[(&str, &[&str])] = &[
        ("TASK_STATUS", TASK_STATUS),
        ("TASK_PRIORITY", TASK_PRIORITY),
        ("PROJECT_STATUS", PROJECT_STATUS),
        ("PROJECT_MEMBER_ROLE", PROJECT_MEMBER_ROLE),
        ("EVENT_STATUS", EVENT_STATUS),
        ("EVENT_CATEGORY", EVENT_CATEGORY),
        ("RECURRENCE_FREQUENCY", RECURRENCE_FREQUENCY),
        ("REMINDER_STATUS", REMINDER_STATUS),
        ("HABIT_LOG_STATUS", HABIT_LOG_STATUS),
        ("REMINDER_CHANNEL", REMINDER_CHANNEL),
        ("NOTIFICATION_TYPE", NOTIFICATION_TYPE),
        ("NOTIFICATION_PRIORITY", NOTIFICATION_PRIORITY),
        ("NOTE_TYPE", NOTE_TYPE),
        ("INTEGRATION_PROVIDER_TYPE", INTEGRATION_PROVIDER_TYPE),
        ("INTEGRATION_STATUS", INTEGRATION_STATUS),
        ("MESSAGE_SOURCE", MESSAGE_SOURCE),
        ("EMAIL_FOLDER", EMAIL_FOLDER),
        ("TIME_ENTRY_SOURCE", TIME_ENTRY_SOURCE),
        ("ANALYTICS_PERIOD", ANALYTICS_PERIOD),
        ("ACTIVITY_ACTION", ACTIVITY_ACTION),
        ("ENTITY_TYPE", ENTITY_TYPE),
    ];

    /// The `export const NAME = [...] as const;` arrays of `enums.ts`, in file order.
    fn ts_arrays() -> Vec<(String, Vec<String>)> {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../packages/types/src/enums.ts"
        );
        let src = std::fs::read_to_string(path).expect("reading enums.ts");
        let mut arrays = Vec::new();
        for chunk in src.split("export const ").skip(1) {
            let (name, rest) = chunk.split_once(" = [").expect("an array literal");
            let (body, _) = rest.split_once("] as const;").expect("an `as const` array");
            let values = body
                .split('"')
                .skip(1)
                .step_by(2)
                .map(String::from)
                .collect();
            arrays.push((name.to_string(), values));
        }
        arrays
    }

    #[test]
    fn arrays_match_enums_ts() {
        let ts = ts_arrays();
        let rust: Vec<(String, Vec<String>)> = RUST
            .iter()
            .map(|(n, v)| (n.to_string(), v.iter().map(|s| s.to_string()).collect()))
            .collect();
        assert_eq!(rust, ts);
    }

    #[test]
    fn enums_round_trip_through_serde_and_strings() {
        fn check<T>(all: &[T], array: &[&str])
        where
            T: Copy
                + PartialEq
                + std::fmt::Debug
                + std::fmt::Display
                + FromStr
                + serde::Serialize
                + serde::de::DeserializeOwned,
        {
            assert_eq!(all.len(), array.len());
            for (v, s) in all.iter().zip(array) {
                assert_eq!(serde_json::to_value(v).unwrap(), serde_json::json!(s));
                assert_eq!(
                    serde_json::from_value::<T>(serde_json::json!(s)).unwrap(),
                    *v
                );
                assert_eq!(v.to_string(), *s);
                assert!(T::from_str(s).is_ok_and(|p| p == *v));
            }
            assert!(
                serde_json::from_value::<T>(serde_json::json!(array[0].to_lowercase())).is_err()
            );
        }
        check(TaskStatus::ALL, TASK_STATUS);
        check(TaskPriority::ALL, TASK_PRIORITY);
        check(ProjectStatus::ALL, PROJECT_STATUS);
        check(ProjectMemberRole::ALL, PROJECT_MEMBER_ROLE);
        check(EventStatus::ALL, EVENT_STATUS);
        check(EventCategory::ALL, EVENT_CATEGORY);
        check(RecurrenceFrequency::ALL, RECURRENCE_FREQUENCY);
        check(ReminderStatus::ALL, REMINDER_STATUS);
        check(HabitLogStatus::ALL, HABIT_LOG_STATUS);
        check(ReminderChannel::ALL, REMINDER_CHANNEL);
        check(NotificationType::ALL, NOTIFICATION_TYPE);
        check(NotificationPriority::ALL, NOTIFICATION_PRIORITY);
        check(NoteType::ALL, NOTE_TYPE);
        check(IntegrationProviderType::ALL, INTEGRATION_PROVIDER_TYPE);
        check(IntegrationStatus::ALL, INTEGRATION_STATUS);
        check(MessageSource::ALL, MESSAGE_SOURCE);
        check(EmailFolder::ALL, EMAIL_FOLDER);
        check(TimeEntrySource::ALL, TIME_ENTRY_SOURCE);
        check(AnalyticsPeriod::ALL, ANALYTICS_PERIOD);
        check(ActivityAction::ALL, ACTIVITY_ACTION);
        check(EntityType::ALL, ENTITY_TYPE);
    }
}
