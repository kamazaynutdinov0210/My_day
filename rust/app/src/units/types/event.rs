//! `packages/types/src/event.ts`: calendar events, occurrence overrides and their inputs.
//!
//! Optional and nullable fields are written as in [`super::task`].

use serde::{Deserialize, Serialize};

use super::common::{EntityId, IsoDateTime, Timestamped};
use super::enums::{EventCategory, EventStatus, RecurrenceFrequency, TaskPriority};
use super::task::nullable;

/// `CalendarEvent`. Fields are in the order the original sends them: the Prisma columns, then the
/// occurrence fields of `calendar.service.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEvent {
    pub id: EntityId,
    pub user_id: EntityId,
    pub title: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub description: Option<String>,
    pub start_at: IsoDateTime,
    pub end_at: IsoDateTime,
    pub timezone: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub location: Option<String>,
    pub category: EventCategory,
    pub priority: TaskPriority,
    pub status: EventStatus,
    pub recurrence_freq: RecurrenceFrequency,
    #[serde(deserialize_with = "Option::deserialize")]
    pub recurrence_rule: Option<String>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub project_id: Option<EntityId>,
    #[serde(flatten)]
    pub timestamps: Timestamped,
    /// Occurrence's ORIGINAL start instant (V2-08 expansion); equals startAt
    /// for single events and for the series' first occurrence.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub occurrence_start_at: Option<IsoDateTime>,
    /// True when this occurrence carries a per-occurrence override.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_override: Option<bool>,
}

/// `CalendarOccurrenceOverrideInput`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarOccurrenceOverrideInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cancelled: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_at: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_at: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
}

/// `CalendarView`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CalendarView {
    #[serde(rename = "day")]
    Day,
    #[serde(rename = "week")]
    Week,
    #[serde(rename = "month")]
    Month,
    #[serde(rename = "agenda")]
    Agenda,
    #[serde(rename = "timeline")]
    Timeline,
}

/// `CreateCalendarEventInput`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCalendarEventInput {
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub start_at: IsoDateTime,
    pub end_at: IsoDateTime,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timezone: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<EventCategory>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<TaskPriority>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<EventStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recurrence_freq: Option<RecurrenceFrequency>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recurrence_rule: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<EntityId>,
}

/// `UpdateCalendarEventInput`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCalendarEventInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub description: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_at: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_at: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timezone: Option<String>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub location: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<EventCategory>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<TaskPriority>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<EventStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recurrence_freq: Option<RecurrenceFrequency>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub recurrence_rule: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "nullable",
        skip_serializing_if = "Option::is_none"
    )]
    pub project_id: Option<Option<EntityId>>,
}

/// `CalendarEventFilterParams`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEventFilterParams {
    pub from: IsoDateTime,
    pub to: IsoDateTime,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<EntityId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<Vec<EventCategory>>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::{check, check_literals};

    const TS: &str = "event.ts";

    #[test]
    fn types_match_the_ts_interfaces() {
        check::<CalendarEvent>(TS, "CalendarEvent");
        check::<CalendarOccurrenceOverrideInput>(TS, "CalendarOccurrenceOverrideInput");
        check::<CreateCalendarEventInput>(TS, "CreateCalendarEventInput");
        check::<UpdateCalendarEventInput>(TS, "UpdateCalendarEventInput");
        check::<CalendarEventFilterParams>(TS, "CalendarEventFilterParams");
    }

    #[test]
    fn literals_match_the_ts_unions() {
        check_literals(
            TS,
            "export type CalendarView =",
            &[
                CalendarView::Day,
                CalendarView::Week,
                CalendarView::Month,
                CalendarView::Agenda,
                CalendarView::Timeline,
            ],
        );
    }

    #[test]
    fn event_keys_come_in_the_originals_order() {
        let json = r#"{"id":"e","userId":"u","title":"x","description":null,"startAt":"a","endAt":"b","timezone":"UTC","location":null,"category":"OTHER","priority":"LOW","status":"CONFIRMED","recurrenceFreq":"NONE","recurrenceRule":null,"projectId":null,"createdAt":"c","updatedAt":"d","occurrenceStartAt":"a","isOverride":false}"#;
        let value: CalendarEvent = serde_json::from_str(json).unwrap();
        assert_eq!(serde_json::to_string(&value).unwrap(), json);
    }
}
