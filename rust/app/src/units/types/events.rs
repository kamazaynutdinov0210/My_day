//! `packages/types/src/events.ts`: payloads of background jobs.
//!
//! Optional and nullable fields are written as in [`super::task`].

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::common::{EntityId, IsoDateTime};
use super::enums::ReminderChannel;

/// `ReminderDueJobPayload`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderDueJobPayload {
    pub reminder_id: EntityId,
    pub user_id: EntityId,
    pub channel: ReminderChannel,
    pub title: String,
    pub remind_at: IsoDateTime,
}

/// `NotificationDispatchJobPayload`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationDispatchJobPayload {
    pub notification_id: EntityId,
    pub user_id: EntityId,
}

/// `RecurringTaskGenerateJobPayload`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecurringTaskGenerateJobPayload {
    pub task_id: EntityId,
    pub user_id: EntityId,
}

/// `RecurringEventGenerateJobPayload`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecurringEventGenerateJobPayload {
    pub event_id: EntityId,
    pub user_id: EntityId,
}

/// `MorningBriefingJobPayload`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MorningBriefingJobPayload {
    pub user_id: EntityId,
    /// ISO "YYYY-MM-DD" in the user's timezone.
    pub date: String,
}

/// `IntegrationSyncJobPayload`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationSyncJobPayload {
    pub integration_account_id: EntityId,
    pub user_id: EntityId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub since_iso: Option<IsoDateTime>,
}

/// `WebhookProcessJobPayload`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebhookProcessJobPayload {
    pub provider: String,
    pub external_event_id: String,
    pub received_at: IsoDateTime,
    pub raw: Map<String, Value>,
}

/// `AnalyticsAggregateJobPayload.period`: `"DAY" | "WEEK" | "MONTH"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AnalyticsJobPeriod {
    #[serde(rename = "DAY")]
    Day,
    #[serde(rename = "WEEK")]
    Week,
    #[serde(rename = "MONTH")]
    Month,
}

/// `AnalyticsAggregateJobPayload`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsAggregateJobPayload {
    pub user_id: EntityId,
    pub period: AnalyticsJobPeriod,
    pub period_start: IsoDateTime,
}

/// `AIBackgroundJobPayload.kind`: `"daily_briefing_ai" | "note_summarize" | "productivity_analysis"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AiJobKind {
    #[serde(rename = "daily_briefing_ai")]
    DailyBriefingAi,
    #[serde(rename = "note_summarize")]
    NoteSummarize,
    #[serde(rename = "productivity_analysis")]
    ProductivityAnalysis,
}

/// `AIBackgroundJobPayload`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AIBackgroundJobPayload {
    pub user_id: EntityId,
    pub kind: AiJobKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entity_id: Option<EntityId>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::{check, check_literals};

    const TS: &str = "events.ts";

    #[test]
    fn types_match_the_ts_interfaces() {
        check::<ReminderDueJobPayload>(TS, "ReminderDueJobPayload");
        check::<NotificationDispatchJobPayload>(TS, "NotificationDispatchJobPayload");
        check::<RecurringTaskGenerateJobPayload>(TS, "RecurringTaskGenerateJobPayload");
        check::<RecurringEventGenerateJobPayload>(TS, "RecurringEventGenerateJobPayload");
        check::<MorningBriefingJobPayload>(TS, "MorningBriefingJobPayload");
        check::<IntegrationSyncJobPayload>(TS, "IntegrationSyncJobPayload");
        check::<WebhookProcessJobPayload>(TS, "WebhookProcessJobPayload");
        check::<AnalyticsAggregateJobPayload>(TS, "AnalyticsAggregateJobPayload");
        check::<AIBackgroundJobPayload>(TS, "AIBackgroundJobPayload");
    }

    #[test]
    fn literals_match_the_ts_unions() {
        check_literals(
            TS,
            "period: ",
            &[
                AnalyticsJobPeriod::Day,
                AnalyticsJobPeriod::Week,
                AnalyticsJobPeriod::Month,
            ],
        );
        check_literals(
            TS,
            "kind: ",
            &[
                AiJobKind::DailyBriefingAi,
                AiJobKind::NoteSummarize,
                AiJobKind::ProductivityAnalysis,
            ],
        );
    }
}
