//! `packages/types/src/reminder.ts`: reminders, notifications and their inputs.
//!
//! Optional and nullable fields are written as in [`super::task`].
//!
//! `reminders.service.ts` sends the Prisma row: `Reminder` here lacks its `retryCount` and `lastError`
//! (between `status` and `taskId`). The route unit must send them too.

use serde::{Deserialize, Serialize};

use super::common::{EntityId, IsoDateTime, Timestamped};
use super::enums::{
    EntityType, NotificationPriority, NotificationType, ReminderChannel, ReminderStatus,
};

/// `Reminder`. Fields are in the order of the Prisma columns.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    pub id: EntityId,
    pub user_id: EntityId,
    pub title: String,
    pub remind_at: IsoDateTime,
    pub channel: ReminderChannel,
    pub status: ReminderStatus,
    #[serde(deserialize_with = "Option::deserialize")]
    pub task_id: Option<EntityId>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub event_id: Option<EntityId>,
    #[serde(flatten)]
    pub timestamps: Timestamped,
    #[serde(deserialize_with = "Option::deserialize")]
    pub sent_at: Option<IsoDateTime>,
}

/// `CreateReminderInput`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateReminderInput {
    pub title: String,
    pub remind_at: IsoDateTime,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channel: Option<ReminderChannel>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_id: Option<EntityId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event_id: Option<EntityId>,
}

/// `UpdateReminderInput`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateReminderInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remind_at: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channel: Option<ReminderChannel>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<ReminderStatus>,
}

/// `Notification`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    pub id: EntityId,
    pub user_id: EntityId,
    #[serde(rename = "type")]
    pub notification_type: NotificationType,
    pub title: String,
    pub message: String,
    pub priority: NotificationPriority,
    pub read: bool,
    #[serde(deserialize_with = "Option::deserialize")]
    pub entity_type: Option<EntityType>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub entity_id: Option<EntityId>,
    pub created_at: IsoDateTime,
    #[serde(deserialize_with = "Option::deserialize")]
    pub expires_at: Option<IsoDateTime>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub read_at: Option<IsoDateTime>,
}

/// `NotificationFilterParams`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationFilterParams {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read: Option<bool>,
    #[serde(rename = "type", default, skip_serializing_if = "Option::is_none")]
    pub notification_type: Option<Vec<NotificationType>>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::check;

    const TS: &str = "reminder.ts";

    #[test]
    fn types_match_the_ts_interfaces() {
        check::<Reminder>(TS, "Reminder");
        check::<CreateReminderInput>(TS, "CreateReminderInput");
        check::<UpdateReminderInput>(TS, "UpdateReminderInput");
        check::<Notification>(TS, "Notification");
        check::<NotificationFilterParams>(TS, "NotificationFilterParams");
    }

    #[test]
    fn reminder_keys_come_in_column_order() {
        let json = r#"{"id":"r","userId":"u","title":"x","remindAt":"a","channel":"BROWSER","status":"PROCESSING","taskId":null,"eventId":null,"createdAt":"b","updatedAt":"c","sentAt":null}"#;
        let value: Reminder = serde_json::from_str(json).unwrap();
        assert_eq!(serde_json::to_string(&value).unwrap(), json);
    }
}
