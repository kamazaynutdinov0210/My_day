//! `packages/types/src/briefing.ts`: daily briefings and time entries.
//!
//! Optional and nullable fields are written as in [`super::task`].
//!
//! The routes do not send exactly these shapes. `briefing.service.ts` sends `stats` as
//! `{ meetingsCount, activeTasks, overdueTasks, yesterdayCompleted, focusMinutes }` and `date` as a full
//! ISO instant, and `time-entries.service.ts` adds the `createdAt` column to a `TimeEntry`. The route
//! units must send what the services send.

use serde::{Deserialize, Serialize};

use super::common::{EntityId, IsoDateTime};
use super::enums::TimeEntrySource;

/// `DailyBriefingStats`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyBriefingStats {
    pub meetings_count: i64,
    pub active_tasks: i64,
    pub overdue_tasks: i64,
    pub important_deadlines: i64,
    pub yesterday_completed_tasks: i64,
    pub yesterday_focus_minutes: i64,
}

/// `DailyBriefing.generatedBy`: `"template" | "ai"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum BriefingGenerator {
    #[serde(rename = "template")]
    Template,
    #[serde(rename = "ai")]
    Ai,
}

/// `DailyBriefing`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyBriefing {
    pub id: EntityId,
    pub user_id: EntityId,
    /// Calendar date (user's timezone), truncated to day, ISO "YYYY-MM-DD".
    pub date: String,
    pub summary: String,
    pub stats: DailyBriefingStats,
    pub generated_by: BriefingGenerator,
    pub created_at: IsoDateTime,
}

/// `TimeEntry`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeEntry {
    pub id: EntityId,
    pub user_id: EntityId,
    #[serde(deserialize_with = "Option::deserialize")]
    pub task_id: Option<EntityId>,
    pub started_at: IsoDateTime,
    #[serde(deserialize_with = "Option::deserialize")]
    pub ended_at: Option<IsoDateTime>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub duration_minutes: Option<i64>,
    pub source: TimeEntrySource,
    #[serde(deserialize_with = "Option::deserialize")]
    pub note: Option<String>,
}

/// `CreateTimeEntryInput`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTimeEntryInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_id: Option<EntityId>,
    pub started_at: IsoDateTime,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<IsoDateTime>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<TimeEntrySource>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::types::ts_check::{check, check_literals};

    const TS: &str = "briefing.ts";

    #[test]
    fn types_match_the_ts_interfaces() {
        check::<DailyBriefingStats>(TS, "DailyBriefingStats");
        check::<DailyBriefing>(TS, "DailyBriefing");
        check::<TimeEntry>(TS, "TimeEntry");
        check::<CreateTimeEntryInput>(TS, "CreateTimeEntryInput");
    }

    #[test]
    fn literals_match_the_ts_unions() {
        check_literals(
            TS,
            "generatedBy: ",
            &[BriefingGenerator::Template, BriefingGenerator::Ai],
        );
    }
}
